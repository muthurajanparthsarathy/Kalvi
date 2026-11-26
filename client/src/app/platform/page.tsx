'use client';

/**
 * Super admin dashboard — the platform at a glance, laid out like a college's Overview tab so the two read as one:
 * four metric cards that open their lists; what needs the Kalvi team across the colleges, each with where to act;
 * engagement (sign-ins and each module's activity — opened large with the corner button) beside the colleges by stage
 * (its window lists each stage's colleges); every module's adoption across the colleges (filters, search, its top
 * list); how each college is doing; the latest changes across the colleges beside the subscriptions and the colleges
 * still onboarding. The modules report their own numbers (server: `platformInsights` on each manifest), so a new
 * module shows up here by itself. Information only — actions live on each college's page.
 * Styles: the college Overview tab's own (colleges/[id]/Overview.module.css, `co`), plus _components/overview.module.css
 * (`s`) for what only this page has — the donut, the colleges table, the windows.
 * Data: GET /platform/overview, /platform/overview/context (attention, module use, licences, recent changes) and
 * /platform/overview/stages (the onboarding colleges, recounted).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { ErrorState, SkeletonLines, Status } from '@/components/ui';
import { Sparkline } from '@/components/ui/Sparkline';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { Overview, OverviewContext } from '@/lib/platform';
import { ExpandWindow, P, TRACK, TrendWindow, day, type Series } from './_components/insights';
import s from './_components/overview.module.css';
import { STEP, StageColleges, type StageCollege, type StageGroup } from './_components/StageColleges';
import { MODULES } from './colleges/[id]/Overview';
import co from './colleges/[id]/Overview.module.css';
import { OverviewCharts } from './colleges/[id]/OverviewCharts';

/** Draft → Onboarding → Live, light to dark in the Overview's green; Suspended (grey) shows only when there is one. */
const STAGES = [
  { key: 'draft', label: 'Draft', color: '#d5e4dd', href: '/platform/colleges?stage=DRAFT' },
  { key: 'onboarding', label: 'Onboarding', color: '#7fb59d', href: '/platform/colleges?stage=ONBOARDING' },
  { key: 'live', label: 'Live', color: '#1d6b59', href: '/platform/colleges?view=live' },
  { key: 'suspended', label: 'Suspended', color: '#b9c0cc', href: '/platform/colleges?stage=SUSPENDED' },
] as const;

type Mod = Overview['modules'][number];
type ModuleUse = OverviewContext['moduleUse'][string];
type ModuleFilter = 'all' | 'used' | 'review';

export default function PlatformOverview() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['platform', 'overview'], queryFn: () => api.get<Overview>('/platform/overview') });
  const ctx = useQuery({ queryKey: ['platform', 'overview', 'context'], queryFn: () => api.get<OverviewContext>('/platform/overview/context') });
  const d = q.data;
  const c = ctx.data;
  // Cards opened large — each window grows out of its card.
  const [bigTrend, setBigTrend] = useState<DOMRect | null>(null);
  const [bigStage, setBigStage] = useState<DOMRect | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['platform', 'overview'] });

  return (
    <div className={cx(s.scope, s.page)}>
      <header className={s.head}>
        <h1 className={s.title}>Dashboard</h1>
        <p className={s.subtitle}>Platform health, usage and growth at a glance.</p>
      </header>

      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !d ? (
        <OverviewSkeleton />
      ) : (
        <div className={co.overview}>
          <Metrics d={d} />

          {c && c.attention.length > 0 && <Attention items={c.attention} />}

          {/* Engagement day by day, beside where the colleges stand and the money (the college tab's Subscription slot). */}
          <div className={co.analyticsGrid}>
            <OverviewCharts daily={d.daily} modules={chartModules(d)} onExpand={setBigTrend} />
            <div className={co.contextStack}>
              <section className={cx(co.card, co.subscription)} aria-labelledby="stages-heading">
                <CardHeading id="stages-heading" icon="building" title="Colleges by stage" action={<ExpandButton label="Colleges by stage" onExpand={setBigStage} />} />
                <StageDonut stages={d.stages} />
              </section>
              <Subscriptions money={d.money} licences={c?.licences} />
            </div>
          </div>

          <Modules d={d} use={c?.moduleUse} onRetry={refresh} />

          <section className={cx(co.card, s.tableCard)} aria-labelledby="colleges-heading">
            <CardHeading id="colleges-heading" icon="layers" title="How each college is doing" action={<Link href="/platform/colleges" className={co.textButton}>All colleges</Link>} />
            <CollegeTable d={d} />
          </section>

          <div className={co.bottomGrid}>
            <RecentActivity items={c?.recent} now={d.now} />
            <div className={co.contextStack}>
              <Onboarding />
            </div>
          </div>

          <footer className={co.overviewFooter}>
            <Icon name="info" size={14} />
            <span>Trends cover the last 30 days.</span>
            <span>Times in IST</span>
          </footer>
        </div>
      )}

      {bigTrend && d && <TrendWindow from={bigTrend} title="Platform engagement" icon={P.pulse} start={{ key: 'sign-ins', range: 30, kind: 'line' }} series={trendSeries(d)} onClose={() => setBigTrend(null)} />}
      {bigStage && d && (
        <ExpandWindow from={bigStage} title="Colleges by stage" icon={P.pie} width={1240} onClose={() => setBigStage(null)}>
          <StageBoard stages={d.stages} />
        </ExpandWindow>
      )}
    </div>
  );
}

/** The platform's modules as the engagement chart reads them: in use (at any college) or not. */
const chartModules = (d: Overview) =>
  d.modules.map((m) => ({ key: m.key, name: m.name, shortName: m.shortName, icon: m.icon, status: (m.colleges > 0 ? 'active' : 'off') as 'active' | 'off', trialEndsOn: null, insights: m.insights, failed: m.failed }));

/** Sign-ins and each module's activity, for the engagement window (all 30 days; the window cuts the range). */
function trendSeries(d: Overview): Series[] {
  return [
    { key: 'sign-ins', name: 'Sign-ins', label: 'People signed in', title: 'People signed in', unit: ['person', 'people'], points: d.daily.map((x) => ({ date: x.date, value: x.signIns })) },
    ...d.modules.flatMap((m) => {
      const a = m.insights?.activity;
      return a ? [{ key: m.key, name: m.shortName || m.name, label: a.label, title: `${m.name} ${a.label.toLowerCase()}`, unit: a.unit, points: d.daily.map((x, k) => ({ date: x.date, value: a.points[k] ?? 0 })) }] : [];
    }),
  ];
}

/* ───────────────────────────── metrics and attention ───────────────────────────── */

/** The four headline numbers; each opens its list. The notes carry numbers only. */
function Metrics({ d }: { d: Overview }) {
  const st = d.stages;
  const activated = st.total - st.draft;
  const activeColleges = d.colleges.filter((x) => x.active7 > 0).length;
  const renewals = d.money.renewals.length;
  return (
    <section className={co.metrics} aria-label="Platform key metrics">
      <Metric
        icon="building"
        label="Colleges"
        value={fmt.int(st.total)}
        href="/platform/colleges"
        note={
          <>
            <b>{st.live}</b> live · <b>{st.onboarding}</b> onboarding · <b>{st.draft}</b> draft
            {st.suspended ? (
              <>
                {' '}
                · <b>{st.suspended}</b> suspended
              </>
            ) : null}
          </>
        }
      />
      <Metric icon="cap" label="Students" value={fmt.int(d.totals.students)} note={<><b>{fmt.int(d.totals.staff)}</b> faculty &amp; staff</>} />
      <Metric icon="chart" label="Weekly active users" value={fmt.int(d.totals.active7)} accent note={<><b>{activeColleges}</b> of <b>{activated}</b> colleges</>} />
      <Metric
        icon="bag"
        label="Annual contract value"
        value={d.money.acv ? fmt.inrShort(d.money.acv) : '—'}
        title={d.money.acv ? fmt.inr(d.money.acv) : undefined}
        href="/platform/colleges?view=renewing"
        note={<><b>{renewals}</b> {renewals === 1 ? 'renewal' : 'renewals'} in 60 days</>}
      />
    </section>
  );
}

function Metric({ icon, label, value, note, accent, href, title }: { icon: IconName; label: string; value: ReactNode; note: ReactNode; accent?: boolean; href?: string; title?: string }) {
  const body = (
    <>
      <div className={co.metricTop}>
        <span>{label}</span>
        <Icon name={icon} size={18} />
      </div>
      <strong className={co.metricValue} title={title}>
        {value}
      </strong>
      <span className={co.metricNote}>{note}</span>
    </>
  );
  const cls = cx(co.card, co.metric, accent && co.metricAccent, href && co.metricClickable);
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** What needs a look across the colleges — worst first; four shown, the rest on "View all". Each opens where to act. */
function Attention({ items }: { items: OverviewContext['attention'] }) {
  const router = useRouter();
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 4);
  return (
    <section className={co.attention} aria-label="Needs your attention">
      <div className={co.attentionHeading}>
        <span className={co.attentionIcon}>
          <Icon name="warn" size={20} />
        </span>
        <h3>
          Needs your attention <span className={co.count}>{items.length}</span>
        </h3>
        {items.length > 4 && (
          <button type="button" className={co.textButton} onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? 'Show less' : `View all ${items.length}`}
            <Icon name={all ? 'chevUp' : 'chevDown'} size={14} />
          </button>
        )}
      </div>
      <div className={co.attentionItems}>
        {shown.map((a) => (
          <div key={`${a.collegeId}-${a.text}`} className={co.attentionItem}>
            <span className={cx(co.alertMark, a.tone === 'danger' && co.alertDanger)} aria-hidden="true" />
            <span>
              {a.tone === 'danger' && <span className="sr-only">Urgent: </span>}
              <b className="font-semibold">{a.college}</b> · {a.text}
            </span>
            <button type="button" onClick={() => router.push(a.href)}>
              {a.action}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function CardHeading({ id, icon, title, action }: { id: string; icon: IconName; title: string; action?: ReactNode }) {
  return (
    <div className={co.cardHeading}>
      <div>
        <h3 id={id}>
          <Icon name={icon} size={17} />
          {title}
        </h3>
      </div>
      {action}
    </div>
  );
}

/** The corner button that opens a card large — handed the card's box, so the window grows out of it. */
function ExpandButton({ label, onExpand }: { label: string; onExpand: (from: DOMRect) => void }) {
  return (
    <button type="button" className={s.expandBtn} aria-label={`Open ${label} large`} title="Expand" onClick={(e) => onExpand((e.currentTarget.closest('section') ?? e.currentTarget).getBoundingClientRect())}>
      <Icon d={P.expand} size={14} />
    </button>
  );
}

/* ───────────────────────────── modules ───────────────────────────── */

/** Every module across the colleges, with All · In use · Needs review and a search (the college tab's module section). */
function Modules({ d, use, onRetry }: { d: Overview; use: OverviewContext['moduleUse'] | undefined; onRetry: () => void }) {
  const [filter, setFilter] = useState<ModuleFilter>('all');
  const [search, setSearch] = useState('');
  const searchId = useId();
  const activated = d.stages.total - d.stages.draft;
  // Needs review: its numbers failed, a college's trial ended, or it is in use but nothing happened in 30 days.
  const review = (m: Mod) => m.failed || (use?.[m.key]?.trialEnded ?? 0) > 0 || (m.colleges > 0 && !!m.insights && m.insights.activity.points.every((n) => n === 0));
  const term = search.trim().toLowerCase();
  const visible = d.modules.filter((m) => (filter === 'all' || (filter === 'used' ? m.colleges > 0 : review(m))) && `${m.name} ${m.shortName}`.toLowerCase().includes(term));
  const filters = [
    { key: 'all', label: 'All modules', count: d.modules.length },
    { key: 'used', label: 'In use', count: d.modules.filter((m) => m.colleges > 0).length },
    { key: 'review', label: 'Needs review', count: d.modules.filter(review).length },
  ] as const;
  return (
    <section className={co.moduleSection} aria-labelledby="modules-heading">
      <div className={co.sectionHeading}>
        <div>
          <h3 id="modules-heading">
            Modules &amp; adoption <span className={co.count}>{d.modules.length}</span>
          </h3>
        </div>
        <Link href="/platform/plans" className={co.outlineButton}>
          <Icon name="arrange" size={15} />
          Plans &amp; pricing
        </Link>
      </div>
      <div className={co.moduleToolbar}>
        <div className={co.filters} role="group" aria-label="Filter modules">
          {filters.map((f) => (
            <button type="button" key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label}
              <span>{f.count}</span>
            </button>
          ))}
        </div>
        <div className={co.moduleSearch}>
          <Icon name="search" size={16} />
          <label htmlFor={searchId} className="sr-only">
            Search modules
          </label>
          <input id={searchId} placeholder="Find a module…" value={search} onChange={(e) => setSearch(e.target.value)} />
          {search && (
            <button type="button" aria-label="Clear module search" onClick={() => setSearch('')}>
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
      </div>
      {visible.length ? (
        <div className={co.moduleGrid}>
          {visible.map((m) => (
            <ModuleAdoption key={m.key} m={m} use={use?.[m.key]} activated={activated} onRetry={onRetry} />
          ))}
        </div>
      ) : (
        <div className={cx(co.card, co.noModules)}>
          <Icon name={filter === 'review' && !term ? 'circleCheck' : 'search'} size={26} />
          <h4>{filter === 'review' && !term ? 'No modules need review' : 'No matching modules'}</h4>
          <button
            type="button"
            className={co.textButton}
            onClick={() => {
              setSearch('');
              setFilter('all');
            }}
          >
            Show all modules
          </button>
        </div>
      )}
    </section>
  );
}

/** One module across the colleges — the college tab's module card, counted over every college. */
function ModuleAdoption({ m, use, activated, onRetry }: { m: Mod; use: ModuleUse | undefined; activated: number; onRetry: () => void }) {
  const router = useRouter();
  const config = MODULES[m.key] ?? { color: '#63758c', description: 'Campus operations & activity' };
  const insights = m.insights;
  const points = insights?.activity.points ?? [];
  const total = points.reduce((a, n) => a + n, 0);
  const top = insights?.top;
  const topMax = Math.max(...(top?.rows.map((r) => r.value) ?? []), 1);
  const off = m.colleges === 0;
  const trials = [use?.trial ? `${use.trial} on trial` : null, use?.trialEnded ? `${use.trialEnded} trial ended` : null].filter(Boolean).join(' · ');
  return (
    <article className={cx(co.card, co.moduleCard, off && !insights && co.moduleOff)} style={{ '--module-color': config.color } as CSSProperties}>
      <div className={co.moduleCardHeader}>
        <span className={co.moduleIcon}>
          <Icon d={m.icon} size={21} />
        </span>
        <div>
          <h4>{m.name}</h4>
          <p>{config.description}</p>
        </div>
        <span className={cx(co.pill, off ? co.neutral : co.success)}>{off ? 'Not in use' : `${m.colleges} of ${activated} ${activated === 1 ? 'college' : 'colleges'}`}</span>
      </div>
      {trials && (
        <div className={cx(co.trialNote, (use?.trialEnded ?? 0) > 0 && co.dangerText)}>
          <Icon name="clock" size={13} />
          {trials}
        </div>
      )}
      {m.failed ? (
        <div className={co.moduleUnavailable}>
          <Icon name="warn" size={22} />
          <b>Metrics couldn’t be loaded</b>
          <button type="button" className={co.textButton} onClick={onRetry}>
            Retry metrics
          </button>
        </div>
      ) : insights ? (
        <>
          <dl className={co.moduleMetrics}>
            {insights.stats.map((st) => (
              <div key={st.label}>
                <dt>{st.label}</dt>
                <dd>{st.value == null ? '—' : `${fmt.int(st.value)}${st.format === 'pct' ? '%' : ''}`}</dd>
              </div>
            ))}
          </dl>
          <div className={co.moduleTrend}>
            <div>
              <span className={co.label}>LAST 30 DAYS</span>
              <b>
                {fmt.int(total)} <span>{insights.activity.unit[total === 1 ? 0 : 1]}</span>
              </b>
            </div>
            <Sparkline values={points} width={120} height={35} color={config.color} label={`${m.name}: ${insights.activity.label} over the last 30 days`} />
          </div>
          {top && top.rows.length > 0 && (
            <details className={co.topDetails}>
              <summary>
                {top.title}
                <span>
                  {top.rows.length}
                  <Icon name="chevDown" size={13} />
                </span>
              </summary>
              <ol>
                {top.rows.map((row) => (
                  <li key={row.id}>
                    <div>
                      <b title={row.name}>{row.name}</b>
                      <span>{row.sub}</span>
                    </div>
                    <strong>
                      {fmt.int(row.value)} <span>{top.unit[row.value === 1 ? 0 : 1]}</span>
                    </strong>
                    <span className={co.topBar} style={{ width: `${(row.value / topMax) * 100}%` }} />
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      ) : (
        <div className={co.moduleUnavailable}>
          <Icon name={off ? 'layers' : 'chart'} size={24} />
          <b>{off ? 'Not used by any college yet' : 'No numbers yet'}</b>
        </div>
      )}
      <div className={co.moduleFooter}>
        <span>{off ? 'In the module catalogue' : `${use?.active ?? 0} active · ${use?.trial ?? 0} on trial`}</span>
        <button type="button" onClick={() => router.push(`/platform/colleges?module=${m.key}`)}>
          {off ? 'View colleges' : 'Open colleges'}
        </button>
      </div>
    </article>
  );
}

/* ───────────────────────────── activity, money, onboarding ───────────────────────────── */

/** The latest changes logged across all colleges — each with its college (which opens its Activity tab). */
function RecentActivity({ items, now }: { items: OverviewContext['recent'] | undefined; now: string }) {
  return (
    <section className={cx(co.card, co.activity)} aria-labelledby="activity-heading">
      <CardHeading id="activity-heading" icon="history" title="Recent activity" />
      {!items ? (
        <SkeletonLines rows={5} className="px-[22px] py-3" />
      ) : items.length === 0 ? (
        <div className={co.emptyState}>
          <Icon name="history" size={26} />
          <h4>No activity recorded yet</h4>
        </div>
      ) : (
        <ol className={co.timeline}>
          {items.map((r) => (
            <li key={r.id}>
              <span className={cx(co.timelineIcon, r.kalvi && co.teamIcon)}>
                <Icon name={r.kalvi ? 'building' : 'person'} size={16} />
              </span>
              <div className={co.timelineContent}>
                <p>{r.summary}</p>
                <span>
                  <b>{r.who}</b>
                  {r.kalvi && <span className={co.teamLabel}>Kalvi team</span>}
                  <Link href={`/platform/colleges/${r.collegeId}?tab=activity`} className={s.collegeTag}>
                    {r.college}
                  </Link>
                </span>
              </div>
              <time dateTime={r.at} title={fmt.dayTime(r.at)}>
                {fmt.ago(r.at, now)}
                <span>{fmt.day(r.at)}</span>
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** The money and the seats: annual value, renewals in the next 60 days, trials, and licences used across the colleges. */
function Subscriptions({ money, licences }: { money: Overview['money']; licences: OverviewContext['licences'] | undefined }) {
  const pct = licences && licences.licensed ? Math.round((licences.students / licences.licensed) * 100) : null;
  return (
    <section className={cx(co.card, co.subscription)} aria-labelledby="subs-heading">
      <CardHeading id="subs-heading" icon="calendar" title="Subscriptions" action={<Link href="/platform/colleges?view=renewing" className={co.textButton}>Renewals</Link>} />
      <div className={co.renewalHero}>
        <span className={co.label}>Annual contract value</span>
        <strong>{fmt.inr(money.acv)}</strong>
      </div>
      <div className={co.subscriptionFacts}>
        <Fact label="Renewals · 60 days" value={fmt.int(money.renewals.length)} />
        <Fact label="Trials" value={fmt.int(money.trials.length)} />
      </div>
      {licences && pct != null && (
        <div className={co.capacity}>
          <div className={co.capacityLabel}>
            <span>Student licence usage</span>
            <b className={licences.over ? co.dangerText : ''}>{pct}%</b>
          </div>
          <div className={cx(co.progress, pct >= 90 && co.progressWarn)} role="meter" aria-label="Student licences used across colleges" aria-valuemin={0} aria-valuemax={Math.max(licences.licensed, licences.students, 1)} aria-valuenow={licences.students}>
            <span style={{ width: `${Math.min(pct, 100)}%` }} />
          </div>
          <p>
            <b>{fmt.int(licences.students)}</b> students <span>of {fmt.int(licences.licensed)} licensed seats</span>
          </p>
          {licences.over > 0 && (
            <span className={co.dangerText}>
              {licences.over} {licences.over === 1 ? 'college' : 'colleges'} over the licence
            </span>
          )}
        </div>
      )}
      {money.renewals.length > 0 && (
        <ul className={s.miniList} aria-label="Renewals in the next 60 days">
          {money.renewals.map((r) => (
            <li key={r.id}>
              <Link href={`/platform/colleges/${r.id}?tab=subscription`}>{r.name}</Link>
              <span>{day(r.date)}</span>
              <b>{fmt.inr(r.acv)}</b>
            </li>
          ))}
        </ul>
      )}
      {money.trials.length > 0 && (
        <ul className={s.miniList} aria-label="Trials">
          {money.trials.map((t) => (
            <li key={t.id}>
              <Link href={`/platform/colleges/${t.id}?tab=modules`}>{t.name}</Link>
              <span>{t.modules.join(', ')}</span>
              <b className={t.ended ? co.dangerText : undefined}>{t.endsOn ? `${t.ended ? 'Ended' : 'Ends'} ${day(t.endsOn)}` : 'Trial'}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={co.fact}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

/** The colleges still onboarding: their exact step, setup out of 8 (recounted), the next step and whose move it is. */
function Onboarding() {
  const q = useQuery({ queryKey: ['platform', 'overview', 'stages'], queryFn: () => api.get<{ colleges: StageCollege[] }>('/platform/overview/stages') });
  const rows = (q.data?.colleges ?? []).filter((x) => x.group === 'onboarding');
  return (
    <section className={cx(co.card, co.setup)} aria-labelledby="onboarding-heading">
      <CardHeading id="onboarding-heading" icon="circleCheck" title="Onboarding" action={<Link href="/platform/colleges?stage=ONBOARDING" className={co.textButton}>View all</Link>} />
      {q.isLoading ? (
        <SkeletonLines rows={3} className="pt-3" />
      ) : q.isError ? (
        <p className={co.contactEmpty}>Couldn’t load the onboarding colleges</p>
      ) : rows.length === 0 ? (
        <p className={co.contactEmpty}>No colleges onboarding</p>
      ) : (
        <ul className={s.onbList}>
          {rows.map((x) => (
            <li key={x.id}>
              <div className={s.onbTop}>
                <Link href={`/platform/colleges/${x.id}?tab=setup`} className={s.onbName}>
                  {x.name}
                </Link>
                <span className={cx(co.pill, x.stage === 'READY' ? co.success : x.stage === 'INVITE_EXPIRED' ? co.danger : co.warning)}>{STEP[x.stage]?.label ?? x.stage}</span>
              </div>
              {x.setup && (
                <div className={co.setupSegments} role="meter" aria-label={`${x.name}: setup`} aria-valuemin={0} aria-valuemax={x.setup.total} aria-valuenow={x.setup.done}>
                  {Array.from({ length: x.setup.total }, (_, i) => (
                    <span key={i} className={i < x.setup!.done ? co.segmentDone : ''} />
                  ))}
                </div>
              )}
              {x.next && (
                <div className={s.onbNext}>
                  <span>
                    {x.next.title}
                    {x.next.detail ? ` · ${x.next.detail}` : ''}
                  </span>
                  <span>{x.next.who}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OverviewSkeleton() {
  return (
    <div className={co.overview} role="status" aria-label="Loading the overview">
      <div className={co.metrics}>
        {[0, 1, 2, 3].map((n) => (
          <div className={cx(co.card, co.metric)} key={n}>
            <SkeletonLines rows={3} />
          </div>
        ))}
      </div>
      <div className={co.analyticsGrid}>
        <div className={cx(co.card, s.skelCard, s.skelTall)}>
          <SkeletonLines rows={7} />
        </div>
        <div className={cx(co.card, s.skelCard)}>
          <SkeletonLines rows={7} />
        </div>
      </div>
      <div className={co.moduleGrid}>
        {[0, 1, 2].map((n) => (
          <div className={cx(co.card, s.skelCard)} key={n}>
            <SkeletonLines rows={5} />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────────── colleges table and stages ───────────────────────────── */

/** Every college: its stage and people, each module's columns (tagged with the module), activity this week, last sign-in. */
function CollegeTable({ d }: { d: Overview }) {
  const cols = d.modules.flatMap((m) => (m.insights?.columns ?? []).map((c) => ({ key: `${m.key}-${c.label}`, tag: m.shortName, label: c.label, values: c.values })));
  const widths = [28, 160, 92, 64, 48, ...cols.map(() => 70), 64, 92];
  const template = widths.map((w, k) => (k === 1 ? `minmax(${w}px,1.5fr)` : `${w}px`)).join(' ');
  const minWidth = widths.reduce((a, b) => a + b, 0) + 10 * (widths.length - 1) + 32;
  return (
    <div className="overflow-x-auto">
      <div role="table" aria-label="How each college is doing" className={s.table} style={{ minWidth }}>
        <div role="row" className={cx('grid items-end gap-2.5', s.tableHead)} style={{ gridTemplateColumns: template }}>
          <span role="columnheader">S.No</span>
          <span role="columnheader">College</span>
          <span role="columnheader">Stage</span>
          <span role="columnheader" className="text-right">
            Students
          </span>
          <span role="columnheader" className="text-right">
            Staff
          </span>
          {cols.map((c) => (
            <span key={c.key} role="columnheader" className="text-right">
              <span className={s.colTag}>{c.tag}</span>
              {c.label}
            </span>
          ))}
          <span role="columnheader" className="text-right">
            Active · 7 days
          </span>
          <span role="columnheader" className="text-right">
            Last sign-in
          </span>
        </div>
        {d.colleges.map((c, i) => (
          <div role="row" key={c.id} className={cx('grid items-center gap-2.5', s.tableRow)} style={{ gridTemplateColumns: template }}>
            <span role="cell" className={cx('num', s.ink3)}>
              {i + 1}
            </span>
            <span role="cell" className="flex min-w-0 flex-col leading-[1.35]">
              <Link href={`/platform/colleges/${c.id}`} className="truncate font-semibold hover:underline" title={c.name}>
                {c.name}
              </Link>
              <span className={cx('truncate text-12', s.ink2)}>
                {c.code}
                {c.city ? ` · ${c.city}` : ''}
              </span>
            </span>
            <span role="cell">
              <Status color={c.stage === 'LIVE' ? '#2F7A4D' : '#A3A6AC'} className={c.stage === 'LIVE' ? 'st-live' : undefined}>
                {c.stageLabel}
              </Status>
            </span>
            <Num v={c.students} strong />
            <Num v={c.staff} />
            {cols.map((col) => (
              <Num key={col.key} v={col.values[c.id] ?? 0} />
            ))}
            <Num v={c.active7} />
            <span role="cell" className={cx('num text-right text-12', c.lastSignIn ? s.ink2 : s.ink3)}>
              {c.lastSignIn ? day(c.lastSignIn) : '—'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Colleges by stage, opened large: the donut and legend pick a stage (Onboarding first, when there is one); its
 * colleges are listed below with what matters at that stage.
 */
function StageBoard({ stages }: { stages: Overview['stages'] }) {
  const [group, setGroup] = useState<StageGroup>(stages.onboarding ? 'onboarding' : stages.live ? 'live' : stages.draft ? 'draft' : 'onboarding');
  return (
    <>
      <StageDonut stages={stages} big picked={group} onPick={setGroup} />
      <StageColleges group={group} />
    </>
  );
}

/**
 * Colleges by stage: a donut (count in the middle) and a legend; hovering either side picks out the stage, clicking
 * opens its list. `big`: drawn large, for the card's window — where, with `onPick`, clicking picks the stage instead.
 */
function StageDonut({ stages, big = false, picked, onPick }: { stages: Overview['stages']; big?: boolean; picked?: StageGroup; onPick?: (key: StageGroup) => void }) {
  const router = useRouter();
  const [hot, setHot] = useState<string | null>(null);
  const parts = STAGES.filter((st) => st.key !== 'suspended' || (stages.suspended ?? 0) > 0).map((st) => ({ ...st, value: stages[st.key] ?? 0 }));
  const sum = parts.reduce((a, p) => a + p.value, 0);
  const pct = (v: number) => (sum ? Math.round((v / sum) * 100) : 0);
  const SWEEP = 650; // ms for the whole ring to draw
  let acc = 0;
  const segs = parts
    .filter((p) => p.value > 0)
    .map((p) => {
      const share = (p.value / sum) * 100;
      const seg = { ...p, share, start: acc };
      acc += share;
      return seg;
    });
  const h = parts.find((p) => p.key === hot);
  return (
    <div className={cx(s.stage, big && s.stageBig)}>
      <div className={s.donut}>
        <svg viewBox="0 0 124 124" width={big ? 176 : 124} height={big ? 176 : 124} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
          <circle cx="62" cy="62" r="54" fill="none" stroke={TRACK} strokeWidth="16" />
          <g transform="rotate(-90 62 62)">
            {segs.map((g) => (
              <circle
                key={g.key}
                cx="62"
                cy="62"
                r="54"
                fill="none"
                stroke={g.color}
                strokeWidth="16"
                pathLength={100}
                strokeDasharray={`${g.share} ${100 - g.share}`}
                strokeDashoffset={-g.start}
                className={s.seg}
                style={{ '--d': `${(g.start / 100) * SWEEP}ms`, '--t': `${(g.share / 100) * SWEEP}ms`, opacity: hot ? (hot !== g.key ? 0.35 : 1) : picked && picked !== g.key ? 0.5 : 1 } as CSSProperties}
                onPointerEnter={() => setHot(g.key)}
                onPointerLeave={() => setHot(null)}
                onClick={() => (onPick ? onPick(g.key) : router.push(g.href))}
              >
                <title>{`${g.label}: ${g.value} (${pct(g.value)}%)`}</title>
              </circle>
            ))}
          </g>
        </svg>
        <div className={s.donutCenter} aria-hidden="true">
          <b>{h ? h.value : sum}</b>
          <span>{h ? h.label : sum === 1 ? 'College' : 'Colleges'}</span>
        </div>
      </div>
      <ul className={s.legend}>
        {parts.map((p) => {
          const label = `${p.label}: ${p.value} ${p.value === 1 ? 'college' : 'colleges'}, ${pct(p.value)}%`;
          const row = (
            <>
              <i className={s.swatch} style={{ background: p.color }} aria-hidden="true" />
              <span className={s.legendName}>{p.label}</span>
              <span className={s.legendCount}>{p.value}</span>
              <span className={s.legendPct}>{sum ? `${pct(p.value)}%` : '—'}</span>
              <Icon name="chevRight" size={14} className={s.legendChev} />
            </>
          );
          const hover = { onPointerEnter: () => setHot(p.key), onPointerLeave: () => setHot(null), onFocus: () => setHot(p.key), onBlur: () => setHot(null) };
          return (
            <li key={p.key}>
              {onPick ? (
                <button type="button" className={s.legendRow} data-hot={hot === p.key} data-picked={picked === p.key} aria-pressed={picked === p.key} aria-label={label} onClick={() => onPick(p.key)} {...hover}>
                  {row}
                </button>
              ) : (
                <Link href={p.href} className={s.legendRow} data-hot={hot === p.key} aria-label={label} {...hover}>
                  {row}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A number cell, right-aligned; zero is muted. */
function Num({ v, strong }: { v: number; strong?: boolean }) {
  return (
    <span role="cell" className={cx('num text-right', v ? (strong ? 'font-semibold' : '') : s.ink3)}>
      {fmt.int(v)}
    </span>
  );
}
