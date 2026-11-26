'use client';

/**
 * Placement → Overview (staff), full width: four tiles; on the left what needs the viewer now and the season pipeline
 * (eligible → interested → registered → DPC verified → PC confirmed → in drives → placed); on the right a panel that
 * stays in view — the season's opt-in window, what's coming up and the latest placements; then, across the full width,
 * the active drives with their round progress and the department-wise numbers. One call: /placement/overview.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ButtonLink, EmptyState, ErrorState, PersonPhoto, Skeleton } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { useCan } from '@/lib/session';
import styles from './overview.module.css';

type Tone = 'danger' | 'warn' | 'progress' | 'neutral';
type Todo = { key: string; tone: Tone; kind: 'verify' | 'confirm' | 'mail' | 'approve' | 'publish' | 'results' | 'schedule' | 'requests' | 'undecided'; title: string; detail: string; cta: string; href: string };
type DriveStatus = 'UPCOMING' | 'ONGOING' | 'COMPLETED';
type DriveRow = {
  id: string;
  code: string;
  company: string;
  roles: string[];
  mode: string | null;
  type: string | null;
  location: string | null;
  heldFrom: string;
  heldUntil: string;
  duration: string;
  status: DriveStatus;
  rounds: Array<{ no: number; name: string; date: string | null; state: 'done' | 'current' | 'later' }>;
  current: { no: number; name: string; date: string | null; startTime: string | null } | null;
  counts: { eligible: number; accepted: number; waiting: number; approved: number; selected: number };
};
type Counts = { eligible: number; interested: number; notInterested: number; notDecided: number; registered: number; verified: number; confirmed: number; inDrives: number; placed: number };
type Dept = Counts & { id: string | null; code: string; name: string; degree?: string };
type Overview = {
  season: { name: string; batches: string[]; opensAt: string; closesAt: string; open: boolean; daysLeft: number; progress: number; lastReminderAt: string | null };
  funnel: Counts & { offers: number; changesRequired: number };
  drives: { total: number; ongoing: number; upcoming: number; completed: number; companies: number; list: DriveRow[] };
  todo: Todo[];
  departments: Dept[];
  upcoming: Array<{ key: string; date: string; time: string | null; endTime: string | null; driveId: string; company: string; label: string; mode: string | null; venue: string | null }>;
  placed: Array<{ key: string; userId: string; name: string; image: string | null; roll: string | null; department: string; company: string; driveId: string; at: string }>;
  today: string;
};

const TODO_ICON: Record<Todo['kind'], IconName> = { verify: 'check', confirm: 'check', mail: 'mail', approve: 'person', publish: 'upload', results: 'edit', schedule: 'calendar', requests: 'swap', undecided: 'mail' };
const TODO_SHOWN = 5;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const daysFrom = (today: string, iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
const shortDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const relDay = (iso: string, today: string) => {
  const n = daysFrom(today, iso);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 1 && n < 7 ? `In ${n} days` : shortDay(iso);
};
/** "14:30" → "2:30 PM". */
const time12 = (t: string | null) => {
  const m = t ? /^(\d{1,2}):(\d{2})$/.exec(t) : null;
  if (!m) return t ?? '';
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};
const pctOf = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const students = (stage: string, dept?: string | null) => `/placement/registrations?view=students&stage=${stage}${dept ? `&department=${dept}` : ''}`;

export function PlacementOverview() {
  const router = useRouter();
  const can = useCan();
  const q = useQuery({ queryKey: ['placement', 'overview'], queryFn: () => api.get<Overview>('/placement/overview'), retry: false });
  const d = q.data;
  const noSeason = q.isError && (q.error as ApiError).status === 404;

  return (
    <div className={styles.page}>
      <PageBar
        crumbs={['Placement', 'Overview']}
        meta={d ? `Season ${d.season.name}` : undefined}
        actions={
          can('placement.drives.create') && !noSeason ? (
            <ButtonLink href="/placement/drives/new" variant="primary" icon="plus">
              New drive
            </ButtonLink>
          ) : undefined
        }
      />
      <div className={styles.content}>
        {noSeason ? (
          <EmptyState title="No placement season yet" className={styles.empty} actions={can('placement.participation.edit') && <ButtonLink href="/placement/participation?settings=1" variant="primary">Set up the season</ButtonLink>}>
            Pick the eligible batches and the opt-in window. Eligible students get one email to say whether they’re taking part.
          </EmptyState>
        ) : q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : (
          <>
            <StatTiles label="Season at a glance">
              <StatTile index={0} label="Eligible students" tone="orange" icon="person" value={d?.funnel.eligible} meta={d ? `${fmt.int(d.funnel.interested)} interested` : undefined} title="Students in this season’s eligible batches · open Participation" onClick={() => router.push('/placement/participation')} />
              <StatTile index={1} label="Ready for drives" tone="teal" icon="check" value={d?.funnel.confirmed} ratio={d ? (d.funnel.interested ? d.funnel.confirmed / d.funnel.interested : 0) : undefined} ratioLabel={d ? `${pctOf(d.funnel.confirmed, d.funnel.interested)}% of interested students are PC confirmed` : undefined} title="PC confirmed registrations · open the list" onClick={() => router.push(students('confirmed'))} />
              <StatTile index={2} label="Drives" tone="indigo" icon="bag" value={d?.drives.total} meta={d ? [d.drives.ongoing && `${d.drives.ongoing} on now`, d.drives.upcoming && `${d.drives.upcoming} coming up`].filter(Boolean).join(' · ') || 'none active' : undefined} title={d ? `${d.drives.companies} companies · open Drives` : undefined} onClick={() => router.push('/placement/drives')} />
              <StatTile index={3} label="Students placed" tone="green" icon="sparkle" value={d?.funnel.placed} ratio={d ? (d.funnel.confirmed ? d.funnel.placed / d.funnel.confirmed : 0) : undefined} ratioLabel={d ? `${pctOf(d.funnel.placed, d.funnel.confirmed)}% of ready students placed` : undefined} meta={d ? `${fmt.int(d.funnel.offers)} offer${d.funnel.offers === 1 ? '' : 's'}` : undefined} title="Students selected in a drive · open Reports" onClick={() => router.push('/placement/reports')} />
            </StatTiles>

            <div className={styles.layout}>
              <div className={styles.mainCol}>
                {d ? <Todos list={d.todo} /> : <BlockSkeleton title="What needs you" rows={4} />}
                {d ? <Pipeline d={d} /> : <BlockSkeleton title="Season pipeline" rows={3} />}
              </div>
              <aside className={styles.aside} aria-label="Season, coming up and recent placements">
                {d ? (
                  <>
                    <SeasonPanel s={d.season} notDecided={d.funnel.notDecided} canEdit={can('placement.participation.edit')} />
                    <ComingUp list={d.upcoming} today={d.today} />
                    <RecentlyPlaced list={d.placed} today={d.today} />
                  </>
                ) : (
                  <div className={styles.panel}>
                    {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['50%', '80%', '65%', '75%', '40%', '70%'][i]} />)}
                  </div>
                )}
              </aside>
            </div>

            {d && <Drives d={d} />}
            {d && d.departments.length > 0 && <Departments d={d} />}
          </>
        )}
      </div>
    </div>
  );
}

function BlockSkeleton({ title, rows }: { title: string; rows: number }) {
  return (
    <section className={styles.block} aria-busy="true">
      <h2 className={styles.blockHead}>{title}</h2>
      <div className={cx(styles.list, styles.loadingBox)}>
        {Array.from({ length: rows }, (_, i) => <Skeleton key={i} h={12} w={['55%', '70%', '45%', '62%'][i % 4]} />)}
      </div>
    </section>
  );
}

/** What needs the viewer now — most urgent first; the first five, then the rest on request. */
function Todos({ list }: { list: Todo[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, TODO_SHOWN);
  return (
    <section className={styles.block} aria-label="What needs you">
      <h2 className={styles.blockHead}>
        What needs you{list.length > 0 && <span className={styles.count}>{list.length}</span>}
      </h2>
      {list.length ? (
        <div className={styles.list}>
          {shown.map((a, i) => (
            <Link key={a.key} href={a.href} className={cx(styles.todo, styles[`edge_${a.tone}`])} style={{ animationDelay: `${i * 45}ms` }}>
              <span className={cx(styles.todoIcon, styles[`icon_${a.tone}`])} aria-hidden="true"><Icon name={TODO_ICON[a.kind]} size={14} /></span>
              <span className={styles.todoText}>
                <b>{a.title}</b>
                <small>{a.detail}</small>
              </span>
              <span className={styles.todoCta}>{a.cta}<Icon name="chevRight" size={12} /></span>
            </Link>
          ))}
          {list.length > TODO_SHOWN && (
            <button type="button" className={styles.more} onClick={() => setAll((v) => !v)} aria-expanded={all}>
              {all ? 'Show fewer' : `Show ${list.length - TODO_SHOWN} more`}
              <Icon name="chevDown" size={13} className={cx(all && 'rotate-180')} />
            </button>
          )}
        </div>
      ) : (
        <p className={styles.allClear}><Icon name="check" size={14} />All caught up — nothing is waiting for you.</p>
      )}
    </section>
  );
}

/** The season funnel: each step's count, a bar against the eligible students, and how many moved on from the step before. */
function Pipeline({ d }: { d: Overview }) {
  const f = d.funnel;
  const steps = [
    { key: 'eligible', label: 'Eligible', n: f.eligible, of: null, href: '/placement/participation', title: 'Open Participation' },
    { key: 'interested', label: 'Interested', n: f.interested, of: f.eligible, href: '/placement/participation?tab=int', title: 'Open the interested students' },
    { key: 'registered', label: 'Registered', n: f.registered, of: f.interested, href: students('registered'), title: 'Open the registered students' },
    { key: 'verified', label: 'DPC verified', n: f.verified, of: f.registered, href: students('verified'), title: 'Open the DPC verified students' },
    { key: 'confirmed', label: 'PC confirmed', n: f.confirmed, of: f.verified, href: students('confirmed'), title: 'Open the PC confirmed students' },
    { key: 'inDrives', label: 'In drives', n: f.inDrives, of: f.confirmed, href: '/placement/reports', title: 'Approved for at least one drive · open Reports' },
    { key: 'placed', label: 'Placed', n: f.placed, of: f.inDrives, href: '/placement/reports', title: 'Selected in a drive · open Reports' },
  ];
  return (
    <section className={styles.block} aria-label="Season pipeline">
      <h2 className={styles.blockHead}>
        Season pipeline
        <Link href="/placement/registrations" className={styles.headLink}>Registrations<Icon name="chevRight" size={12} /></Link>
      </h2>
      <div className={styles.pipeBox}>
        <ol className={styles.pipe}>
          {steps.map((s, i) => (
            <li key={s.key} className={styles.pipeStep} style={{ animationDelay: `${60 + i * 50}ms` }}>
              <Link href={s.href} className={cx(styles.pipeLink, s.key === 'placed' && styles.pipePlaced)} title={s.title}>
                <span className={styles.pipeLabel}>{s.label}</span>
                <b className={styles.pipeValue}>{fmt.int(s.n)}</b>
                <span className={styles.pipeBar} aria-hidden="true">
                  <i style={{ height: `${Math.max(s.n ? 4 : 0, pctOf(s.n, f.eligible))}%`, animationDelay: `${150 + i * 60}ms` }} />
                </span>
              </Link>
              {/* How many moved on from the step before, on the line between the two. */}
              {s.of !== null && (
                <span className={styles.conv} title={`${pctOf(s.n, s.of)}% of the ${steps[i - 1]!.label.toLowerCase()} students`}>
                  {pctOf(s.n, s.of)}%<span className="sr-only"> of {steps[i - 1]!.label.toLowerCase()}</span>
                </span>
              )}
            </li>
          ))}
        </ol>
        <div className={styles.pipeFoot}>
          <Link href="/placement/participation?tab=not" className={styles.footItem}><i className={styles.dotOut} />Not interested <b>{fmt.int(f.notInterested)}</b></Link>
          <Link href="/placement/participation?tab=nd" className={styles.footItem}><i className={styles.dotWait} />Not decided <b>{fmt.int(f.notDecided)}</b></Link>
          <span className={styles.footItem}><i className={styles.dotFix} />Sent back for changes <b>{fmt.int(f.changesRequired)}</b></span>
          <span className={styles.footItem}><i className={styles.dotOffer} />Offers <b>{fmt.int(f.offers)}</b></span>
        </div>
      </div>
    </section>
  );
}

/** The opt-in window: dates, how far through it is, how long is left — and the eligible batches. */
function SeasonPanel({ s, notDecided, canEdit }: { s: Overview['season']; notDecided: number; canEdit: boolean }) {
  return (
    <section className={styles.panel}>
      <h3 className={styles.panelHead}><Icon name="calendar" size={14} />Season {s.name}</h3>
      <div className={styles.batches}>
        {s.batches.map((b) => <span key={b}>{b}</span>)}
      </div>
      <div className={styles.window}>
        <span className={styles.windowTop}>
          <span>Opt-in {fmt.day(s.opensAt)} → {fmt.day(s.closesAt)}</span>
          <b className={cx(s.open && s.daysLeft <= 7 && styles.soon)}>{s.open ? `${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left` : 'Closed'}</b>
        </span>
        <span className={styles.track}><span style={{ width: `${s.progress * 100}%` }} /></span>
        <small>{notDecided ? `${fmt.int(notDecided)} still to answer` : 'Every student has answered'}{s.lastReminderAt ? ` · last reminder ${fmt.day(s.lastReminderAt)}` : ''}</small>
      </div>
      {canEdit && <Link href="/placement/participation?settings=1" className={styles.panelLink}>Season settings<Icon name="chevRight" size={12} /></Link>}
    </section>
  );
}

/** The next scheduled rounds (or drive days), today's first. */
function ComingUp({ list, today }: { list: Overview['upcoming']; today: string }) {
  return (
    <section className={styles.panel}>
      <h3 className={styles.panelHead}><Icon name="history" size={14} />Coming up</h3>
      {list.length ? (
        <ol className={styles.events}>
          {list.map((e, i) => {
            const isToday = e.date === today;
            return (
              <li key={e.key} style={{ animationDelay: `${120 + i * 45}ms` }}>
                <Link href={`/placement/drives/${e.driveId}?tab=schedule`} className={cx(styles.event, isToday && styles.eventToday)}>
                  <span className={styles.eventDate} aria-hidden="true">
                    <b>{Number(e.date.slice(8, 10))}</b>
                    <small>{MONTHS[Number(e.date.slice(5, 7)) - 1]}</small>
                  </span>
                  <span className={styles.eventText}>
                    <b>{e.company}<span> · {e.label}</span></b>
                    <small>
                      {isToday ? <em className={styles.now}>Today</em> : relDay(e.date, today)}
                      {e.time ? ` · ${time12(e.time)}${e.endTime ? `–${time12(e.endTime)}` : ''}` : ''}
                      {e.venue ? ` · ${e.venue}` : e.mode ? ` · ${e.mode}` : ''}
                    </small>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className={styles.panelEmpty}>Nothing scheduled yet.</p>
      )}
    </section>
  );
}

/** The latest students selected in a drive. */
function RecentlyPlaced({ list, today }: { list: Overview['placed']; today: string }) {
  return (
    <section className={styles.panel}>
      <h3 className={styles.panelHead}><Icon name="sparkle" size={14} />Recently placed</h3>
      {list.length ? (
        <ol className={styles.placed}>
          {list.map((p, i) => (
            <li key={p.key} style={{ animationDelay: `${160 + i * 45}ms` }}>
              <Link href={`/placement/registrations/${p.userId}`} className={styles.placedRow} title={`Open ${p.name}’s registration`}>
                <PersonPhoto name={p.name} src={p.image} size={28} />
                <span className={styles.placedText}>
                  <b>{p.name}</b>
                  <small>{[p.roll, p.department].filter(Boolean).join(' · ')}</small>
                </span>
                <span className={styles.placedCo}>
                  <b>{p.company}</b>
                  <small>{relDay(p.at.slice(0, 10), today)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className={styles.panelEmpty}>No one placed yet this season.</p>
      )}
    </section>
  );
}

const STATUS_TEXT: Record<DriveStatus, string> = { ONGOING: 'On now', UPCOMING: 'Upcoming', COMPLETED: 'Completed' };

/** Active drives (and those that ended in the last three weeks), with where each stands in its rounds. */
function Drives({ d }: { d: Overview }) {
  const router = useRouter();
  const list = d.drives.list;
  return (
    <section className={cx(styles.block, styles.wide)} aria-label="Drives">
      <h2 className={styles.blockHead}>
        Drives
        <span className={styles.headNote}>On now, coming up and finished in the last three weeks</span>
        <Link href="/placement/drives" className={styles.headLink}>All drives<Icon name="chevRight" size={12} /></Link>
      </h2>
      {list.length ? (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <caption className="sr-only">Active drives with round progress and candidate counts</caption>
            <colgroup>
              <col className={styles.colSno} />
              <col />
              <col className={styles.colHeld} />
              <col className={styles.colRounds} />
              <col className={styles.colNum} />
              <col className={styles.colNum} />
              <col className={styles.colNum} />
              <col className={styles.colNum} />
              <col className={styles.colGo} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={styles.sno}>S.No</th>
                <th scope="col"><span className={styles.headPair}>Company<small>Job roles</small></span></th>
                <th scope="col"><span className={styles.headPair}>Held on<small>Status</small></span></th>
                <th scope="col"><span className={styles.headPair}>Rounds<small>Where it stands</small></span></th>
                <th scope="col" className={styles.num}>Eligible</th>
                <th scope="col" className={styles.num}><span className={cx(styles.headPair, styles.headRight)}>Accepted<small>waiting approval</small></span></th>
                <th scope="col" className={styles.num}>Approved</th>
                <th scope="col" className={styles.num}>Selected</th>
                <th scope="col"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((x, i) => {
                const href = `/placement/drives/${x.id}`;
                const doneRounds = x.rounds.filter((r) => r.state === 'done').length;
                return (
                  <tr
                    key={x.id}
                    className={styles.row}
                    style={{ animationDelay: `${i * 35}ms` }}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('a, button, [role="dialog"]')) return;
                      router.push(href);
                    }}
                  >
                    <td className={styles.sno}>{i + 1}</td>
                    <td>
                      <div className={styles.driveCell}>
                        <span className={styles.mark} aria-hidden="true">{x.company.trim().charAt(0).toUpperCase()}</span>
                        <span className={styles.stack}>
                          <Link href={href} className={styles.driveName}>{x.company}</Link>
                          <small className={styles.sub}>{x.roles.length ? x.roles.join(', ') : 'No role set'}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className={styles.stack}>
                        <span className={styles.held}>{x.duration.replace(/ \d{4}/g, '')}</span>
                        <span className={cx(styles.status, styles[`status_${x.status}`])}>
                          {x.status === 'UPCOMING' ? relDay(x.heldFrom, d.today) : STATUS_TEXT[x.status]}
                        </span>
                      </span>
                    </td>
                    <td>
                      {x.rounds.length ? (
                        <span className={styles.stack}>
                          <span className={styles.dots} aria-hidden="true">
                            {x.rounds.map((r) => (
                              <i key={r.no} className={cx(styles.dot, styles[`dot_${r.state}`])} title={`Round ${r.no} · ${r.name}`} />
                            ))}
                          </span>
                          <small className={styles.sub}>
                            {x.current ? `Round ${x.current.no} of ${x.rounds.length} · ${x.current.name}` : `All ${x.rounds.length} round${x.rounds.length === 1 ? '' : 's'} published`}
                          </small>
                          <span className="sr-only">{doneRounds} of {x.rounds.length} rounds published</span>
                        </span>
                      ) : (
                        <span className={styles.none}>No rounds</span>
                      )}
                    </td>
                    <td className={styles.num}>{fmt.int(x.counts.eligible)}</td>
                    <td className={styles.num}>
                      <span className={cx(styles.stack, styles.stackRight)}>
                        <span>{fmt.int(x.counts.accepted)}</span>
                        {x.counts.waiting > 0 && <Link href={`${href}?tab=finalized&f=waiting`} className={styles.waiting}>{x.counts.waiting} waiting</Link>}
                      </span>
                    </td>
                    <td className={styles.num}>{fmt.int(x.counts.approved)}</td>
                    <td className={cx(styles.num, x.counts.selected > 0 && styles.selected)}>{fmt.int(x.counts.selected)}</td>
                    <td className={styles.go}><Icon name="chevRight" size={14} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState compact title="No active drives" className={styles.emptyBox} actions={<ButtonLink href="/placement/drives">Open Drives</ButtonLink>}>
          Drives on now, coming up or finished in the last three weeks show here.
        </EmptyState>
      )}
    </section>
  );
}

/** Department-wise: the same steps as the pipeline, then how many of the ready students are placed. */
function Departments({ d }: { d: Overview }) {
  const t = d.funnel;
  const cell = (n: number, stage: string, dept: string | null) =>
    n ? (
      <Link href={students(stage, dept)} className={styles.countLink} title="Show these students">{fmt.int(n)}</Link>
    ) : (
      <span className={styles.zero}>0</span>
    );
  return (
    <section className={cx(styles.block, styles.wide)} aria-label="By department">
      <h2 className={styles.blockHead}>
        By department
        <span className={styles.headNote}>Students in your scope this season</span>
      </h2>
      <div className={styles.scroll}>
        <table className={cx(styles.table, styles.deptTable)}>
          <caption className="sr-only">Department-wise placement pipeline</caption>
          <colgroup>
            <col className={styles.colSno} />
            <col />
            {Array.from({ length: 7 }, (_, i) => <col key={i} className={styles.colNum} />)}
            <col className={styles.colRate} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={styles.sno}>S.No</th>
              <th scope="col">Department</th>
              <th scope="col" className={styles.num}>Eligible</th>
              <th scope="col" className={styles.num}>Interested</th>
              <th scope="col" className={styles.num}>Registered</th>
              <th scope="col" className={styles.num}>DPC verified</th>
              <th scope="col" className={styles.num}>PC confirmed</th>
              <th scope="col" className={styles.num}>In drives</th>
              <th scope="col" className={styles.num}>Placed</th>
              <th scope="col"><span className={styles.headPair}>Placement rate<small>Placed of PC confirmed</small></span></th>
            </tr>
          </thead>
          <tbody>
            {d.departments.map((x, i) => {
              const rate = pctOf(x.placed, x.confirmed);
              return (
                <tr key={x.id ?? x.code} className={styles.row} style={{ animationDelay: `${i * 30}ms` }}>
                  <td className={styles.sno}>{i + 1}</td>
                  <td>
                    <span className={styles.dept}>
                      <b>{x.name}</b>
                      {x.degree && <span>{x.degree}</span>}
                    </span>
                  </td>
                  <td className={styles.num}>{fmt.int(x.eligible)}</td>
                  <td className={styles.num}>{fmt.int(x.interested)}</td>
                  <td className={styles.num}>{cell(x.registered, 'registered', x.id)}</td>
                  <td className={styles.num}>{cell(x.verified, 'verified', x.id)}</td>
                  <td className={styles.num}>{cell(x.confirmed, 'confirmed', x.id)}</td>
                  <td className={styles.num}>{x.inDrives ? fmt.int(x.inDrives) : <span className={styles.zero}>0</span>}</td>
                  <td className={cx(styles.num, x.placed > 0 && styles.selected)}>{x.placed ? fmt.int(x.placed) : <span className={styles.zero}>0</span>}</td>
                  <td>
                    <span className={styles.rate}>
                      <span className={styles.rateTrack}><i style={{ width: `${rate}%`, animationDelay: `${200 + i * 40}ms` }} /></span>
                      <b>{rate}%</b>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {d.departments.length > 1 && (
            <tfoot>
              <tr>
                <td />
                <td>All departments</td>
                <td className={styles.num}>{fmt.int(t.eligible)}</td>
                <td className={styles.num}>{fmt.int(t.interested)}</td>
                <td className={styles.num}>{fmt.int(t.registered)}</td>
                <td className={styles.num}>{fmt.int(t.verified)}</td>
                <td className={styles.num}>{fmt.int(t.confirmed)}</td>
                <td className={styles.num}>{fmt.int(t.inDrives)}</td>
                <td className={styles.num}>{fmt.int(t.placed)}</td>
                <td>
                  <span className={styles.rate}>
                    <span className={styles.rateTrack}><i style={{ width: `${pctOf(t.placed, t.confirmed)}%` }} /></span>
                    <b>{pctOf(t.placed, t.confirmed)}%</b>
                  </span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}
