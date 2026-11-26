'use client';

/**
 * The College Admin's Home — their college at a glance, laid out like the Super Admin's dashboard so the two read as
 * one: four headline numbers; what needs them (their tasks from every module, plus the licence, renewal, trials, modules
 * left empty or quiet, and people not invited or not joined), each with where to act; people signed in day by day (and
 * each module's activity — opened large with the corner button) beside the subscription and the setup checklist; every
 * module's numbers here, with what its own Home section adds; how each department is doing; the latest changes beside
 * what's coming up. Other roles keep the Home in page.tsx.
 * Data: GET /home/overview (server college/overview.ts — the same numbers as the console's Overview tab for this
 * college) and GET /home (tasks, Upcoming, each module's section).
 * Styles: the console's overview styles — the college Overview tab's (`co`) and _components/overview.module.css (`s`).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { ErrorState, Skeleton, SkeletonLines } from '@/components/ui';
import { Sparkline } from '@/components/ui/Sparkline';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { CollegeOverview } from '@/lib/platform';
import { useTerm, type Me } from '@/lib/session';
import { P, TrendWindow, day, type Series } from '@/app/platform/_components/insights';
import s from '@/app/platform/_components/overview.module.css';
import { MODULES } from '@/app/platform/colleges/[id]/Overview';
import co from '@/app/platform/colleges/[id]/Overview.module.css';
import { OverviewCharts } from '@/app/platform/colleges/[id]/OverviewCharts';

/** GET /home — every role's Home (server core/home.ts). */
export type Home = {
  now: string;
  dateLine: string;
  headline: string;
  scopeLabel: string | null;
  tasks: Array<{ title: string; meta: string; action: string; href: string; color: string; icon: string; module: string }>;
  band: Array<{ label: string; value: string; note: string }>;
  sections: Array<{
    key: string;
    name: string;
    color: string;
    icon: string;
    sub: string;
    href: string;
    bars?: Array<{ label: string; value: number; display: string; max: number; strong?: boolean }>;
    barsLabel?: string;
    list?: Array<{ left: string; title: string; meta: string }>;
    listLabel?: string;
    stats?: Array<{ label: string; value: string }>;
    empty?: string;
  }>;
  agenda: Array<{ id: string; day: string; mon: string; title: string; meta: string; color: string }>;
  recent: Array<{ id: string; t: string; text: string }>;
};

type Term = { startsOn: string; renewsOn: string; months: number };
type Mod = CollegeOverview['modules'][number] & { href: string };
/** GET /home/overview (server college/overview.ts). */
type AdminOverview = {
  tiles: { students: number; staff: number; licensed: number; active7: number; modulesOn: number; modules: number };
  alerts: Array<{ tone: 'danger' | 'warn'; text: string; action: string | null; href: string | null }>;
  daily: CollegeOverview['daily'];
  modules: Mod[];
  departments: Array<{ id: string | null; code: string; name: string; degree: string | null; students: number; staff: number; active7: number }>;
  subscription: { status: string; current: Term; next: Term | null; renewal: string; renewsIn: number | null } | null;
  setup: { done: number; total: number; steps: Array<{ key: string; title: string; done: boolean }>; next: { title: string; href: string } | null };
  contact: { name: string; email: string } | null;
  recent: CollegeOverview['recent'];
  lastUsed: string | null;
};
type Attention = { key: string; tone: 'danger' | 'warn'; text: string; title?: string; action: string | null; href: string | null };

/** A link drawn like the console overview's text buttons (its styles only reach <button>). */
const ATTENTION_LINK = 'shrink-0 text-[.875rem] text-[#775618] underline underline-offset-[3px] max-[720px]:ml-3.5';
const FOOTER_LINK = 'text-[.875rem] font-[550] text-[#56756c] underline-offset-[3px] hover:underline';

export function AdminHome({ me }: { me: Me }) {
  const home = useQuery({ queryKey: ['home'], queryFn: () => api.get<Home>('/home') });
  const q = useQuery({ queryKey: ['home', 'overview'], queryFn: () => api.get<AdminOverview>('/home/overview') });
  // The engagement card opened large — the window grows out of the card.
  const [bigTrend, setBigTrend] = useState<DOMRect | null>(null);
  const h = home.data;
  const d = q.data;
  const first = me.user.name.replace(/^(Dr|Mr|Ms|Mrs|Prof)\.?\s+/i, '').split(' ')[0];

  return (
    <>
      <PageBar crumbs={['Home']} />
      <div className={cx(s.scope, s.page)}>
        <header className="flex flex-col gap-1.5 pb-6">
          <span className="lbl">{h?.dateLine ?? <Skeleton w={260} />}</span>
          <h1 className="text-24 font-semibold leading-[30px] tracking-[-.015em]">
            {fmt.greeting(me.now)}, {first}
          </h1>
          {h ? <p className="max-w-[680px] text-14 text-ink-3">{h.headline}</p> : <Skeleton w={420} h={12} />}
        </header>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <AdminSkeleton />
        ) : (
          <div className={co.overview}>
            <Metrics t={d.tiles} />

            <NeedsAttention items={attentionOf(d, h)} />

            <div className={co.analyticsGrid}>
              <OverviewCharts title="Engagement" daily={d.daily} modules={d.modules} onExpand={setBigTrend} />
              <div className={co.contextStack}>
                <Subscription d={d} />
                <Setup setup={d.setup} />
              </div>
            </div>

            <Modules modules={d.modules} sections={h?.sections} contact={d.contact} />

            <Departments rows={d.departments} />

            <div className={co.bottomGrid}>
              <Recent items={d.recent} now={me.now} />
              <Upcoming items={h?.agenda} failed={home.isError} />
            </div>
          </div>
        )}
      </div>

      {bigTrend && d && <TrendWindow from={bigTrend} title="Engagement" icon={P.pulse} start={{ key: 'sign-ins', range: 30, kind: 'line' }} series={seriesOf(d)} onClose={() => setBigTrend(null)} />}
    </>
  );
}

/** Problems first, then the tasks every module hands the admin (Home's "Needs you"), then the warnings. */
function attentionOf(d: AdminOverview, h: Home | undefined): Attention[] {
  const alert = (a: AdminOverview['alerts'][number], i: number): Attention => ({ key: `alert-${i}`, tone: a.tone, text: a.text, action: a.action, href: a.href });
  const alerts = d.alerts.map(alert);
  const tasks = (h?.tasks ?? []).map((t, i): Attention => ({ key: `task-${i}`, tone: 'warn', text: t.title, title: t.meta, action: t.action, href: t.href }));
  return [...alerts.filter((a) => a.tone === 'danger'), ...tasks, ...alerts.filter((a) => a.tone !== 'danger')];
}

/** Sign-ins and each module's activity, for the engagement window (all 30 days; the window cuts the range). */
function seriesOf(d: AdminOverview): Series[] {
  return [
    { key: 'sign-ins', name: 'Sign-ins', label: 'People signed in', title: 'People signed in', unit: ['person', 'people'], points: d.daily.map((x) => ({ date: x.date, value: x.signIns })) },
    ...d.modules.flatMap((m) => {
      const a = m.insights?.activity;
      return a && m.status !== 'off' ? [{ key: m.key, name: m.shortName || m.name, label: a.label, title: `${m.name} ${a.label.toLowerCase()}`, unit: a.unit, points: d.daily.map((x, k) => ({ date: x.date, value: a.points[k] ?? 0 })) }] : [];
    }),
  ];
}

/* ───────────────────────────── numbers and attention ───────────────────────────── */

/** The four headline numbers — label and number only; each opens its list. */
function Metrics({ t }: { t: AdminOverview['tiles'] }) {
  const term = useTerm();
  return (
    <section className={co.metrics} aria-label="College key numbers">
      <Metric
        icon="cap"
        label={term('label.student', { plural: true })}
        href="/people"
        value={
          <>
            {fmt.int(t.students)}
            {t.licensed > 0 && <span className={co.metricDenominator}> / {fmt.int(t.licensed)}</span>}
          </>
        }
      />
      <Metric icon="person" label="Faculty & staff" href="/people?group=staff" value={fmt.int(t.staff)} />
      <Metric icon="chart" label="Active this week" value={fmt.int(t.active7)} accent />
      <Metric
        icon="layers"
        label="Modules on"
        href="#modules"
        value={
          <>
            {t.modulesOn}
            <span className={co.metricDenominator}> / {t.modules}</span>
          </>
        }
      />
    </section>
  );
}

function Metric({ icon, label, value, accent, href }: { icon: IconName; label: string; value: ReactNode; accent?: boolean; href?: string }) {
  const body = (
    <>
      <div className={co.metricTop}>
        <span>{label}</span>
        <Icon name={icon} size={18} />
      </div>
      <strong className={co.metricValue}>{value}</strong>
    </>
  );
  const cls = cx(co.card, co.metric, accent && co.metricAccent, href && co.metricClickable);
  if (!href) return <div className={cls}>{body}</div>;
  // "#modules" scrolls this page; the others open their list.
  return href.startsWith('#') ? (
    <a href={href} className={cls}>
      {body}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {body}
    </Link>
  );
}

/** What needs the admin — worst first; four shown, the rest on "View all". Each opens where to act. */
function NeedsAttention({ items }: { items: Attention[] }) {
  const router = useRouter();
  const [all, setAll] = useState(false);
  if (!items.length) return null;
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
          <div key={a.key} className={co.attentionItem}>
            <span className={cx(co.alertMark, a.tone === 'danger' && co.alertDanger)} aria-hidden="true" />
            <span title={a.title}>
              {a.tone === 'danger' && <span className="sr-only">Urgent: </span>}
              {a.text}
            </span>
            {a.action && a.href && (
              // Mail to the Kalvi contact opens the mail app; the rest are pages here.
              <a
                href={a.href}
                className={ATTENTION_LINK}
                onClick={(e) => {
                  if (a.href!.startsWith('mailto:')) return;
                  e.preventDefault();
                  router.push(a.href!);
                }}
              >
                {a.action}
              </a>
            )}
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

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={co.fact}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

/* ───────────────────────────── subscription and setup ───────────────────────────── */

/** The term and its renewal, student licences used, trials, and whom at Kalvi to ask. */
function Subscription({ d }: { d: AdminOverview }) {
  const { subscription: sub, tiles: t, contact } = d;
  const pct = t.licensed > 0 ? Math.round((t.students / t.licensed) * 100) : null;
  const trials = d.modules.filter((m) => (m.status === 'trial' || m.status === 'trialEnded') && m.trialEndsOn);
  const left = sub?.renewsIn ?? null;
  return (
    <section className={cx(co.card, co.subscription)} aria-labelledby="sub-heading">
      <CardHeading id="sub-heading" icon="calendar" title="Subscription" />
      {sub ? (
        <>
          <div className={co.renewalHero}>
            <span className={co.label}>{left != null && left < 0 ? 'Subscription ended' : 'Next renewal'}</span>
            <strong>{day(sub.renewal)}</strong>
            <span className={cx(co.pill, left == null ? co.neutral : left < 0 ? co.danger : left <= 30 ? co.warning : co.success)}>
              {left == null ? 'No current term' : left < 0 ? `${fmt.days(-left)} overdue` : left === 0 ? 'Renews today' : `${fmt.days(left)} left`}
            </span>
          </div>
          <div className={co.subscriptionFacts}>
            <Fact label="Term" value={`${sub.current.months} months`} />
            <Fact label="Status" value={sub.next ? 'Renewed' : sentence(sub.status)} />
          </div>
        </>
      ) : (
        <p className={co.contactEmpty}>No subscription yet</p>
      )}
      {pct != null && (
        <div className={co.capacity}>
          <div className={co.capacityLabel}>
            <span>Student licences used</span>
            <b className={t.students > t.licensed ? co.dangerText : ''}>{pct}%</b>
          </div>
          <div
            className={cx(co.progress, pct >= 90 && co.progressWarn)}
            role="meter"
            aria-label="Student licences used"
            aria-valuemin={0}
            aria-valuemax={Math.max(t.licensed, t.students, 1)}
            aria-valuenow={t.students}
            aria-valuetext={`${fmt.int(t.students)} of ${fmt.int(t.licensed)}`}
          >
            <span style={{ width: `${Math.min(pct, 100)}%` }} />
          </div>
          <p>
            <b>{fmt.int(t.students)}</b> <span>of {fmt.int(t.licensed)}</span>
          </p>
        </div>
      )}
      {trials.length > 0 && (
        <ul className={s.miniList} aria-label="Trials">
          {trials.map((m) => (
            <li key={m.key}>
              <Link href={m.href}>{m.name}</Link>
              <span>Trial</span>
              <b className={m.status === 'trialEnded' ? co.dangerText : undefined}>
                {m.status === 'trialEnded' ? 'Ended' : 'Ends'} {day(m.trialEndsOn!)}
              </b>
            </li>
          ))}
        </ul>
      )}
      {contact && (
        <div className={co.accountOwner}>
          <span>Kalvi contact</span>
          <a href={`mailto:${contact.email}`} title={contact.email} className="hover:underline">
            <b>{contact.name}</b>
          </a>
        </div>
      )}
    </section>
  );
}

/** The setup checklist: how far along, one segment a step, and the next step to do. */
function Setup({ setup }: { setup: AdminOverview['setup'] }) {
  const pct = setup.total ? Math.round((setup.done / setup.total) * 100) : 0;
  return (
    <section className={cx(co.card, co.setup)} aria-labelledby="setup-heading">
      <CardHeading
        id="setup-heading"
        icon="circleCheck"
        title="Setup"
        action={
          <Link href="/setup" className={co.textButton}>
            Checklist
          </Link>
        }
      />
      <div className={co.setupSummary}>
        <strong>
          {pct}
          <span>%</span>
        </strong>
        <div>
          <b>
            {setup.done} of {setup.total} steps done
          </b>
        </div>
      </div>
      <div className={co.setupSegments} role="meter" aria-label="Setup steps done" aria-valuemin={0} aria-valuemax={setup.total || 1} aria-valuenow={setup.done}>
        {setup.steps.map((st) => (
          <span key={st.key} className={st.done ? co.segmentDone : ''} title={st.title} />
        ))}
      </div>
      <div className={co.setupNext}>
        {setup.next ? (
          <>
            <span className={co.label}>NEXT STEP</span>
            <Link href={setup.next.href} className="hover:underline">
              <b>{setup.next.title}</b>
            </Link>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <Icon name="check" size={15} />
            All steps done
          </span>
        )}
      </div>
    </section>
  );
}

/* ───────────────────────────── modules ───────────────────────────── */

function Modules({ modules, sections, contact }: { modules: Mod[]; sections: Home['sections'] | undefined; contact: AdminOverview['contact'] }) {
  if (!modules.length) return null;
  return (
    <section id="modules" className={cx(co.moduleSection, 'scroll-mt-16')} aria-labelledby="modules-heading">
      <div className={co.sectionHeading}>
        <div>
          <h3 id="modules-heading">
            Modules <span className={co.count}>{modules.length}</span>
          </h3>
        </div>
      </div>
      <div className={co.moduleGrid}>
        {modules.map((m) => (
          <ModuleCard key={m.key} m={m} section={sections?.find((x) => x.key === m.key)} contact={contact} />
        ))}
      </div>
    </section>
  );
}

/**
 * One module here: its numbers, 30 days of activity and what it's used for most (the module's own insights, as the
 * console shows them), then what its Home section adds — its bars (a funnel, courses by department …) and its list
 * (next drives …) — each folded away under its title.
 */
function ModuleCard({ m, section, contact }: { m: Mod; section?: Home['sections'][number]; contact: AdminOverview['contact'] }) {
  const look = MODULES[m.key] ?? { color: '#63758c', description: 'Campus operations & activity' };
  const off = m.status === 'off';
  const ins = m.insights;
  const points = ins?.activity.points ?? [];
  const sum = points.reduce((a, b) => a + b, 0);
  const top = ins?.top;
  const topMax = Math.max(1, ...(top?.rows.map((r) => r.value) ?? []));
  return (
    <article className={cx(co.card, co.moduleCard, off && co.moduleOff)} style={{ '--module-color': look.color } as CSSProperties}>
      <div className={co.moduleCardHeader}>
        <span className={co.moduleIcon}>
          <Icon d={m.icon} size={21} />
        </span>
        <div>
          <h4>{m.name}</h4>
          <p>{look.description}</p>
        </div>
        <span className={cx(co.pill, m.status === 'active' ? co.success : m.status === 'trial' ? co.warning : m.status === 'trialEnded' ? co.danger : co.neutral)}>
          {m.status === 'active' ? 'Active' : m.status === 'trial' ? 'On trial' : m.status === 'trialEnded' ? 'Trial ended' : 'Not in plan'}
        </span>
      </div>
      {m.trialEndsOn && (m.status === 'trial' || m.status === 'trialEnded') && (
        <div className={cx(co.trialNote, m.status === 'trialEnded' && co.dangerText)}>
          <Icon name="clock" size={13} />
          {m.status === 'trialEnded' ? 'Trial ended' : 'Trial ends'} {day(m.trialEndsOn)}
        </div>
      )}
      {off ? (
        <Unavailable icon="layers" title="Not in your plan" />
      ) : m.failed ? (
        <Unavailable icon="warn" title="Numbers couldn’t be loaded" />
      ) : ins ? (
        <>
          <dl className={co.moduleMetrics}>
            {ins.stats.map((st) => (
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
                {fmt.int(sum)} <span>{ins.activity.unit[sum === 1 ? 0 : 1]}</span>
              </b>
            </div>
            <Sparkline values={points} width={120} height={35} color={look.color} label={`${m.name}: ${ins.activity.label} over the last 30 days`} />
          </div>
          {top && top.rows.length > 0 && <Rows title={top.title} rows={top.rows.map((r) => ({ id: r.id, name: r.name, sub: r.sub, value: fmt.int(r.value), unit: top.unit[r.value === 1 ? 0 : 1], share: r.value / topMax }))} />}
          {section?.bars && section.bars.length > 0 && <Rows title={section.barsLabel ?? sentence(section.sub)} rows={section.bars.map((b, i) => ({ id: `${i}-${b.label}`, name: b.label, value: b.display, share: b.max ? b.value / b.max : 0 }))} />}
          {section?.list && section.list.length > 0 && <Rows title={section.listLabel ?? 'Coming up'} rows={section.list.map((x, i) => ({ id: `${i}-${x.title}`, name: x.title, sub: x.left, value: x.meta }))} />}
        </>
      ) : (
        <Unavailable icon="chart" title="No numbers yet" />
      )}
      <div className={co.moduleFooter}>
        <span />
        {off ? (
          contact && (
            <a href={`mailto:${contact.email}`} className={FOOTER_LINK}>
              Contact Kalvi
            </a>
          )
        ) : (
          <Link href={m.href} className={FOOTER_LINK}>
            Open
          </Link>
        )}
      </div>
    </article>
  );
}

/** A folded list in a module card: its title and count; opened, each row with its number and a bar for its share. */
function Rows({ title, rows }: { title: string; rows: Array<{ id: string; name: string; sub?: string; value: string; unit?: string; share?: number }> }) {
  return (
    <details className={co.topDetails}>
      <summary>
        {title}
        <span>
          {rows.length}
          <Icon name="chevDown" size={13} />
        </span>
      </summary>
      <ol>
        {rows.map((r) => (
          <li key={r.id}>
            <div>
              <b title={r.name}>{r.name}</b>
              {r.sub && <span>{r.sub}</span>}
            </div>
            <strong>
              {r.value}
              {r.unit && <span> {r.unit}</span>}
            </strong>
            {r.share != null && <span className={co.topBar} style={{ width: `${Math.min(Math.max(r.share, 0), 1) * 100}%` }} />}
          </li>
        ))}
      </ol>
    </details>
  );
}

function Unavailable({ icon, title }: { icon: IconName; title: string }) {
  return (
    <div className={co.moduleUnavailable}>
      <Icon name={icon} size={24} />
      <b>{title}</b>
    </div>
  );
}

/* ───────────────────────────── departments ───────────────────────────── */

/** Each department: its people, how many used Kalvi in the last 7 days, and that as a share of its people. */
function Departments({ rows }: { rows: AdminOverview['departments'] }) {
  const term = useTerm();
  if (!rows.length) return null;
  const template = '28px minmax(180px,1.6fr) 84px 104px 104px minmax(130px,1fr)';
  return (
    <section className={cx(co.card, s.tableCard)} aria-labelledby="dept-heading">
      <CardHeading
        id="dept-heading"
        icon="building"
        title={`How each ${term('label.department', { lower: true })} is doing`}
        action={
          <Link href="/people" className={co.textButton}>
            People
          </Link>
        }
      />
      <div className="overflow-x-auto">
        <div role="table" aria-label={`How each ${term('label.department', { lower: true })} is doing`} className={s.table} style={{ minWidth: 700 }}>
          <div role="row" className={cx('grid items-end gap-2.5', s.tableHead)} style={{ gridTemplateColumns: template }}>
            <span role="columnheader">S.No</span>
            <span role="columnheader">{term('label.department')}</span>
            <span role="columnheader" className="text-right">
              {term('label.student', { plural: true })}
            </span>
            <span role="columnheader" className="text-right">
              Faculty &amp; staff
            </span>
            <span role="columnheader" className="text-right">
              Active · 7 days
            </span>
            <span role="columnheader">% active</span>
          </div>
          {rows.map((r, i) => {
            const people = r.students + r.staff;
            const pct = people ? Math.round((r.active7 / people) * 100) : 0;
            return (
              <div role="row" key={r.id ?? 'none'} className={cx('grid items-center gap-2.5', s.tableRow)} style={{ gridTemplateColumns: template }}>
                <span role="cell" className={cx('num', s.ink3)}>
                  {i + 1}
                </span>
                <span role="cell" className="flex min-w-0 flex-col leading-[1.35]">
                  {r.id ? (
                    <Link href={`/people?department=${r.id}`} className="truncate font-semibold hover:underline" title={r.name}>
                      {r.name}
                    </Link>
                  ) : (
                    <span className="truncate font-semibold">{r.name}</span>
                  )}
                  {(r.code || r.degree) && <span className={cx('truncate text-12', s.ink2)}>{[r.code, r.degree].filter(Boolean).join(' · ')}</span>}
                </span>
                <Num v={r.students} strong />
                <Num v={r.staff} />
                <Num v={r.active7} />
                <span role="cell" className="flex items-center gap-2.5">
                  <span className={cx(co.progress, 'mt-0! flex-1')} aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                  <span className={cx('num w-9 text-right text-12', s.ink2)}>{pct}%</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Num({ v, strong }: { v: number; strong?: boolean }) {
  return (
    <span role="cell" className={cx('num text-right', v ? (strong ? 'font-semibold' : '') : s.ink3)}>
      {fmt.int(v)}
    </span>
  );
}

/* ───────────────────────────── recent and upcoming ───────────────────────────── */

function Recent({ items, now }: { items: AdminOverview['recent']; now: string }) {
  return (
    <section className={cx(co.card, co.activity)} aria-labelledby="activity-heading">
      <CardHeading
        id="activity-heading"
        icon="history"
        title="Recent activity"
        action={
          <Link href="/audit" className={co.textButton}>
            Logs
          </Link>
        }
      />
      {items.length === 0 ? (
        <div className={co.emptyState}>
          <Icon name="history" size={26} />
          <h4>No activity yet</h4>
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

/** What's coming up across the modules (Home's agenda). */
function Upcoming({ items, failed }: { items: Home['agenda'] | undefined; failed: boolean }) {
  return (
    <section className={cx(co.card, co.setup)} aria-labelledby="up-heading">
      <CardHeading id="up-heading" icon="calendar" title="Upcoming" />
      {failed ? (
        <p className={co.contactEmpty}>Couldn’t load</p>
      ) : !items ? (
        <SkeletonLines rows={4} className="pt-3" />
      ) : items.length === 0 ? (
        <p className={co.contactEmpty}>Nothing scheduled</p>
      ) : (
        <ul className="m-0 list-none p-0 pt-2">
          {items.map((a) => (
            <li key={a.id} className="flex gap-3 border-b border-[#f0f3f6] py-2.5 text-13 last:border-b-0">
              <span className="w-[3px] shrink-0 rounded-[2px]" style={{ background: a.color }} />
              <div className="flex w-10 shrink-0 flex-col leading-[1.15]">
                <b className="num text-15 font-semibold">{a.day}</b>
                <span className="text-11 uppercase tracking-[.04em] text-ink-3">{a.mon}</span>
              </div>
              <div className="flex min-w-0 flex-col leading-[1.35]">
                <span className="font-medium">{a.title}</span>
                <span className="text-12 text-ink-3">{a.meta}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function sentence(v: string) {
  return v.charAt(0).toUpperCase() + v.slice(1).toLowerCase().replaceAll('_', ' ');
}

function AdminSkeleton() {
  return (
    <div className={co.overview} role="status" aria-label="Loading your college at a glance">
      <div className={co.metrics}>
        {[0, 1, 2, 3].map((n) => (
          <div className={cx(co.card, co.metric)} key={n}>
            <SkeletonLines rows={2} />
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
