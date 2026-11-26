'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';

const TZ = 'Asia/Kolkata';
const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: TZ });
const shortTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ });
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });

/** The time now, ticking every second (from mount — nothing on the server render). */
export function useNow(everyMs = 1000) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/**
 * "Created" on every form. A new record: today's date and the time running to the second — it's stamped when saved.
 * An existing one: when and by whom it was created (from its history; `at` / `by` when the record already knows).
 */
export function CreatedStamp({ live, entity, at, by, className }: { live?: boolean; entity?: { type: string; id: string } | null; at?: string | null; by?: string | null; className?: string }) {
  if (live) return <LiveStamp className={className} />;
  return <SavedStamp entity={entity} at={at} by={by} className={className} />;
}

/**
 * The top corner of a create / edit form: a new record — "Created" with today's date and the time running; an existing
 * one — "Updated" with the time running (it's stamped when saved), and when and by whom it was created.
 */
export function FormStamp({ entity }: { entity?: { type: string; id: string } | null }) {
  if (!entity?.id) return <LiveStamp />;
  return (
    <>
      <LiveStamp label="Updated" />
      <SavedStamp entity={entity} />
    </>
  );
}

function LiveStamp({ className, label = 'Created' }: { className?: string; label?: string }) {
  const now = useNow();
  return (
    <span className={cx('inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap text-12 text-ink-3', className)} title={now ? `${label} ${dayFmt.format(now)} · ${timeFmt.format(now)} — stamped when you save` : undefined}>
      <span aria-hidden="true" className="relative inline-flex h-1.5 w-1.5 shrink-0">
        <span className="absolute inset-0 rounded-full bg-accent opacity-50 motion-safe:animate-ping-soft" />
        <span className="relative h-1.5 w-1.5 rounded-full bg-accent" />
      </span>
      {label}
      {now ? (
        <time dateTime={now.toISOString()} className="num truncate font-medium text-ink-2" aria-live="off">
          {dateFmt.format(now)} · {timeFmt.format(now)}
        </time>
      ) : (
        <span className="num text-ink-4">—</span>
      )}
    </span>
  );
}

function SavedStamp({ entity, at, by, className }: { entity?: { type: string; id: string } | null; at?: string | null; by?: string | null; className?: string }) {
  const q = useQuery({
    queryKey: ['created', entity?.type, entity?.id],
    queryFn: () => api.get<{ at: string | null; by: string | null }>(`/created/${entity!.type}/${entity!.id}`),
    enabled: !!entity?.id,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const when = q.data?.at ?? at ?? null;
  const who = q.data?.by ?? by ?? null;
  if (!when) return null;
  const d = new Date(when);
  return (
    <span className={cx('inline-flex min-w-0 items-center gap-1 whitespace-nowrap text-12 text-ink-3', className)} title={`Created ${dayFmt.format(d)} · ${timeFmt.format(d)}${who ? ` by ${who}` : ''}`}>
      Created
      <time dateTime={d.toISOString()} className="num shrink-0 font-medium text-ink-2">
        {shortDay.format(d)}, {shortTime.format(d)}
      </time>
      {who && <span className="truncate">· by {who}</span>}
    </span>
  );
}
