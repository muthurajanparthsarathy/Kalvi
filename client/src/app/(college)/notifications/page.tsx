'use client';

import { useQuery } from '@tanstack/react-query';
import { ErrorState, ModuleGlyph, SkeletonLines } from '@/components/ui';
import { PageBar, PageHead } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';

type Catalog = { modules: Array<{ key: string; name: string; color: string; icon: string; events: Array<{ key: string; label: string; audience: string; channels: Array<'email' | 'in_app'>; last30: number }> }> };

/** Modules publish events; the core delivers them. This is the catalogue of what goes out. */
export default function NotificationsPage() {
  const q = useQuery({ queryKey: ['notifications', 'catalog'], queryFn: () => api.get<Catalog>('/notifications/catalog') });
  return (
    <>
      <PageBar crumbs={['Institution', 'Notifications']} />
      <div className="flex w-full max-w-[1040px] flex-col gap-6 px-8 pb-12 pt-7 max-[900px]:px-4">
        <PageHead title="Notifications">Every message modules send, who receives it and how. Modules declare these in their contract; the core delivers them by email and in the Inbox.</PageHead>
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <SkeletonLines rows={8} />
        ) : (
          q.data.modules
            .filter((m) => m.events.length)
            .map((m) => (
              <section key={m.key} className="flex flex-col" aria-labelledby={`n-${m.key}`}>
                <div className="flex items-center gap-2.5 border-b border-line pb-2.5">
                  <ModuleGlyph color={m.color} icon={m.icon} size={22} />
                  <h2 id={`n-${m.key}`} className="h2">
                    {m.name}
                  </h2>
                </div>
                <div className="lbl grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_160px_90px] gap-3 border-b border-hairline py-2 max-[700px]:hidden">
                  <span>Event</span>
                  <span>Who gets it</span>
                  <span>Channels</span>
                  <span className="text-right">Last 30 days</span>
                </div>
                {m.events.map((e) => (
                  <div key={e.key} className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_160px_90px] items-center gap-3 border-b border-line-soft py-2.5 text-13 last:border-b-0 max-[700px]:grid-cols-1">
                    <span className="flex flex-col leading-[1.3]">
                      <span className="font-medium">{e.label}</span>
                      <span className="mono text-11 text-ink-3">{e.key}</span>
                    </span>
                    <span className="text-ink-2">{e.audience}</span>
                    <span className="flex gap-1.5">
                      {e.channels.map((c) => (
                        <span key={c} className="rounded-6 bg-shell px-2 py-0.5 text-12 text-ink-2">
                          {c === 'email' ? 'Email' : 'In-app'}
                        </span>
                      ))}
                    </span>
                    <span className="num text-right text-ink-3">{fmt.int(e.last30)}</span>
                  </div>
                ))}
              </section>
            ))
        )}
      </div>
    </>
  );
}
