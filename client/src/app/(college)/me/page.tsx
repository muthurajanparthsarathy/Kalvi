'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ModuleGlyph, SkeletonLines } from '@/components/ui';
import { PlacementDashboard } from '@/components/placement/home/Dashboard';
import { ParticipationCard, StudentTabBar, useMyPlacement } from '@/components/placement/student';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe, useTerm } from '@/lib/session';

type Agenda = { items: Array<{ id: string; day: string; mon: string; title: string; meta: string; color: string }> };

/**
 * Student home — an overview of everything that's theirs. Today: Placement (status, drives, schedule,
 * registration, academics, activity); other modules (LMS …) add their own sections here later.
 */
export default function StudentHome() {
  const { data: me } = useMe();
  const t = useTerm();
  const router = useRouter();
  const placementOn = !!me?.modules.some((m) => m.key === 'placement') || !!me?.optedOut.includes('placement');
  const mp = useMyPlacement(!!me && me.user.kind === 'STUDENT' && placementOn);
  const agenda = useQuery({ queryKey: ['home', 'agenda'], queryFn: () => api.get<Agenda>('/home/agenda'), enabled: !!me && me.user.kind === 'STUDENT', retry: false });

  useEffect(() => {
    if (me && me.user.kind !== 'STUDENT') router.replace('/home');
  }, [me, router]);
  if (!me) return <SkeletonLines rows={6} className="p-8" />;

  const first = me.user.name.split(' ')[0];
  const status = mp.data?.participation?.status;
  // Interested and beyond → the full placement overview; undecided / opted out → the decision card first.
  const engaged = !!status && status !== 'NOT_DECIDED' && status !== 'NOT_INTERESTED';
  return (
    <div className="flex min-h-full flex-col bg-shell">
      <div className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col gap-[18px] px-6 pb-8 pt-7 max-[600px]:px-[18px]">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-8 text-11 font-semibold text-white" style={{ background: me.college?.brandColor }}>
            {me.college?.initials}
          </span>
          <span className="text-15 font-semibold">{me.college?.shortName.split(' ')[0]}</span>
          <Link href="/inbox" aria-label="Notifications" className="ml-auto inline-flex h-11 w-11 items-center justify-center rounded-10 hover:bg-navhover">
            <Icon d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" size={18} />
          </Link>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-13 text-ink-3">{fmt.longDay(me.now)}</span>
          <h1 className="text-24 font-semibold tracking-[-.015em]">Hi {first}</h1>
          {placementOn && engaged && <p className="text-14 text-ink-3">Here’s everything about your placements in one place.</p>}
        </div>

        {placementOn &&
          (mp.isLoading ? (
            <SkeletonLines rows={6} />
          ) : (
            <>
              {mp.data && !engaged && (
                <div className="max-w-[560px]">
                  <ParticipationCard d={mp.data} />
                </div>
              )}
              {mp.data?.participation && <PlacementDashboard engaged={engaged} />}
            </>
          ))}

        <div className="grid grid-cols-2 items-start gap-[18px] max-[1000px]:grid-cols-1">
          <section className="rounded-[16px] bg-white px-[18px] py-1.5 shadow-[0_1px_2px_rgba(23,24,27,.04)]">
            <div className="flex items-center gap-2 pb-1 pt-3">
              <ModuleGlyph color="#17181B" icon="M3 5h18v16H3zM16 3v4M8 3v4M3 10h18" size={22} />
              <span className="text-13 font-medium">Coming up at college</span>
            </div>
            {agenda.isLoading ? (
              <SkeletonLines rows={3} className="py-3" />
            ) : !agenda.data?.items.length ? (
              <p className="py-3 text-14 text-ink-3">Nothing scheduled this week.</p>
            ) : (
              agenda.data.items.slice(0, 5).map((a) => (
                <div key={a.id} className="flex items-center gap-3 border-b border-shell py-3 text-14 last:border-b-0">
                  <span className="mono w-[60px] text-ink-3">
                    {a.day} {a.mon}
                  </span>
                  <span className="flex-grow">{a.title}</span>
                  <span className="h-2 w-2 rounded-full" style={{ background: a.color }} aria-hidden />
                </div>
              ))
            )}
          </section>

          <section className="rounded-[16px] bg-white px-[18px] py-1.5 shadow-[0_1px_2px_rgba(23,24,27,.04)]">
            <div className="pb-1 pt-3 text-13 font-medium">Your modules</div>
            {me.modules.map((m) => (
              <Link key={m.key} href={m.href} className="flex items-center gap-3 border-b border-shell py-3 text-14 last:border-b-0">
                <ModuleGlyph color={m.color} icon={m.icon} />
                <span className="flex-grow">{m.name}</span>
                <Icon name="chevRight" size={14} className="text-ink-4" />
              </Link>
            ))}
            {me.optedOut.includes('placement') && <p className="py-3 text-125 text-ink-3">You’re not taking part in placements this year, so Placement only shows drives. {t('label.course', { plural: true })}, events and everything else are unaffected.</p>}
          </section>
        </div>
      </div>
      <StudentTabBar />
    </div>
  );
}
