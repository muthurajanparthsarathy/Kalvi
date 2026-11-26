'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { ErrorState, SkeletonLines } from '@/components/ui';
import { Sparkline } from '@/components/ui/Sparkline';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { CollegeDetail, CollegeOverview } from '@/lib/platform';
import { OverviewCharts } from './OverviewCharts';
import s from './Overview.module.css';

export type OverviewDestination = 'college' | 'modules' | 'pricing' | 'subscription' | 'admin' | 'setup' | 'activity';
type Mod = CollegeOverview['modules'][number];
type Attention = { text: string; tone: 'danger' | 'warn'; destination: OverviewDestination; action: string };
type ModuleFilter = 'all' | 'subscribed' | 'attention';

const ACCOUNT: Record<string, string> = { ACTIVE: 'Active', INVITED: 'Invited', DISABLED: 'Disabled', SUSPENDED: 'Suspended' };
/** Each module's colour and one-line description — the platform Overview's module cards use them too. */
export const MODULES: Record<string, { color: string; description: string }> = {
  lms: { color: '#5965c5', description: 'Learning, coursework & attendance' },
  placement: { color: '#b66a38', description: 'Recruitment, drives & student outcomes' },
  hall: { color: '#8562bd', description: 'Spaces, reservations & approvals' },
  events: { color: '#b45482', description: 'Campus events & participation' },
  hostel: { color: '#758b41', description: 'Residences & hostel operations' },
  leave: { color: '#368697', description: 'Leave requests & approvals' },
};

function destinationFor(text: string): Pick<Attention, 'destination' | 'action'> {
  if (/licen[cs]e/i.test(text)) return { destination: 'college', action: 'Review capacity' };
  if (/renewal|subscription/i.test(text)) return { destination: 'subscription', action: 'Review subscription' };
  if (/college admin/i.test(text)) return { destination: 'admin', action: 'Review admin' };
  if (/nobody signed in/i.test(text)) return { destination: 'activity', action: 'View activity' };
  return { destination: 'modules', action: 'Review modules' };
}

function needsReview(m: Mod) {
  return m.status === 'trialEnded' || m.failed || (m.status !== 'off' && !!m.insights && m.insights.activity.points.every((n) => n === 0));
}

export function OverviewTab({ college: c, onNavigate }: { college: CollegeDetail; onNavigate: (tab: OverviewDestination) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['platform', 'college', c.id, 'overview'], queryFn: () => api.get<CollegeOverview>(`/platform/colleges/${c.id}/overview`) });
  const [filter, setFilter] = useState<ModuleFilter>('all');
  const [search, setSearch] = useState('');
  const [allAlerts, setAllAlerts] = useState(false);
  const searchId = useId();
  const d = q.data;
  const now = new Date().toISOString();

  if (!d) return q.isError ? <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} /> : <OverviewSkeleton />;

  const t = d.tiles;
  const subscribed = d.modules.filter((m) => m.status !== 'off');
  const review = d.modules.filter(needsReview);
  const visible = d.modules.filter((m) => (filter === 'all' || (filter === 'subscribed' ? m.status !== 'off' : needsReview(m))) && `${m.name} ${m.shortName}`.toLowerCase().includes(search.trim().toLowerCase()));
  const alerts: Attention[] = d.alerts.map((a) => ({ ...a, ...destinationFor(a.text) }));
  if (c.stage === 'SUSPENDED') alerts.unshift({ text: 'This college is suspended', tone: 'danger', destination: 'college', action: 'Review college' });
  if (c.subscription && ['EXPIRED', 'CANCELLED', 'SUSPENDED'].includes(c.subscription.status) && !alerts.some((a) => /subscription/i.test(a.text))) alerts.unshift({ text: `Subscription is ${c.subscription.status.toLowerCase()}`, tone: 'danger', destination: 'subscription', action: 'Review subscription' });
  if (!d.admin) alerts.push({ text: 'No College Admin assigned', tone: 'warn', destination: 'admin', action: 'Review admin' });
  else if (['DISABLED', 'SUSPENDED'].includes(d.admin.status)) alerts.push({ text: `College Admin account is ${d.admin.status.toLowerCase()}`, tone: 'danger', destination: 'admin', action: 'Review admin' });
  if (c.requests.length) alerts.push({ text: `${fmt.plural(c.requests.length, 'module request')} awaiting review`, tone: 'warn', destination: 'modules', action: 'Review requests' });
  alerts.sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger'));
  const setupDone = c.setupSteps.filter((st) => st.done).length;
  const setupTotal = c.setupSteps.length;
  const setupPct = setupTotal ? Math.round(setupDone / setupTotal * 100) : 0;
  const nextSetup = c.setupSteps.find((st) => !st.done);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['platform', 'college', c.id] }); };

  return <div className={s.overview}>
    {q.isError && <div className={s.refreshError} role="alert">The latest refresh failed. Showing the last available data. <button type="button" onClick={refresh}>Try again</button></div>}

    <section className={s.metrics} aria-label="College key metrics">
      <Metric icon="cap" label="Enrolled students" value={fmt.int(t.students)} note={<><b>{fmt.int(t.staff)}</b> faculty &amp; staff</>} />
      <Metric icon="chart" label="Weekly active users" value={fmt.int(t.active7)} note="Distinct users active in the last 7 days" accent />
      <Metric icon="layers" label="Subscribed modules" value={<>{subscribed.length}<span className={s.metricDenominator}> / {d.modules.length}</span></>} note={<><b>{subscribed.filter((m) => m.status === 'active').length}</b> active · <b>{subscribed.filter((m) => m.status === 'trial').length}</b> on trial</>} onClick={() => onNavigate('modules')} />
      <Metric icon="bag" label="Annual contract value" value={t.acv === null ? '—' : fmt.inrShort(t.acv)} note={t.acv === null ? 'No current quoted annual value' : 'Quoted annual value, including GST'} onClick={() => onNavigate('pricing')} title={t.acv == null ? undefined : fmt.inr(t.acv)} />
    </section>

    {alerts.length > 0 && (
      <section className={s.attention} aria-label="College attention summary">
        <div className={s.attentionHeading}>
          <span className={s.attentionIcon}><Icon name="warn" size={20} /></span>
          <h3>Needs your attention</h3>
          {alerts.length > 2 && (
            <button type="button" className={s.textButton} onClick={() => setAllAlerts(!allAlerts)} aria-expanded={allAlerts}>
              {allAlerts ? 'Show less' : `View all ${alerts.length}`}
              <Icon name={allAlerts ? 'chevUp' : 'chevDown'} size={14} />
            </button>
          )}
        </div>
        <div className={s.attentionItems}>
          {(allAlerts ? alerts : alerts.slice(0, 2)).map((alert) => (
            <div key={alert.text} className={s.attentionItem}>
              <span className={cx(s.alertMark, alert.tone === 'danger' && s.alertDanger)} aria-hidden="true" />
              <span>{alert.tone === 'danger' && <span className="sr-only">Urgent: </span>}{alert.text}</span>
              <button type="button" onClick={() => onNavigate(alert.destination)}>{alert.action}</button>
            </div>
          ))}
        </div>
      </section>
    )}

    <div className={s.analyticsGrid}>
      <OverviewCharts daily={d.daily} modules={d.modules} />
      <section className={cx(s.card, s.subscription)} aria-labelledby="subscription-heading">
        <CardHeading id="subscription-heading" icon="calendar" title="Subscription" action={<button type="button" className={s.textButton} onClick={() => onNavigate('subscription')}>Manage</button>} />
        <div className={s.renewalHero}><span className={s.label}>{t.renewsIn == null ? 'Term end date' : t.renewsIn < 0 ? 'Subscription ended' : 'Next renewal'}</span><strong>{c.renewsOn ? fmt.date(c.renewsOn) : 'Not scheduled'}</strong><span className={cx(s.pill, t.renewsIn == null ? s.neutral : t.renewsIn < 0 ? s.danger : t.renewsIn <= 30 ? s.warning : s.success)}>{t.renewsIn == null ? 'No current term' : t.renewsIn < 0 ? `${fmt.days(-t.renewsIn)} overdue` : t.renewsIn === 0 ? 'Renews today' : `${fmt.days(t.renewsIn)} remaining`}</span></div>
        <div className={s.subscriptionFacts}><Fact label="Term" value={c.subscription ? `${c.subscription.termMonths} months` : 'Not set'} /><Fact label="Status" value={c.subscription ? sentence(c.subscription.status) : 'No subscription'} /></div>
        <div className={s.capacity}><div className={s.capacityLabel}><span>Student licence usage</span><b className={t.licensed > 0 && t.students > t.licensed ? s.dangerText : ''}>{t.licensed > 0 ? `${Math.round(t.students / t.licensed * 100)}%` : 'Not set'}</b></div><div className={cx(s.progress, t.licensed > 0 && t.students >= t.licensed * .9 && s.progressWarn)} role="meter" aria-label="Student licences used" aria-valuemin={0} aria-valuemax={Math.max(t.licensed, t.students, 1)} aria-valuenow={t.students} aria-valuetext={`${fmt.int(t.students)} enrolled students; ${fmt.int(t.licensed)} licensed seats`}><span style={{ width: `${t.licensed ? Math.min(t.students / t.licensed * 100, 100) : 0}%` }} /></div><p><b>{fmt.int(t.students)}</b> students <span>of {t.licensed ? fmt.int(t.licensed) : 'no configured'} licensed seats</span></p>{t.licensed > 0 && t.students > t.licensed && <span className={s.dangerText}>{fmt.plural(t.students - t.licensed, 'student')} over capacity</span>}</div>
        <button type="button" className={s.fullButton} onClick={() => onNavigate('subscription')}><Icon name="file" size={15} />View subscription details</button>
      </section>
    </div>

    <section className={s.moduleSection} aria-labelledby="modules-heading">
      <div className={s.sectionHeading}><div><h3 id="modules-heading">Modules &amp; adoption <span className={s.count}>{d.modules.length}</span></h3><p>Subscription status and the work happening across this campus.</p></div><button type="button" className={s.outlineButton} onClick={() => onNavigate('modules')}><Icon name="arrange" size={15} />Manage modules{c.requests.length > 0 && <span className={s.requestCount}>{c.requests.length}</span>}</button></div>
      <div className={s.moduleToolbar}><div className={s.filters} role="group" aria-label="Filter modules">{([{ key: 'all', label: 'All modules', count: d.modules.length }, { key: 'subscribed', label: 'Subscribed', count: subscribed.length }, { key: 'attention', label: 'Needs review', count: review.length }] as const).map((f) => <button type="button" key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}<span>{f.count}</span></button>)}</div><div className={s.moduleSearch}><Icon name="search" size={16} /><label htmlFor={searchId} className="sr-only">Search modules</label><input id={searchId} placeholder="Find a module…" value={search} onChange={(e) => setSearch(e.target.value)} />{search && <button type="button" aria-label="Clear module search" onClick={() => setSearch('')}><Icon name="x" size={14} /></button>}</div></div>
      <div className={s.moduleGrid}>{visible.map((m) => <ModuleCard key={m.key} m={m} college={c} onManage={() => onNavigate('modules')} onRetry={refresh} />)}</div>
      {visible.length === 0 && <div className={cx(s.card, s.noModules)}><Icon name={filter === 'attention' && !search ? 'circleCheck' : 'search'} size={26} /><h4>{filter === 'attention' && !search ? 'No modules need review' : 'No matching modules'}</h4><p>{filter === 'attention' && !search ? 'No reporting failures, ended trials or inactive reporting modules.' : 'Try a different name or reset your filters.'}</p><button type="button" className={s.textButton} onClick={() => { setSearch(''); setFilter('all'); }}>Show all modules</button></div>}
    </section>

    <div className={s.bottomGrid}>
      <section className={cx(s.card, s.activity)} aria-labelledby="activity-heading">
        <CardHeading id="activity-heading" icon="history" title="Recent activity" subtitle="The latest changes across this college" action={<button type="button" className={s.textButton} onClick={() => onNavigate('activity')}>View full log</button>} />
        {d.recent.length === 0 ? <div className={s.emptyState}><Icon name="history" size={26} /><h4>No activity recorded yet</h4><p>College and platform changes will appear here.</p></div> : <ol className={s.timeline}>{d.recent.map((r) => <li key={r.id}><span className={cx(s.timelineIcon, r.kalvi && s.teamIcon)}><Icon name={r.kalvi ? 'building' : 'person'} size={16} /></span><div className={s.timelineContent}><p>{r.summary}</p><span><b>{r.who}</b>{r.kalvi && <span className={s.teamLabel}>Kalvi team</span>}</span></div><time dateTime={r.at} title={fmt.dayTime(r.at)}>{fmt.ago(r.at, now)}<span>{fmt.day(r.at)}</span></time></li>)}</ol>}
        <div className={s.activityFooter}><Icon name="clock" size={14} /><span>Last workspace activity: {d.lastUsed ? fmt.dayTime(d.lastUsed) : 'No activity yet'}</span></div>
      </section>
      <div className={s.contextStack}>
        <section className={cx(s.card, s.setup)} aria-labelledby="setup-heading">
          <CardHeading id="setup-heading" icon="circleCheck" title="Campus readiness" action={<button type="button" className={s.textButton} onClick={() => onNavigate('setup')}>View checklist</button>} />
          <div className={s.setupSummary}><strong>{setupPct}<span>%</span></strong><div><b>{setupDone} of {setupTotal} setup steps complete</b><span>{setupTotal && setupDone === setupTotal ? 'Core setup is complete' : 'Completed by the College Admin'}</span></div></div><div className={s.setupSegments} role="meter" aria-label="Core setup completion" aria-valuemin={0} aria-valuemax={setupTotal || 1} aria-valuenow={setupDone}>{c.setupSteps.map((st) => <span key={st.key} className={st.done ? s.segmentDone : ''} title={`${st.title}: ${st.done ? 'complete' : 'incomplete'}`} />)}</div><div className={s.setupNext}>{nextSetup ? <><span className={s.label}>NEXT SETUP STEP</span><b>{nextSetup.title}</b></> : setupTotal ? <><Icon name="check" size={16} /><span>All core setup steps are complete.</span></> : <span>No setup checklist is available.</span>}</div>
        </section>
        <section className={cx(s.card, s.contacts)} aria-labelledby="contacts-heading">
          <CardHeading id="contacts-heading" icon="person" title="College contacts" action={<button type="button" className={s.textButton} onClick={() => onNavigate('admin')}>Manage</button>} />
          {d.admin ? <><div className={s.adminIdentity}><span className={s.avatar}>{fmt.initials(d.admin.name)}</span><div><strong>{d.admin.name}</strong><span>College Admin</span></div><span className={cx(s.pill, d.admin.status === 'ACTIVE' ? s.success : ['DISABLED', 'SUSPENDED'].includes(d.admin.status) ? s.danger : s.warning)}>{ACCOUNT[d.admin.status] ?? sentence(d.admin.status)}</span></div><div className={s.contactEmail}><Icon name="mail" size={15} /><span>{d.admin.email}</span></div><Fact label="Last sign-in" value={d.admin.lastSignIn ? fmt.dayTime(d.admin.lastSignIn) : 'Never signed in'} /></> : <p className={s.contactEmpty}>No College Admin assigned. Review admin access to complete the handover.</p>}
          <div className={s.accountOwner}><span>Kalvi account owner</span><b>{c.accountOwner || 'Not assigned'}</b></div>
        </section>
      </div>
    </div>
    <footer className={s.overviewFooter}><Icon name="info" size={14} /><span>Module trends cover the last 30 days. Sign-in trends count unique people per day.</span><span>Times in IST</span></footer>
  </div>;
}

function ModuleCard({ m, college, onManage, onRetry }: { m: Mod; college: CollegeDetail; onManage: () => void; onRetry: () => void }) {
  const config = MODULES[m.key] ?? { color: '#63758c', description: 'Campus operations & activity' };
  const insights = m.insights;
  const historical = m.status === 'off' && !!insights && (insights.stats.some((st) => (st.value ?? 0) > 0) || insights.activity.points.some((n) => n > 0));
  const showMetrics = !!insights && (m.status !== 'off' || historical);
  const points = insights?.activity.points ?? [];
  const total = points.reduce((sum, n) => sum + n, 0);
  const setup = college.setupModules.find((sm) => sm.key === m.key);
  const top = insights?.top;
  const topMax = Math.max(...(top?.rows.map((r) => r.value) ?? []), 1);
  return <article className={cx(s.card, s.moduleCard, m.status === 'off' && !historical && s.moduleOff)} style={{ '--module-color': config.color } as CSSProperties}>
    <div className={s.moduleCardHeader}><span className={s.moduleIcon}><Icon d={m.icon} size={21} /></span><div><h4>{m.name}</h4><p>{config.description}</p></div><StatusPill m={m} /></div>
    {m.trialEndsOn && ['trial', 'trialEnded'].includes(m.status) && <div className={cx(s.trialNote, m.status === 'trialEnded' && s.dangerText)}><Icon name="clock" size={13} />{m.status === 'trialEnded' ? 'Trial ended' : 'Trial ends'} {fmt.date(m.trialEndsOn)}</div>}
    {m.failed ? <div className={s.moduleUnavailable}><Icon name="warn" size={22} /><b>Metrics couldn’t be loaded</b><span>Subscription status is still available.</span><button type="button" className={s.textButton} onClick={onRetry}>Retry metrics</button></div> : showMetrics && insights ? <>
      {historical && <div className={s.historical}>Historical data · currently not subscribed</div>}
      <dl className={s.moduleMetrics}>{insights.stats.map((st) => <div key={st.label}><dt>{st.label}</dt><dd>{st.value == null ? '—' : `${fmt.int(st.value)}${st.format === 'pct' ? '%' : ''}`}</dd></div>)}</dl>
      <div className={s.moduleTrend}><div><span className={s.label}>LAST 30 DAYS</span><b>{fmt.int(total)} <span>{insights.activity.unit[total === 1 ? 0 : 1]}</span></b></div><Sparkline values={points} width={120} height={35} color={config.color} label={`${m.name}: ${insights.activity.label} over the last 30 days`} /></div>
      {top && top.rows.length > 0 && <details className={s.topDetails}><summary>{top.title}<span>{top.rows.length}<Icon name="chevDown" size={13} /></span></summary><ol>{top.rows.map((row) => <li key={row.id}><div><b title={row.name}>{row.name}</b><span>{row.sub}</span></div><strong>{fmt.int(row.value)} <span>{top.unit[row.value === 1 ? 0 : 1]}</span></strong><span className={s.topBar} style={{ width: `${row.value / topMax * 100}%` }} /></li>)}</ol></details>}
    </> : <div className={s.moduleUnavailable}><Icon name={m.status === 'off' ? 'layers' : 'chart'} size={24} /><b>{m.status === 'off' ? 'Not part of this subscription' : 'Usage reporting not available yet'}</b><span>{m.status === 'off' ? 'Review this module in the college’s subscription.' : 'This module does not currently provide usage metrics.'}</span></div>}
    <div className={s.moduleFooter}><span>{setup ? `${setup.checks.filter((ch) => ch.ok).length}/${setup.checks.length} setup checks complete` : m.status === 'off' ? 'Available in the module catalogue' : 'College module'}</span><button type="button" onClick={onManage}>{m.status === 'off' ? 'Review module' : 'Manage'}</button></div>
  </article>;
}

function StatusPill({ m }: { m: Mod }) { return <span className={cx(s.pill, m.status === 'active' ? s.success : m.status === 'trial' ? s.warning : m.status === 'trialEnded' ? s.danger : s.neutral)}>{m.status === 'active' ? 'Active' : m.status === 'trial' ? 'On trial' : m.status === 'trialEnded' ? 'Trial ended' : 'Not subscribed'}</span>; }

function Metric({ icon, label, value, note, accent, onClick, title }: { icon: IconName; label: string; value: ReactNode; note: ReactNode; accent?: boolean; onClick?: () => void; title?: string }) {
  const content = <><div className={s.metricTop}><span>{label}</span><Icon name={icon} size={18} /></div><strong className={s.metricValue} title={title}>{value}</strong><span className={s.metricNote}>{note}</span></>;
  return onClick ? <button type="button" className={cx(s.card, s.metric, accent && s.metricAccent, s.metricClickable)} onClick={onClick}>{content}</button> : <div className={cx(s.card, s.metric, accent && s.metricAccent)}>{content}</div>;
}
function CardHeading({ id, icon, title, subtitle, action }: { id: string; icon: IconName; title: string; subtitle?: string; action?: ReactNode }) { return <div className={s.cardHeading}><div><h3 id={id}><Icon name={icon} size={17} />{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{action}</div>; }
function Fact({ label, value }: { label: string; value: ReactNode }) { return <div className={s.fact}><span>{label}</span><b>{value}</b></div>; }
function sentence(value: string) { return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replaceAll('_', ' '); }
function OverviewSkeleton() {
  return (
    <div className={s.overview} role="status" aria-label="Loading college overview">
      <div className={s.metrics}>
        {[0, 1, 2, 3].map((n) => <div className={cx(s.card, s.metric)} key={n}><SkeletonLines rows={3} /></div>)}
      </div>
      <div className={s.analyticsGrid}>
        <div className={s.card} style={{ padding: 24, minHeight: 350 }}><SkeletonLines rows={7} /></div>
        <div className={s.card} style={{ padding: 24 }}><SkeletonLines rows={7} /></div>
      </div>
      <div className={s.moduleGrid}>
        {[0, 1, 2].map((n) => <div className={s.card} style={{ padding: 24 }} key={n}><SkeletonLines rows={5} /></div>)}
      </div>
    </div>
  );
}
