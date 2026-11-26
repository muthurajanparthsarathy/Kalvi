'use client';

/**
 * Student → Drives, full width: summary tiles across the top; on the left My invitations (grouped: needs your answer ·
 * in progress · closed) with a round-by-round tracker, the drives they were selected in, and every other drive for their
 * department (view-only); on the right a panel that stays in view — Coming up (scheduled rounds and drive days, the next
 * one highlighted, with join links), Your progress (invited → accepted → approved → selected) and How it works.
 * A row opens the drive, where they read the details and accept or decline. Only published results are shown.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { EmptyState, ErrorState, Notice, Skeleton } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { StudentTabBar } from '@/components/placement/student';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DRIVE_STATUS_LABEL, type DriveRow } from '@/lib/placementDrives';
import { useMe } from '@/lib/session';
import styles from './studentDrives.module.css';

type RoundState = 'SELECTED' | 'NOT_SELECTED' | 'CURRENT' | 'LATER' | 'NONE';
type Schedule = { date: string; startTime: string; endTime: string; mode: string; venue: string; link: string; instructions: string };
type Stage = 'RESPOND' | 'MISSED' | 'DECLINED' | 'AWAITING_APPROVAL' | 'NOT_APPROVED' | 'ON_HOLD' | 'APPROVED' | 'IN_PROGRESS' | 'FINAL_SELECTED' | 'NOT_SELECTED';
type Invitation = DriveRow & {
  response: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  respondedAt?: string | null;
  staffStatus: string;
  flagged: boolean;
  invitedAt: string | null;
  stage: Stage;
  stageLabel: string;
  rounds: Array<{ no: number; name: string; state: RoundState; schedule: Schedule | null }>;
  selectedOn: string | null;
  roundsCleared: number;
  canRespond?: boolean;
};
type MyDrives = { canRespond: boolean; invitations: Invitation[]; selected: Invitation[]; others: DriveRow[] };
type Tab = 'mine' | 'selected' | 'all';

/** What each stage reads as in a pill, its colour, and which group it sits in. */
const STAGE: Record<Stage, { pill: string; tone: 'warn' | 'ok' | 'danger' | 'progress' | 'neutral'; group: 'answer' | 'active' | 'closed' }> = {
  RESPOND: { pill: 'Respond', tone: 'warn', group: 'answer' },
  ON_HOLD: { pill: 'On hold', tone: 'warn', group: 'active' },
  AWAITING_APPROVAL: { pill: 'Awaiting approval', tone: 'progress', group: 'active' },
  APPROVED: { pill: 'Approved', tone: 'ok', group: 'active' },
  IN_PROGRESS: { pill: 'In progress', tone: 'progress', group: 'active' },
  FINAL_SELECTED: { pill: 'Selected', tone: 'ok', group: 'closed' },
  NOT_SELECTED: { pill: 'Not selected', tone: 'danger', group: 'closed' },
  NOT_APPROVED: { pill: 'Not approved', tone: 'danger', group: 'closed' },
  DECLINED: { pill: 'Declined', tone: 'neutral', group: 'closed' },
  MISSED: { pill: 'Not answered', tone: 'neutral', group: 'closed' },
};
const ORDER: Stage[] = ['RESPOND', 'IN_PROGRESS', 'APPROVED', 'AWAITING_APPROVAL', 'ON_HOLD', 'FINAL_SELECTED', 'NOT_SELECTED', 'NOT_APPROVED', 'DECLINED', 'MISSED'];
const GROUPS: Array<{ key: 'answer' | 'active' | 'closed'; label: string; hint: string }> = [
  { key: 'answer', label: 'Needs your answer', hint: 'Open the drive, read the details, then accept or decline' },
  { key: 'active', label: 'In progress', hint: 'Accepted drives — approval and rounds' },
  { key: 'closed', label: 'Closed', hint: 'Final results and drives you didn’t take part in' },
];

const todayIn = (now?: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now ? new Date(now) : new Date());
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
/** "10:00" → "10:00 AM". */
const time12 = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  if (h === undefined || Number.isNaN(h)) return t;
  return `${((h + 11) % 12) + 1}:${String(m ?? 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
/** "9 Oct 2026", "8–12 Oct 2026", "28 Sep – 3 Oct 2026". */
function rangeText(from: string, until: string) {
  if (from === until) return fmt.date(from);
  if (from.slice(0, 7) === until.slice(0, 7)) return `${Number(from.slice(8, 10))}–${fmt.date(until)}`;
  return from.slice(0, 4) === until.slice(0, 4) ? `${fmt.day(from)} – ${fmt.date(until)}` : `${fmt.date(from)} – ${fmt.date(until)}`;
}
const relDay = (date: string, today: string) => {
  const d = daysBetween(today, date);
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d > 1 && d < 7 ? `In ${d} days` : fmt.date(date);
};
/** The second line under a status pill: when it happened, or where it stands. */
function stageDetail(x: Invitation) {
  switch (x.stage) {
    case 'RESPOND':
      return x.invitedAt ? `Invited ${fmt.day(x.invitedAt)}` : 'Invited';
    case 'AWAITING_APPROVAL':
      return x.respondedAt ? `Accepted ${fmt.day(x.respondedAt)}` : 'You accepted';
    case 'IN_PROGRESS': {
      const cur = x.rounds.find((r) => r.state === 'CURRENT');
      return cur ? `Round ${cur.no} of ${x.rounds.length}` : `${x.roundsCleared} of ${x.rounds.length} cleared`;
    }
    case 'APPROVED':
      return x.rounds.length ? `${x.rounds.length} round${x.rounds.length === 1 ? '' : 's'} ahead` : 'Approved to attend';
    case 'FINAL_SELECTED':
      return `All ${x.roundsCleared} round${x.roundsCleared === 1 ? '' : 's'} cleared${x.selectedOn ? ` · ${fmt.day(x.selectedOn)}` : ''}`;
    case 'NOT_SELECTED':
      return x.stageLabel.replace(/^Not selected · /, '');
    case 'DECLINED':
      return x.respondedAt ? `Declined ${fmt.day(x.respondedAt)}` : 'You declined';
    case 'ON_HOLD':
      return 'Registration under review';
    case 'NOT_APPROVED':
      return 'By the placement cell';
    default:
      return 'The drive has ended';
  }
}

export function StudentDrives() {
  const { data: me } = useMe();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'selected' ? 'selected' : params.get('tab') === 'all' ? 'all' : 'mine');
  const q = useQuery({ queryKey: ['placement', 'me', 'drives'], queryFn: () => api.get<MyDrives>('/placement/me/drives') });
  const d = q.data;
  const optedOut = !!me?.optedOut.includes('placement');
  const today = useMemo(() => todayIn(me?.now), [me?.now]);

  const invitations = useMemo(() => [...(d?.invitations ?? [])].sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) || b.heldFrom.localeCompare(a.heldFrom)), [d]);
  const toAnswer = invitations.filter((x) => x.stage === 'RESPOND');
  const active = invitations.filter((x) => STAGE[x.stage].group === 'active');
  // Coming up: the round each drive is at now (when scheduled), else the drive day of approved / accepted drives.
  const upcoming = useMemo(
    () =>
      invitations
        .flatMap((x): Array<{ x: Invitation; title: string; date: string; s: Schedule | null }> => {
          const cur = x.rounds.find((r) => r.state === 'CURRENT');
          if (cur?.schedule?.date && cur.schedule.date >= today) return [{ x, title: `Round ${cur.no} · ${cur.name}`, date: cur.schedule.date, s: cur.schedule }];
          if ((x.stage === 'APPROVED' || x.stage === 'IN_PROGRESS' || x.stage === 'AWAITING_APPROVAL') && x.heldFrom >= today) return [{ x, title: 'Drive day', date: x.heldFrom, s: null }];
          return [];
        })
        .sort((a, b) => a.date.localeCompare(b.date) || (a.s?.startTime ?? '').localeCompare(b.s?.startTime ?? '')),
    [invitations, today],
  );
  const next = upcoming[0] ?? null;
  // Your progress: invited → accepted → approved → selected.
  const progress = [
    { key: 'invited', label: 'Invited', n: invitations.length },
    { key: 'accepted', label: 'Accepted', n: invitations.filter((x) => x.response === 'ACCEPTED').length },
    { key: 'approved', label: 'Approved', n: invitations.filter((x) => x.staffStatus === 'APPROVED').length },
    { key: 'selected', label: 'Selected', n: d?.selected.length ?? 0 },
  ];

  return (
    <div className={styles.page}>
      <PageBar crumbs={['Placement', 'Drives']} />
      <div className={styles.content}>
        {optedOut && (
          <Notice tone="info">
            You said you’re not interested in placements, so you can only view drives. <Link href="/me/profile" className="font-medium underline">Change preference</Link>
          </Notice>
        )}
        {d && !optedOut && !d.canRespond && toAnswer.length > 0 && <Notice tone="warn">Accepting drives isn’t enabled for your account yet (Applications → Create). Ask the placement cell.</Notice>}

        <StatTiles label="Your drives" className={styles.tiles}>
          <StatTile index={0} label="Invitations" tone="orange" icon="mail" value={d?.invitations.length} meta={d ? (toAnswer.length ? `${toAnswer.length} to answer` : 'all answered') : undefined} onClick={() => setTab('mine')} active={tab === 'mine'} />
          <StatTile index={1} label="In progress" tone="teal" icon="sparkle" value={d ? active.length : undefined} meta={d ? (next ? `next ${relDay(next.date, today).toLowerCase()}` : 'nothing scheduled') : undefined} onClick={() => setTab('mine')} />
          <StatTile index={2} label="Selected" tone="green" icon="check" value={d?.selected.length} meta={d?.selected[0]?.company} onClick={() => setTab('selected')} active={tab === 'selected'} />
          <StatTile index={3} label="Other drives" tone="slate" icon="bag" value={d?.others.length} meta={d ? 'view only' : undefined} onClick={() => setTab('all')} active={tab === 'all'} />
        </StatTiles>

        {/* Left: the drives. Right: what's coming up, progress and how it works — stays in view while the list scrolls. */}
        <div className={styles.layout}>
        <div className={styles.mainCol}>
        {d && !optedOut && toAnswer.length > 0 && tab !== 'mine' && (
          <button type="button" className={styles.answer} onClick={() => setTab('mine')}>
            <Icon name="mail" size={14} />
            <span>
              <b>{toAnswer.length} invitation{toAnswer.length === 1 ? '' : 's'}</b> waiting for your answer
            </span>
            <span className={styles.answerGo}>Review<Icon name="chevRight" size={13} /></span>
          </button>
        )}

        <div className={styles.tabs} role="tablist" aria-label="Drives">
          {(
            [
              ['mine', 'My invitations', d?.invitations.length],
              ['selected', 'Selected', d?.selected.length],
              ['all', 'Other drives', d?.others.length],
            ] as const
          ).map(([k, label, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx(styles.tab, tab === k && styles.tabOn)}>
              {label}
              {n !== undefined && <span className={styles.tabCount}>{fmt.int(n)}</span>}
            </button>
          ))}
        </div>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <div className={styles.list} aria-busy="true" aria-label="Loading drives">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className={styles.skeleton}>
                <Skeleton w={40} h={40} className="rounded-10!" />
                <div className={styles.skeletonText}><Skeleton w={['42%', '30%', '50%'][i % 3]} h={11} /><Skeleton w="60%" h={9} /></div>
                <Skeleton w={90} h={20} className="rounded-full!" />
              </div>
            ))}
          </div>
        ) : tab === 'mine' ? (
          invitations.length ? (
            <div className={styles.list} role="tabpanel" aria-label="My invitations">
              {GROUPS.map((g) => {
                const rows = invitations.filter((x) => STAGE[x.stage].group === g.key);
                if (!rows.length) return null;
                return (
                  <section key={g.key} aria-label={g.label}>
                    <header className={styles.groupHead}>
                      <b>{g.label}</b>
                      <span className={styles.groupCount}>{rows.length}</span>
                      <small>{g.hint}</small>
                    </header>
                    {rows.map((x, i) => <InvitationRow key={x.id} x={x} index={i} canRespond={!!d.canRespond && !optedOut} />)}
                  </section>
                );
              })}
            </div>
          ) : (
            <EmptyState title="No invitations yet" className={styles.empty}>{optedOut ? 'You won’t get drive invitations while you’re not taking part.' : 'Once your registration is approved, drives you’re eligible for arrive here and in your inbox.'}</EmptyState>
          )
        ) : tab === 'selected' ? (
          d.selected.length ? (
            <>
              <p className={styles.cheer}>
                <Icon name="sparkle" size={14} />
                Selected by {d.selected.length} compan{d.selected.length === 1 ? 'y' : 'ies'} — congratulations! The placement cell will share offer details.
              </p>
              <div className={styles.list} role="tabpanel" aria-label="Selected">
                {d.selected.map((x, i) => <InvitationRow key={x.id} x={x} index={i} canRespond={false} />)}
              </div>
            </>
          ) : (
            <EmptyState title="No final selections yet" className={styles.empty}>When you clear every round of a drive and the placement cell publishes the result, the company shows here.</EmptyState>
          )
        ) : d.others.length ? (
          <>
            <div className={styles.list} role="tabpanel" aria-label="Other drives">
              {d.others.map((x, i) => (
                <div key={x.id} className={cx(styles.row, styles.rowQuiet)} style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
                  <Avatar name={x.company} quiet />
                  <div className={styles.main}>
                    <span className={styles.title}><b>{x.company}</b>{x.roles[0] && <span className={styles.role}>{x.roles[0]}{x.roles.length > 1 ? ` +${x.roles.length - 1}` : ''}</span>}</span>
                    <Meta x={x} />
                  </div>
                  <div className={styles.side}>
                    <span className={cx(styles.pill, styles[`drive${x.status}`])}>{DRIVE_STATUS_LABEL[x.status]}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className={styles.footnote}><Icon name="info" size={12} />Other drives are view-only — you can respond only to drives you’re invited to.</p>
          </>
        ) : (
          <EmptyState title="No other drives" className={styles.empty}>Drives for your department appear here.</EmptyState>
        )}
        </div>

        <aside className={styles.aside} aria-label="Your placement at a glance">
          <section className={styles.panel}>
            <h3 className={styles.panelHead}>
              <Icon name="calendar" size={14} />
              Coming up
              {upcoming.length > 0 && <span className={styles.groupCount}>{upcoming.length}</span>}
            </h3>
            {!d ? (
              <div className={styles.skeletonText}><Skeleton w="80%" h={11} /><Skeleton w="60%" h={9} /></div>
            ) : upcoming.length ? (
              <ol className={styles.timeline}>
                {upcoming.slice(0, 5).map((u, i) => (
                  <li key={`${u.x.id}-${u.title}`} className={cx(styles.event, i === 0 && styles.eventNext)} style={{ animationDelay: `${120 + i * 60}ms` }}>
                    <span className={styles.eventDate} aria-hidden="true">
                      <b>{Number(u.date.slice(8, 10))}</b>
                      <small>{fmt.day(u.date).replace(/^\d+\s*/, '')}</small>
                    </span>
                    <div className={styles.eventText}>
                      <small className={cx(i === 0 && styles.eventTag)}>{i === 0 ? `Up next · ${relDay(u.date, today)}` : relDay(u.date, today)}</small>
                      <Link href={`/me/placement/drives/${u.x.id}`} className={styles.eventTitle}>{u.x.company} — {u.title}</Link>
                      <span className={styles.eventMeta}>
                        {[u.s?.startTime && `${time12(u.s.startTime)}${u.s.endTime ? ` – ${time12(u.s.endTime)}` : ''}`, u.s?.mode || u.x.mode, u.s?.venue || u.x.location].filter(Boolean).join(' · ') || rangeText(u.x.heldFrom, u.x.heldUntil)}
                      </span>
                      {u.s?.link && (
                        <a href={u.s.link} target="_blank" rel="noopener noreferrer" className={styles.join}>
                          Join link<Icon name="external" size={11} />
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={styles.panelEmpty}>Nothing scheduled yet. When the placement cell schedules a round, its date, time and venue appear here.</p>
            )}
          </section>

          <section className={cx(styles.panel, styles.panelExtra)}>
            <h3 className={styles.panelHead}><Icon name="chart" size={14} />Your progress</h3>
            <ul className={styles.progress}>
              {progress.map((p, i) => (
                <li key={p.key}>
                  <span className={styles.progressLabel}>{p.label}</span>
                  <span className={styles.progressTrack}>
                    <span className={styles[`p${p.key}`]} style={{ width: `${progress[0]!.n ? Math.max(p.n ? 4 : 0, Math.round((p.n / progress[0]!.n) * 100)) : 0}%`, animationDelay: `${250 + i * 90}ms` }} />
                  </span>
                  <b className={cx(!p.n && styles.progressZero)}>{d ? fmt.int(p.n) : '—'}</b>
                </li>
              ))}
            </ul>
          </section>

          <section className={cx(styles.panel, styles.panelExtra)}>
            <h3 className={styles.panelHead}><Icon name="info" size={14} />How it works</h3>
            <ol className={styles.steps}>
              {[
                ['Accept the invitation', 'Open the drive and read the details first'],
                ['The placement cell approves', 'You’re told by email and in your inbox'],
                ['Attend each round', 'Schedules show here under Coming up'],
                ['Results are published', 'Clear every round to be selected'],
              ].map(([t, sub], i) => (
                <li key={t}>
                  <b>{i + 1}</b>
                  <span><strong>{t}</strong>{sub}</span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
        </div>
      </div>
      <StudentTabBar />
    </div>
  );
}

/** One invitation: company, role and dates, a round-by-round tracker once approved, and where it stands. */
function InvitationRow({ x, index, canRespond }: { x: Invitation; index: number; canRespond: boolean }) {
  const s = STAGE[x.stage];
  const href = `/me/placement/drives/${x.id}`;
  const cur = x.rounds.find((r) => r.state === 'CURRENT');
  const showRounds = x.rounds.length > 0 && x.rounds.some((r) => r.state !== 'NONE');
  return (
    <Link href={href} className={cx(styles.row, styles[`edge${s.tone}`], x.stage === 'FINAL_SELECTED' && styles.rowWin)} style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}>
      <Avatar name={x.company} win={x.stage === 'FINAL_SELECTED'} />
      <div className={styles.main}>
        <span className={styles.title}>
          <b>{x.company}</b>
          {x.roles[0] && <span className={styles.role}>{x.roles[0]}{x.roles.length > 1 ? ` +${x.roles.length - 1}` : ''}</span>}
        </span>
        <Meta x={x} />
        {showRounds && (
          <span className={styles.rounds} aria-label={`${x.roundsCleared} of ${x.rounds.length} rounds cleared`}>
            <span className={styles.track}>
              {x.rounds.map((r, i) => (
                <span key={r.no} className={styles.step} title={`Round ${r.no} · ${r.name}${r.state === 'SELECTED' ? ' — cleared' : r.state === 'NOT_SELECTED' ? ' — not selected' : r.state === 'CURRENT' ? ' — now' : ''}`}>
                  {i > 0 && <span className={cx(styles.link, (r.state === 'SELECTED' || r.state === 'CURRENT' || r.state === 'NOT_SELECTED') && styles.linkOn)} />}
                  <span className={cx(styles.dot, styles[`dot${r.state}`])}>
                    {r.state === 'SELECTED' ? <Icon name="check" size={9} strokeWidth={3} /> : r.state === 'NOT_SELECTED' ? <Icon name="x" size={9} strokeWidth={3} /> : r.no}
                  </span>
                </span>
              ))}
            </span>
            <span className={styles.roundText}>
              {cur ? (
                <>
                  Round {cur.no} · {cur.name}
                  {cur.schedule?.date && <em> · {fmt.day(cur.schedule.date)}{cur.schedule.startTime ? `, ${time12(cur.schedule.startTime)}` : ''}</em>}
                </>
              ) : (
                `${x.roundsCleared} of ${x.rounds.length} cleared`
              )}
            </span>
          </span>
        )}
      </div>
      <div className={styles.side}>
        <span className={cx(styles.pill, styles[`pill${s.tone}`])}>
          {x.stage === 'FINAL_SELECTED' && <Icon name="sparkle" size={11} />}
          {s.pill}
        </span>
        <span className={styles.detail}>{stageDetail(x)}</span>
        {/* The whole row opens the drive; this only looks like a button (a link can't hold another link). */}
        {x.stage === 'RESPOND' && canRespond && (
          <span className={styles.respond} aria-hidden="true">Respond<Icon name="chevRight" size={12} /></span>
        )}
      </div>
      <Icon name="chevRight" size={16} className={styles.chev} />
    </Link>
  );
}

/** Dates, location, package, type and mode with small icons. */
function Meta({ x }: { x: DriveRow }) {
  return (
    <span className={styles.meta}>
      <span><Icon name="calendar" size={12} />{rangeText(x.heldFrom, x.heldUntil)}</span>
      {x.location && <span title={x.location}><Icon name="pin" size={12} />{x.location}</span>}
      {x.package && <span title="Package"><Icon name="tag" size={12} />{x.package}</span>}
      {[x.type, x.mode].filter(Boolean).map((t) => <span key={t} className={styles.chip}>{t}</span>)}
    </span>
  );
}

/** Company initials on a tone picked from the name (green once selected, grey for view-only). */
function Avatar({ name, win, quiet }: { name: string; win?: boolean; quiet?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const hue = Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0) % 4;
  return <span aria-hidden="true" className={cx(styles.avatar, styles[`tone${hue}`], win && styles.avatarWin, quiet && styles.avatarQuiet)}>{initials}</span>;
}
