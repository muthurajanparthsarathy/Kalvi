'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ButtonLink, ErrorState, ModuleGlyph, Skeleton, SkeletonLines } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { AdminHome, type Home } from './AdminHome';

const CORE_ICON = 'M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5';

export default function HomePage() {
  const { data: me } = useMe();
  const router = useRouter();
  const q = useQuery({ queryKey: ['home'], queryFn: () => api.get<Home>('/home'), enabled: !!me && me.user.kind !== 'STUDENT' });
  useEffect(() => {
    if (me?.user.kind === 'STUDENT') router.replace('/me');
  }, [me, router]);
  // The College Admin gets their college at a glance, like the Super Admin's dashboard; everyone else, the Home below.
  if (me?.isCollegeAdmin) return <AdminHome me={me} />;
  const d = q.data;
  const first = me?.user.name.replace(/^(Dr|Mr|Ms|Mrs|Prof)\.?\s+/i, '').split(' ')[0];

  return (
    <>
      <PageBar crumbs={d?.scopeLabel ? ['Home', d.scopeLabel] : ['Home']} />
      <div className="flex w-full max-w-[1280px] items-start gap-10 px-8 pb-12 pt-7 max-[900px]:px-4">
        <div className="flex min-w-0 flex-1 flex-col gap-[30px]">
          <div className="flex flex-col gap-1.5">
            <span className="lbl">{d?.dateLine ?? <Skeleton w={260} />}</span>
            <h1 className="text-24 font-semibold leading-[30px] tracking-[-.015em]">
              {me ? fmt.greeting(me.now) : 'Hello'}, {first}
            </h1>
            {d ? <p className="max-w-[680px] text-14 text-ink-3">{d.headline}</p> : <Skeleton w={420} h={12} />}
          </div>

          {q.isError ? (
            <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
          ) : !d ? (
            <SkeletonLines rows={10} />
          ) : (
            <>
              <section className="flex flex-col gap-0.5" aria-labelledby="needs-h">
                <div className="flex items-baseline justify-between pb-1">
                  <h2 id="needs-h" className="h2">
                    Needs you
                  </h2>
                  <span className="lbl">{d.tasks.length} today</span>
                </div>
                {d.tasks.length === 0 ? (
                  <p className="py-3 text-13 text-ink-3">You’re all caught up. New work from any module lands here.</p>
                ) : (
                  d.tasks.map((t, i) => (
                    <div key={i} className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line-soft py-3 last:border-b-0">
                      <ModuleGlyph color={t.module === 'core' ? '#17181B' : t.color} icon={t.module === 'core' ? CORE_ICON : t.icon} />
                      <div className="flex min-w-0 flex-col leading-[1.35]">
                        <span className="font-medium">{t.title}</span>
                        <span className="truncate text-125 text-ink-3">{t.meta}</span>
                      </div>
                      <ButtonLink size="sm" href={t.href}>
                        {t.action}
                      </ButtonLink>
                    </div>
                  ))
                )}
              </section>

              {d.band.length > 0 && (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] border-y border-line">
                  {d.band.map((b, i) => (
                    <div key={b.label} className={i > 0 ? 'flex flex-col gap-0.5 border-l border-line py-3.5 pl-[18px] pr-[18px] max-[600px]:border-l-0' : 'flex flex-col gap-0.5 py-3.5 pr-[18px]'}>
                      <span className="lbl">{b.label}</span>
                      <span className="num text-22 font-medium tracking-[-.01em]">{b.value}</span>
                      <span className="text-12 text-ink-3">{b.note}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(380px,100%),1fr))] gap-x-9 gap-y-8">
                {d.sections.map((s) => (
                  <section key={s.key} className="flex min-w-0 animate-fade flex-col gap-3.5" aria-labelledby={`sec-${s.key}`}>
                    <div className="flex items-center gap-2.5 border-b border-line pb-2.5">
                      <ModuleGlyph color={s.color} icon={s.icon} size={22} />
                      <h2 id={`sec-${s.key}`} className="h2">
                        {s.name}
                      </h2>
                      <span className="lbl">{s.sub}</span>
                      <Link href={s.href} className="ml-auto inline-flex items-center gap-1 text-125 text-ink-3 hover:text-ink">
                        Open
                        <Icon name="chevRight" size={13} />
                      </Link>
                    </div>
                    {s.bars && s.bars.length > 0 && (
                      <div className="flex flex-col gap-0.5">
                        {s.barsLabel && <span className="lbl pb-1">{s.barsLabel}</span>}
                        {s.bars.map((b, i) => (
                          // Labels can repeat (a widget's own wording) — the row's place keeps it apart.
                          <div key={`${i}-${b.label}`} className="grid h-[26px] grid-cols-[96px_1fr_48px] items-center gap-2.5 text-125">
                            <span className="truncate text-ink-3" title={b.label}>{b.label}</span>
                            <div className="flex h-1.5 rounded-[3px] bg-shell">
                              <span className="block rounded-[3px]" style={{ width: `${b.max ? (b.value / b.max) * 100 : 0}%`, background: s.color, opacity: s.key === 'placement' && !b.strong ? 0.55 : 1 }} />
                            </div>
                            <span className="num text-right">{b.display}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {s.list && s.list.length > 0 && (
                      <div>
                        {s.listLabel && <span className="lbl">{s.listLabel}</span>}
                        {s.list.map((x, i) => (
                          <div key={i} className="flex items-center gap-3 border-b border-line-soft py-[9px] text-13 last:border-b-0">
                            <span className="mono w-[46px] text-ink-3">{x.left}</span>
                            <span className="flex-grow font-medium">{x.title}</span>
                            <span className="num text-125 text-ink-3">{x.meta}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {s.empty && <p className="text-13 text-ink-3">{s.empty}</p>}
                  </section>
                ))}
              </div>
            </>
          )}
        </div>

        <aside className="flex w-[290px] shrink-0 flex-col gap-7 max-[1100px]:hidden">
          <section className="flex flex-col gap-1" aria-labelledby="up-h">
            <div className="flex items-baseline justify-between">
              <h2 id="up-h" className="h2">
                Upcoming
              </h2>
              <span className="lbl">All modules</span>
            </div>
            {!d ? (
              <SkeletonLines rows={4} className="pt-2" />
            ) : d.agenda.length === 0 ? (
              <p className="py-2 text-13 text-ink-3">Nothing scheduled.</p>
            ) : (
              d.agenda.map((a) => (
                <div key={a.id} className="flex gap-3 border-b border-line-soft py-2.5 text-13 last:border-b-0">
                  <span className="w-[3px] shrink-0 rounded-[2px]" style={{ background: a.color }} />
                  <div className="flex w-10 shrink-0 flex-col leading-[1.15]">
                    <b className="num text-15 font-semibold">{a.day}</b>
                    <span className="text-11 uppercase tracking-[.04em] text-ink-3">{a.mon}</span>
                  </div>
                  <div className="flex min-w-0 flex-col leading-[1.35]">
                    <span className="font-medium">{a.title}</span>
                    <span className="text-12 text-ink-3">{a.meta}</span>
                  </div>
                </div>
              ))
            )}
          </section>
          <section className="flex flex-col gap-1" aria-labelledby="rec-h">
            <h2 id="rec-h" className="h2">
              Recent
            </h2>
            {!d ? (
              <SkeletonLines rows={3} className="pt-2" />
            ) : d.recent.length === 0 ? (
              <p className="py-2 text-13 text-ink-3">No recent activity.</p>
            ) : (
              d.recent.map((r) => (
                <div key={r.id} className="flex items-start gap-3 border-b border-line-soft py-[9px] text-13 last:border-b-0">
                  <span className="mono w-10 pt-px text-115 text-ink-3">{r.t}</span>
                  <span className="flex-grow">{r.text}</span>
                </div>
              ))
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
