'use client';

/**
 * A compact coding section — one line per platform the student added (its own number, in its own unit), active days
 * and last solved, and a link that opens the registration page at its Coding profile (#coding). Used by the
 * Participation drawer.
 */
import Link from 'next/link';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { relDay, summaryLine, type CodingSummary } from '@/lib/coding';
import { PlatformMark } from './parts';

export function CodingLines({ s, userId }: { s: CodingSummary | null; userId: string }) {
  if (!s) return <p className="text-13 text-ink-3">No coding usernames added. Students add LeetCode, Codeforces and others in registration step 4.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col">
        {s.platforms.map((l) => {
          const line = summaryLine(l);
          const bad = l.status === 'NOT_FOUND';
          return (
            <div key={l.platform} className="flex items-center gap-2.5 border-b border-line-soft py-1.5 text-13 last:border-b-0">
              <PlatformMark platform={l.platform} size={24} />
              <span className="w-[92px] shrink-0 truncate">{l.name}</span>
              <b className={cx('num min-w-0 flex-1 truncate text-right font-semibold', bad && 'text-danger')} title={line.main}>
                {line.main}
              </b>
              <span className="w-[130px] shrink-0 truncate text-right text-12 text-ink-3" title={line.sub}>
                {line.sub}
              </span>
            </div>
          );
        })}
      </div>
      <span className="text-125 text-ink-2">
        {[s.activeDays30 != null ? `Active ${s.activeDays30} of the last 30 days` : null, s.lastSolvedAt ? `last solved ${relDay(s.lastSolvedAt).toLowerCase()}${s.lastSolvedOn ? ` on ${s.lastSolvedOn}` : ''}` : null].filter(Boolean).join(' · ') || 'No recent activity shared'}
      </span>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`/placement/registrations/${userId}#coding`} className="inline-flex items-center gap-1.5 text-13 font-semibold text-link hover:underline">
          Open full coding profile
          <Icon name="chevRight" size={12} />
        </Link>
        {s.updatedAt && <span className="text-115 text-ink-4">updated {fmt.dayTime(s.updatedAt)}</span>}
      </span>
    </div>
  );
}
