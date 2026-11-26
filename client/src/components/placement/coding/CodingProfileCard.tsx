'use client';

/**
 * Registration review → Coding profile: the student's public stats on each coding site they added, one platform at a
 * time (tabs). The strip on top only shows what means the same everywhere — active days, longest run, last solved,
 * platforms connected; each platform's numbers stay in its own unit and are never added up. Staff can Refresh.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, SkeletonLines, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { CODING_META, headline, levelsOf, relDay, weekly, type CodingLevel, type CodingPlatform, type CodingPlatformView, type CodingReport, type CodingView } from '@/lib/coding';
import { PlatformMark, REFRESH_ICON, studentCodingKey } from './parts';

/**
 * Difficulty levels on one green ramp, light → dark as they get harder; a level keeps its colour on every platform.
 * Checked with the dataviz validator: lightness falls in even, visible steps and the lightest clears 2:1 on white.
 * "Not rated" / "No level" sit outside the ramp in grey. Every level is also written out with its name and count.
 */
const LEVEL_COLOR: Record<string, string> = { School: '#7DBFA9', Basic: '#5AA48F', Easy: '#3F8F7D', Medium: '#2A6E61', Hard: '#154A41' };
const levelColor = (label: string) => LEVEL_COLOR[label] ?? '#A3A09A';
const nf = (v: number) => v.toLocaleString('en-US');
const PILL: Record<string, string> = { Easy: 'bg-accent-wash text-accent-ink', Medium: 'bg-warn-wash text-warn-ink', Hard: 'bg-danger-wash text-danger' };

export function CodingProfileCard({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = studentCodingKey(userId);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<CodingView>(`/placement/registrations/${userId}/coding`), retry: false, refetchInterval: (x) => (x.state.data?.platforms.some((p) => p.status === 'PENDING') ? 20_000 : false) });
  const refresh = useMutation({
    mutationFn: () => api.post<CodingView>(`/placement/registrations/${userId}/coding/refresh`),
    onSuccess: (r) => {
      qc.setQueryData(key, r);
      toast({ message: 'Coding profile refreshed' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const [picked, setPicked] = useState<CodingPlatform | null>(null);
  const d = q.data;
  const current = d?.platforms.find((p) => p.platform === picked) ?? d?.platforms[0];

  // “Open full coding profile” in the Participation drawer links here with #coding. The card isn't on the page yet
  // when Next.js looks for it, so it brings itself into view once its numbers are in (and it has its full height).
  const ref = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const jumped = useRef(false);
  const settled = !q.isLoading;
  useEffect(() => {
    if (!settled || jumped.current || window.location.hash !== '#coding') return;
    const t = window.setTimeout(() => {
      jumped.current = true;
      ref.current?.scrollIntoView({ block: 'start' });
      // Keyboard and screen-reader users carry on from the card, not from the top of the page.
      if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(t);
  }, [settled]);

  return (
    <section ref={ref} id="coding" aria-labelledby="coding-h" className="scroll-mt-3 rounded-12 border border-card bg-white">
      <div className="flex flex-wrap items-start gap-3 border-b border-line px-4 py-3">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 ref={heading} id="coding-h" tabIndex={-1} className="text-14 font-semibold">
            Coding profile
          </h3>
          <span className="text-125 text-ink-3">Read from the student’s public profiles, not typed in. Each platform is shown on its own — their numbers don’t add up.</span>
        </span>
        {d && d.platforms.length > 0 && (
          <span className="flex items-center gap-2">
            {d.summary.updatedAt && <span className="text-12 text-ink-3">Updated {relDay(d.summary.updatedAt).toLowerCase() === 'today' ? `today, ${fmt.time12(d.summary.updatedAt)}` : relDay(d.summary.updatedAt).toLowerCase()}</span>}
            <Button size="sm" loading={refresh.isPending} onClick={() => refresh.mutate()} title="Read every platform again now">
              {!refresh.isPending && <Icon d={REFRESH_ICON} size={14} />}
              Refresh
            </Button>
          </span>
        )}
      </div>

      <div className="flex flex-col gap-4 px-4 py-4">
        {q.isLoading && <SkeletonLines rows={5} />}
        {q.isError && <p className="text-13 text-danger">{(q.error as Error).message}</p>}
        {d && d.platforms.length === 0 && (
          <p className="text-13 text-ink-3">
            No coding usernames added yet. The student adds them in registration step 4, under <b className="font-medium text-ink-2">Coding profiles</b> (LeetCode, Codeforces, CodeChef, HackerRank, Codewars, GeeksforGeeks).
          </p>
        )}
        {d && d.platforms.length > 0 && current && (
          <>
            <SummaryStrip d={d} />
            <div role="tablist" aria-label="Platform" className="flex flex-wrap gap-1 rounded-10 bg-wash p-1">
              {d.platforms.map((p) => {
                const on = p.platform === current.platform;
                return (
                  <button
                    key={p.platform}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setPicked(p.platform)}
                    className={cx('flex min-w-[150px] flex-1 items-center gap-2.5 rounded-8 border px-3 py-2 text-left text-13 transition-colors', on ? 'border-control-hover bg-white shadow-seg' : 'border-transparent hover:bg-white/60')}
                  >
                    <PlatformMark platform={p.platform} />
                    <span className="flex min-w-0 flex-col leading-tight">
                      <b className="font-semibold">{p.name}</b>
                      <span className={cx('truncate text-115', p.status === 'NOT_FOUND' ? 'text-danger' : 'text-ink-3')}>{headline(p)}</span>
                    </span>
                  </button>
                );
              })}
              {d.missing.map((m) => (
                <span key={m.platform} className="flex min-w-[150px] flex-1 items-center gap-2.5 rounded-8 px-3 py-2 text-13 text-ink-3" title="The student hasn’t added this username">
                  <PlatformMark platform={m.platform} muted />
                  <span className="flex flex-col leading-tight">
                    <b className="font-semibold">{m.name}</b>
                    <span className="text-115">Not added</span>
                  </span>
                </span>
              ))}
            </div>
            <PlatformPanel p={current} />
          </>
        )}
      </div>
    </section>
  );
}

function SummaryStrip({ d }: { d: CodingView }) {
  const s = d.summary;
  const tiles = [
    { label: 'Active days', value: s.activeDays30 != null ? `${s.activeDays30} / 30` : '—', sub: s.activeDays30 != null ? 'solved or submitted, any platform' : 'these platforms don’t share daily activity' },
    { label: 'Longest run', value: s.longestRun30 != null ? fmt.days(s.longestRun30) : '—', sub: 'in the last 30 days' },
    { label: 'Last solved', value: s.lastSolvedAt ? relDay(s.lastSolvedAt) : '—', sub: s.lastSolvedOn ? `on ${s.lastSolvedOn}` : 'not shown by these platforms' },
    { label: 'Platforms connected', value: `${s.connected} of ${s.total}`, sub: d.missing.length ? `${d.missing.map((m) => m.name).join(', ')} not added` : 'all added' },
  ];
  return (
    <div className="grid grid-cols-4 gap-2 max-[900px]:grid-cols-2">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-10 border border-line bg-subtle px-3 py-2.5">
          <span className="block text-12 text-ink-3">{t.label}</span>
          <b className="num block text-20 font-semibold leading-tight">{t.value}</b>
          <span className="block truncate text-115 text-ink-3" title={t.sub}>
            {t.sub}
          </span>
        </div>
      ))}
    </div>
  );
}

function PlatformPanel({ p }: { p: CodingPlatformView }) {
  const r = p.report;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <a href={p.profileUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-135 font-semibold text-link hover:underline">
          @{p.handle} on {p.name}
          <Icon name="external" size={13} />
        </a>
        {r && r.displayName && r.displayName.toLowerCase() !== p.handle.toLowerCase() && <span className="text-125 text-ink-3">Name on the profile: {r.displayName}</span>}
        {p.gained30 != null && p.gained30 > 0 && <span className="text-125 font-medium text-ok">+{p.gained30} solved in the last 30 days</span>}
      </div>
      {p.status !== 'OK' && p.statusText && (
        <div className={cx('flex items-start gap-2 rounded-10 px-3 py-2.5 text-13', p.status === 'NOT_FOUND' ? 'bg-danger-wash text-danger' : p.status === 'ERROR' ? 'bg-warn-wash text-warn-text' : 'bg-shell text-ink-2')}>
          <Icon name={p.status === 'PENDING' ? 'clock' : 'warn'} size={15} className="mt-0.5" />
          <span>
            {p.statusText}
            {p.status === 'NOT_FOUND' && ' — ask the student to correct it in registration step 4.'}
          </span>
        </div>
      )}
      {r && <Report r={r} />}
    </div>
  );
}

function Report({ r }: { r: CodingReport }) {
  const weeks = useMemo(() => weekly(r.activity), [r.activity]);
  const weeksTotal = weeks.reduce((a, w) => a + w.count, 0);
  const wmax = Math.max(1, ...weeks.map((w) => w.count));
  const noun = r.activityKind === 'submissions' ? 'submissions' : 'solved';
  const levels = levelsOf(r);
  return (
    <>
      <div className="grid grid-cols-3 gap-2 max-[900px]:grid-cols-2">
        {r.metrics.map((m) =>
          m.key === 'split' && levels ? (
            <LevelsTile key={m.key} levels={levels} />
          ) : (
            <div key={m.key} className="rounded-10 border border-line px-3 py-2.5">
              <span className="block text-12 text-ink-3">{m.label}</span>
              <b className="num block truncate text-18 font-semibold leading-snug" title={m.value}>
                {m.value}
              </b>
              {m.sub && (
                <span className="block truncate text-115 text-ink-3" title={m.sub}>
                  {m.sub}
                </span>
              )}
            </div>
          ),
        )}
      </div>

      <div className="grid grid-cols-[3fr_2fr] gap-3 max-[900px]:grid-cols-1">
        <Panel title={r.activityKind === 'submissions' ? 'Submissions per week' : 'Problems solved per week'} right={r.activityKind ? `last 12 weeks · ${weeksTotal} ${noun}` : undefined}>
          {r.activityKind ? (
            <>
              <div role="img" aria-label={`${weeksTotal} ${noun} in the last 12 weeks, ${weeks[weeks.length - 1]!.count} this week`} className="flex h-[112px] items-end gap-1.5 border-b border-card pt-2">
                {weeks.map((w) => (
                  <span key={w.to} title={`${fmt.day(w.from)} – ${fmt.day(w.to)}: ${w.count} ${noun}`} className="flex-1 rounded-t-4 bg-accent" style={{ height: Math.max(3, Math.round((w.count / wmax) * 100)) }} />
                ))}
              </div>
              <div className="flex justify-between text-115 text-ink-3">
                <span>12 weeks ago</span>
                <span>This week</span>
              </div>
            </>
          ) : (
            <p className="text-13 text-ink-3">{r.platform === 'codechef' ? 'CodeChef doesn’t share day-by-day activity publicly. Its rating history is on the right.' : 'No activity shared.'}</p>
          )}
        </Panel>
        <Panel title="By difficulty">{levels ? <Levels levels={levels} solved={r.solved} note={r.notes?.difficulty} /> : <p className="text-13 text-ink-3">{noLevels(r)}</p>}</Panel>
      </div>

      <div className="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1">
        <Panel title={r.topicsLabel}>{r.topics?.length ? <Topics t={r.topics} /> : <p className="text-13 text-ink-3">Not shared by {CODING_META[r.platform].name}.</p>}</Panel>
        <Panel title="Contest rating" right={r.contest.length ? `${r.contest.length} contests · now ${r.contest[r.contest.length - 1]!.rating.toLocaleString('en-US')}` : undefined}>
          {r.contest.length > 1 ? <RatingLine c={r.contest} name={CODING_META[r.platform].name} /> : <p className="text-13 text-ink-3">{r.contest.length ? 'Only one rated contest so far.' : (r.notes?.contest ?? `No rated contests on ${CODING_META[r.platform].name}.`)}</p>}
        </Panel>
      </div>

      {r.recent.length > 0 && (
        <div className="flex flex-col">
          <h4 className="pb-1 text-13 font-semibold">Recently solved</h4>
          {r.recent.slice(0, 6).map((x, i) => (
            <div key={`${x.title}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft py-2 text-13 last:border-b-0">
              {x.url ? (
                <a href={x.url} target="_blank" rel="noreferrer noopener" className="min-w-0 flex-1 truncate text-link hover:underline">
                  {x.title}
                </a>
              ) : (
                <span className="min-w-0 flex-1 truncate">{x.title}</span>
              )}
              {x.difficulty && <span className={cx('rounded-6 px-2 py-0.5 text-115 font-semibold', PILL[x.difficulty] ?? 'bg-shell text-ink-2')}>{x.difficulty}</span>}
              {x.lang && <span className="w-[110px] truncate font-mono text-12 text-ink-2">{x.lang}</span>}
              <span className="w-[90px] text-right text-12 text-ink-3">{relDay(x.when)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Panel({ title, right, children }: { title: string; right?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-12 border border-line p-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-13 font-semibold">{title}</h4>
        {right && <span className="text-115 text-ink-3">{right}</span>}
      </div>
      {children}
    </div>
  );
}

/** Why a platform shows no difficulty split. */
function noLevels(r: CodingReport): string {
  const name = CODING_META[r.platform].name;
  if (!r.solved) return `Nothing solved on ${name} yet.`;
  if (r.platform === 'gfg' && r.levels === undefined) return 'Refresh to read GeeksforGeeks’ five levels.';
  return r.notes?.difficulty ?? `${name}’s public profile doesn’t split solved problems by difficulty.`;
}

/** The Solved-by-difficulty tile: "Easy 72  Medium 1  Hard 1" — every count right after its level's name. */
function LevelsTile({ levels }: { levels: CodingLevel[] }) {
  return (
    <div className="rounded-10 border border-line px-3 py-2.5">
      <span className="block text-12 text-ink-3">Solved by difficulty</span>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 pt-1">
        {levels.map((l) => (
          <span key={l.label} className="whitespace-nowrap text-13 text-ink-2" title={l.hint ? `${l.label} — ${l.hint}` : undefined}>
            {l.label} <b className={cx('num text-16 font-semibold', l.solved ? 'text-ink' : 'text-ink-4')}>{nf(l.solved)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * By difficulty: a thin bar split by level (hover a part for its count and share), then every level the platform uses
 * — zeros too — with its count (and LeetCode's "of" total), and the total they add up to.
 */
function Levels({ levels, solved, note }: { levels: CodingLevel[]; solved: number | null; note?: string }) {
  const sum = levels.reduce((a, l) => a + l.solved, 0);
  const parts = levels.filter((l) => l.solved > 0);
  const ofSite = levels.some((l) => l.total != null);
  return (
    <>
      <div role="img" aria-label={`${nf(sum)} solved — ${levels.map((l) => `${l.label} ${nf(l.solved)}`).join(', ')}`} className="flex gap-[2px]">
        {parts.length ? (
          parts.map((l) => (
            <span key={l.label} title={`${l.label}: ${nf(l.solved)} solved · ${Math.round((l.solved / sum) * 100)}%`} className="min-w-1 py-1" style={{ flex: `${l.solved} 1 0` }}>
              <span className="block h-2 rounded-full" style={{ background: levelColor(l.label) }} />
            </span>
          ))
        ) : (
          <span className="my-1 block h-2 w-full rounded-full bg-line-soft" />
        )}
      </div>
      <div className="flex flex-col gap-1.5 text-13">
        {levels.map((l) => (
          <span key={l.label} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: levelColor(l.label) }} />
            <span className={cx('shrink-0', !l.solved && 'text-ink-3')}>{l.label}</span>
            <span className="min-w-0 flex-1 truncate text-115 text-ink-4" title={l.hint}>
              {l.hint}
            </span>
            <b className={cx('num font-semibold', !l.solved && 'text-ink-4')}>{nf(l.solved)}</b>
            {ofSite && <span className="num w-[54px] shrink-0 text-right text-12 text-ink-3">{l.total != null ? `of ${nf(l.total)}` : ''}</span>}
          </span>
        ))}
        <span className="flex items-center gap-2 border-t border-line-soft pt-1.5">
          <span className="flex-1 font-medium">Total solved</span>
          <b className="num font-semibold">{nf(sum)}</b>
          {ofSite && <span className="w-[54px] shrink-0" />}
        </span>
      </div>
      {solved != null && sum !== solved && <p className="text-12 text-warn-text">The profile’s own total is {nf(solved)}, but its levels add up to {nf(sum)}.</p>}
      {note && <p className="text-12 text-ink-3">{note}</p>}
    </>
  );
}

function Topics({ t }: { t: Array<{ name: string; solved: number }> }) {
  const max = Math.max(1, ...t.map((x) => x.solved));
  return (
    <div className="flex flex-col gap-2">
      {t.slice(0, 8).map((x) => (
        <div key={x.name} className="flex items-center gap-2.5 text-13">
          <span className="w-[140px] shrink-0 truncate text-ink-2" title={x.name}>
            {x.name}
          </span>
          <span className="h-2 flex-1 overflow-hidden rounded-4 bg-accent-row">
            <span className="block h-2 rounded-4 bg-accent" style={{ width: `${(x.solved / max) * 100}%` }} />
          </span>
          <b className="num w-10 text-right font-semibold">{x.solved}</b>
        </div>
      ))}
    </div>
  );
}

function RatingLine({ c, name }: { c: Array<{ label: string; rating: number; t: number }>; name: string }) {
  const pts = c.slice(-30);
  const min = Math.min(...pts.map((x) => x.rating));
  const max = Math.max(...pts.map((x) => x.rating));
  const span = Math.max(1, max - min);
  const W = 520;
  const H = 120;
  const line = pts.map((x, i) => `${Math.round((i * W) / (pts.length - 1))},${Math.round(8 + (1 - (x.rating - min) / span) * (H - 16))}`).join(' ');
  const best = Math.max(...c.map((x) => x.rating));
  return (
    <>
      <div className="flex gap-2">
        <div className="num flex flex-col justify-between text-115 text-ink-3">
          <span>{max.toLocaleString('en-US')}</span>
          <span>{min.toLocaleString('en-US')}</span>
        </div>
        <svg role="img" aria-label={`${name} rating over the last ${pts.length} contests, from ${pts[0]!.rating} to ${pts[pts.length - 1]!.rating}, best ${best}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[120px] min-w-0 flex-1 overflow-visible">
          <line x1="0" y1={H - 1} x2={W} y2={H - 1} stroke="#E4E2DD" strokeWidth="1" />
          <polyline points={line} fill="none" stroke="#1D5D52" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <span className="text-12 text-ink-3">
        Best {best.toLocaleString('en-US')} · first contest {fmt.date(new Date(c[0]!.t))}
        {pts.length < c.length ? ` · showing the last ${pts.length}` : ''}
      </span>
    </>
  );
}
