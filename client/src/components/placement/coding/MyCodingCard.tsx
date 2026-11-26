'use client';

/**
 * Student → My placement → Your coding: what the placement team sees from the student's coding usernames — one tile
 * per platform (each in its own unit), the last 30 days of activity, and a link to edit the usernames (step 4).
 */
import { useQuery } from '@tanstack/react-query';
import { ButtonLink } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { headline, relDay, type CodingPlatformView, type CodingView } from '@/lib/coding';
import { MY_CODING_KEY, PlatformMark } from './parts';

const shade = (c: number) => (c === 0 ? '#F4F3F0' : c <= 2 ? '#C9E1D9' : c <= 5 ? '#6FAE9C' : '#1D5D52');

export function MyCodingCard({ className, canEdit }: { className?: string; canEdit: boolean }) {
  const q = useQuery({ queryKey: MY_CODING_KEY, queryFn: () => api.get<CodingView>('/placement/me/coding'), retry: false, refetchInterval: (x) => (x.state.data?.platforms.some((p) => p.status === 'PENDING') ? 20_000 : false) });
  const d = q.data;
  if (!d) return null;
  const s = d.summary;
  const edit = canEdit ? (
    <ButtonLink href="/me/placement/register" size="sm" icon="edit">
      {d.platforms.length ? 'Edit usernames' : 'Add usernames'}
    </ButtonLink>
  ) : null;
  return (
    <section aria-labelledby="mycoding-h" className={cx('flex flex-col gap-3.5 rounded-14 border border-card bg-white p-4', className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex flex-col gap-0.5">
          <h2 id="mycoding-h" className="flex items-center gap-2 text-14 font-semibold">
            <Icon d="M8 7 3 12l5 5M16 7l5 5-5 5M14 4l-4 16" size={14} />
            Your coding
          </h2>
          <span className="text-125 text-ink-3">{d.platforms.length ? `What your placement team sees. Updated every day${s.updatedAt ? `, last ${relDay(s.updatedAt).toLowerCase() === 'today' ? `at ${fmt.time12(s.updatedAt)}` : relDay(s.updatedAt).toLowerCase()}` : ''}.` : 'Add your LeetCode, Codeforces, CodeChef, HackerRank, Codewars or GeeksforGeeks username in your registration — your placement team then sees your progress.'}</span>
        </span>
        {edit}
      </div>

      {d.platforms.length > 0 && (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
            {d.platforms.map((p) => (
              <Tile key={p.platform} p={p} />
            ))}
          </div>
          {s.activeDays30 != null && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-13 font-semibold">Last 30 days</h3>
                <span className="text-12 text-ink-3">
                  active {s.activeDays30} of 30 days, any platform · longest run {fmt.days(s.longestRun30 ?? 0)}
                </span>
              </div>
              <div role="img" aria-label={`Active on ${s.activeDays30} of the last 30 days, longest run ${s.longestRun30} days`} className="flex flex-wrap gap-1">
                {s.days30.map((x) => (
                  <span key={x.day} title={`${fmt.day(x.day)}: ${x.count ? `${x.count} on your platforms` : 'nothing'}`} className="h-[18px] w-[18px] rounded-[4px]" style={{ background: shade(x.count) }} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Tile({ p }: { p: CodingPlatformView }) {
  const bad = p.status === 'NOT_FOUND';
  return (
    <a href={p.profileUrl} target="_blank" rel="noreferrer noopener" className={cx('flex flex-col gap-1.5 rounded-10 border p-3 transition-colors hover:border-control-hover', bad ? 'border-danger/40 bg-danger-wash' : 'border-line')}>
      <span className="flex items-center gap-2">
        <PlatformMark platform={p.platform} size={22} />
        <b className="text-13 font-semibold">{p.name}</b>
      </span>
      <b className="num text-16 font-semibold">{headline(p)}</b>
      <span className={cx('text-115', bad ? 'text-danger' : 'text-ink-3')}>
        {bad ? 'No profile with this username — fix it in your registration' : p.status === 'PENDING' ? 'Reading your profile…' : p.gained30 ? <span className="font-medium text-ok">+{p.gained30} solved this month</span> : `@${p.handle}`}
      </span>
    </a>
  );
}
