'use client';

/**
 * Student → My placement, full width: who they are and where they stand (Interested → Registered → DPC verified →
 * PC confirmed → Placed, with dates), four drive tiles, then on the left what needs them now, their registration
 * (completion, review, documents, window and the buttons to continue or edit), academics and upcoming drives; on the
 * right a panel that stays in view — their decision, the season's response window, history and the modules that keep
 * working whatever they decide. Reads /placement/me and the same summary the student home uses (/placement/me/dashboard).
 */
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { Button, ButtonLink, EmptyState, ErrorState, Notice, PersonPhoto, Skeleton, Status, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { StudentTabBar, useMyPlacement, WindowNotice } from '@/components/placement/student';
import { RegWindowNotice, useWindowFlip } from '@/components/placement/hub/RegWindow';
import { DASHBOARD_KEY, type StudentDashboard } from '@/components/placement/home/Dashboard';
import { MyCodingCard } from '@/components/placement/coding/MyCodingCard';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { STATUS_COLOR, type PStatus } from '@/lib/placement';
import { useMe } from '@/lib/session';
import styles from './myPlacement.module.css';

type Step = { key: PStatus | 'PLACED'; label: string; waiting: string };
const JOURNEY: Step[] = [
  { key: 'INTERESTED', label: 'Interested', waiting: 'Tell the placement cell you want to take part' },
  { key: 'REGISTERED', label: 'Registered', waiting: 'Fill in and submit your registration' },
  { key: 'VERIFIED', label: 'DPC verified', waiting: 'Your department checks the documents and marks' },
  { key: 'APPROVED', label: 'PC confirmed', waiting: 'The placement cell confirms your registration' },
  { key: 'PLACED', label: 'Placed', waiting: 'Clear every round of a drive' },
];
const STEP_OF: Partial<Record<PStatus, number>> = { INTERESTED: 0, REGISTERED: 1, VERIFIED: 2, APPROVED: 3 };
const ACTION_EDGE: Record<string, string> = { danger: 'edgeDanger', warn: 'edgeWarn', progress: 'edgeProgress', ok: 'edgeOk', neutral: 'edgeNeutral' };

const todayIn = (now?: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now ? new Date(now) : new Date());
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const relDay = (date: string, today: string) => {
  const d = daysBetween(today, date.slice(0, 10));
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d > 1 && d < 7 ? `In ${d} days` : fmt.date(date);
};
const RING = 2 * Math.PI * 30;

export function MyPlacement() {
  const router = useRouter();
  const toast = useToast();
  const { data: me } = useMe();
  const q = useMyPlacement();
  const dash = useQuery({ queryKey: DASHBOARD_KEY, queryFn: () => api.get<StudentDashboard>('/placement/me/dashboard'), retry: false });
  const resume = useMutation({
    mutationFn: () => api.get<{ url: string }>('/placement/me/resume'),
    onSuccess: (r) => window.open(r.url, '_blank', 'noopener'),
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const d = q.data;
  const p = d?.participation;
  const s = dash.data;
  useWindowFlip(p?.registrationWindow, q.refetch);
  const today = useMemo(() => todayIn(me?.now), [me?.now]);

  const active = !!p && ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'].includes(p.status);
  // Registration can be started / edited only while the placement cell keeps the window open.
  const canChange = p?.registrationAccess?.edit !== false && p?.registrationWindow?.open !== false;
  // Scheduled window: the button is there but switches on at the opening time.
  const opensAt = p?.registrationAccess?.edit !== false && p?.registrationWindow?.state === 'SCHEDULED' ? p.registrationWindow.opensAt : null;
  const registered = p?.status === 'REGISTERED' || p?.status === 'VERIFIED' || p?.status === 'APPROVED';

  // The journey: steps reached are done (with the date), the next one is in progress.
  const placed = (s?.stats.selected ?? 0) > 0;
  const reached = placed ? 4 : p ? (STEP_OF[p.status] ?? -1) : -1;
  const dateOf = (label: string) => p?.history.find((h) => h.label.startsWith(label))?.at ?? null;
  const reg = s?.registration;
  const completion = reg?.completion ?? p?.completion;
  const pct = completion?.percent ?? 0;
  const next = s?.upcoming[0];

  return (
    <div className={styles.page}>
      <PageBar crumbs={['Placement', 'My placement']} meta={d?.season ? `Season ${d.season.name}` : undefined} />
      <div className={styles.content}>
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <div className={styles.loading}>{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={14} w={['60%', '40%', '75%', '50%', '66%'][i]} />)}</div>
        ) : !p ? (
          <EmptyState title="Placement opens in your final year" className={styles.empty}>Your batch isn’t in this placement season. Nothing for you to do yet — your account and every other module work as usual.</EmptyState>
        ) : (
          <>
            {/* Who and where: the student, then the journey with dates. */}
            <section className={styles.hero} aria-label="Where you stand">
              <div className={styles.identity}>
                <PersonPhoto name={d.student.name} size={48} className={styles.photo} />
                <div className={styles.who}>
                  <b>{d.student.name}</b>
                  <span>{[d.student.roll, d.student.programme, d.student.batch].filter(Boolean).join(' · ')}</span>
                </div>
                <span className={styles.statusPill} style={{ ['--c' as string]: STATUS_COLOR[p.status] }}>{placed ? 'Placed' : p.label}</span>
              </div>
              {p.status === 'NOT_INTERESTED' ? (
                <div className={styles.optedOut}>
                  <Icon name="info" size={15} />
                  <span>You’re not taking part in placements this season — drives are view-only and you can’t register or apply. Every other module works as usual.</span>
                  <ButtonLink href="/me/profile" size="sm">Change preference</ButtonLink>
                </div>
              ) : (
                <ol className={styles.journey} aria-label="Your placement journey">
                  {JOURNEY.map((st, i) => {
                    const done = i <= reached;
                    const now = i === reached + 1;
                    const at = st.key === 'PLACED' ? s?.selected[0]?.selectedOn ?? null : dateOf(st.label === 'DPC verified' ? 'Verified' : st.label === 'PC confirmed' ? 'Approved' : st.label);
                    return (
                      <li key={st.key} className={cx(styles.step, done && styles.stepDone, now && styles.stepNow)} style={{ animationDelay: `${80 + i * 70}ms` }} aria-current={now ? 'step' : undefined}>
                        {i > 0 && <span className={cx(styles.connector, done && styles.connectorOn)} aria-hidden="true" />}
                        <span className={styles.stepDot} aria-hidden="true">{done ? <Icon name="check" size={12} strokeWidth={3} /> : i + 1}</span>
                        <span className={styles.stepText}>
                          <b>{st.label}</b>
                          <small>
                            {done
                              ? st.key === 'PLACED'
                                ? `${s?.selected[0]?.company ?? ''}${s && s.selected.length > 1 ? ` +${s.selected.length - 1}` : ''}`
                                : at
                                  ? fmt.day(at)
                                  : 'Done'
                              : now
                                ? st.waiting
                                : 'Later'}
                          </small>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            {p.status !== 'NOT_INTERESTED' && (
              <StatTiles label="Your drives">
                <StatTile index={0} label="Drives invited" tone="orange" icon="mail" value={s?.stats.invited} meta={s ? (s.stats.awaiting ? `${s.stats.awaiting} to answer` : 'all answered') : undefined} onClick={() => router.push('/placement/drives')} />
                <StatTile index={1} label="Accepted" tone="indigo" icon="check" value={s?.stats.accepted} meta={s ? `${s.stats.approved} approved` : undefined} title="Drives you accepted · how many the placement cell approved" onClick={() => router.push('/placement/drives')} />
                <StatTile index={2} label="In rounds" tone="teal" icon="sparkle" value={s?.stats.inProgress} meta={s ? (next ? `next ${relDay(next.date, today).toLowerCase()}` : 'nothing scheduled') : undefined} onClick={() => router.push('/placement/drives')} />
                <StatTile index={3} label="Selected" tone="green" icon="bag" value={s?.stats.selected} meta={s?.selected[0]?.company} onClick={() => router.push('/placement/drives?tab=selected')} />
              </StatTiles>
            )}

            <div className={styles.layout}>
              <div className={styles.mainCol}>
                <WindowNotice d={d} />
                {active && p.registrationWindow && <RegWindowNotice window={p.registrationWindow} reason={p.registrationWindow.reason} />}

                {/* What needs them now — most urgent first. */}
                {p.status !== 'NOT_INTERESTED' && (
                  <section className={styles.block} aria-label="What needs you">
                    <h2 className={styles.blockHead}><Icon name="sparkle" size={14} />What needs you{s && s.actions.length > 0 && <span className={styles.count}>{s.actions.length}</span>}</h2>
                    {!s ? (
                      <div className={styles.loadingRow}><Skeleton h={12} w="55%" /></div>
                    ) : s.actions.length ? (
                      <div className={styles.list}>
                        {s.actions.map((a, i) => (
                          <Link key={a.key} href={a.href} className={cx(styles.action, styles[ACTION_EDGE[a.tone] ?? 'edgeNeutral'])} style={{ animationDelay: `${i * 50}ms` }}>
                            <span className={cx(styles.actionIcon, styles[`icon${a.tone}`])}><Icon name={a.tone === 'danger' ? 'warn' : a.tone === 'warn' ? 'mail' : a.key.startsWith('round') ? 'calendar' : 'file'} size={14} /></span>
                            <span className={styles.actionText}>
                              <b>{a.title}</b>
                              <small>{a.detail}</small>
                            </span>
                            <span className={styles.actionCta}>{a.cta}<Icon name="chevRight" size={12} /></span>
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <p className={styles.allClear}><Icon name="check" size={14} />You’re all caught up — nothing needs you right now.</p>
                    )}
                  </section>
                )}

                {/* Registration: completion, review, documents, window — and the way in. */}
                {active && (
                  <section className={styles.block} aria-label="Your registration">
                    <h2 className={styles.blockHead}><Icon name="file" size={14} />Your registration</h2>
                    <div className={styles.reg}>
                      <span className={styles.ring} role="img" aria-label={`${pct}% complete`}>
                        <svg viewBox="0 0 72 72" aria-hidden="true">
                          <circle cx="36" cy="36" r="30" className={styles.ringTrack} />
                          <circle cx="36" cy="36" r="30" className={styles.ringFill} strokeDasharray={`${(pct / 100) * RING} ${RING}`} />
                        </svg>
                        <b>{pct}%</b>
                      </span>
                      <dl className={styles.regFacts}>
                        <div>
                          <dt>Status</dt>
                          <dd>{reg ? reg.reviewLabel : p.registration ? (p.registration.confirmedAt ? 'Submitted' : 'Draft') : 'Not started'}</dd>
                        </div>
                        <div>
                          <dt>Filled in</dt>
                          <dd>{completion ? `${completion.done} of ${completion.total} items` : '—'}</dd>
                        </div>
                        <div>
                          <dt>Documents</dt>
                          <dd>
                            {reg?.documents.total ? (
                              <span className={styles.docs}>
                                <span className={styles.docOk}>{reg.documents.approved} approved</span>
                                {reg.documents.pending > 0 && <span className={styles.docWait}>{reg.documents.pending} in review</span>}
                                {reg.documents.rejected > 0 && <span className={styles.docBad}>{reg.documents.rejected} to replace</span>}
                              </span>
                            ) : (
                              'None uploaded yet'
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Resume</dt>
                          <dd>
                            {p.registration?.hasResume ? (
                              <button type="button" className={styles.linkButton} onClick={() => resume.mutate()}>{p.registration.resumeName ?? 'resume.pdf'}<Icon name="external" size={11} /></button>
                            ) : (
                              'Not uploaded'
                            )}
                          </dd>
                        </div>
                        {p.registrationWindow && p.registrationWindow.state !== 'NONE' && (
                          <div className={styles.factWide}>
                            <dt>Registration window</dt>
                            <dd>
                              <Status tone={p.registrationWindow.state === 'OPEN' ? 'ok' : p.registrationWindow.state === 'SCHEDULED' ? 'progress' : 'neutral'}>{p.registrationWindow.label}</Status>
                              <span className={styles.window}>{fmt.dayTime(p.registrationWindow.opensAt)} → {fmt.dayTime(p.registrationWindow.closesAt)}</span>
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>
                    {reg && reg.rejected.length > 0 && (
                      <ul className={styles.rejected}>
                        {reg.rejected.map((x) => (
                          <li key={x.label}><Icon name="warn" size={12} /><b>{x.label}</b>{x.remarks && <span> — {x.remarks}</span>}</li>
                        ))}
                      </ul>
                    )}
                    <div className={styles.regActions}>
                      {p.status === 'INTERESTED' &&
                        (canChange ? (
                          <ButtonLink href="/me/placement/register" variant="primary" iconRight="chevRight">{p.registration ? 'Continue registration' : 'Start registration'}</ButtonLink>
                        ) : (
                          <>
                            {opensAt && <Button variant="primary" disabled title="The placement cell opens registration at this time">{p.registration ? 'Continue registration' : 'Start registration'} · opens {fmt.dayTime(opensAt)}</Button>}
                            {p.registration && <ButtonLink href="/me/placement/register">View registration</ButtonLink>}
                          </>
                        ))}
                      {registered && (
                        <>
                          {canChange ? (
                            <ButtonLink href="/me/placement/register?edit=1" variant="primary" icon="edit">Edit registration</ButtonLink>
                          ) : (
                            opensAt && <Button variant="primary" icon="edit" disabled title="The placement cell opens registration at this time">Edit registration · opens {fmt.dayTime(opensAt)}</Button>
                          )}
                          <ButtonLink href="/me/placement/register" icon="eye">View registration</ButtonLink>
                        </>
                      )}
                    </div>
                    {registered && <p className={styles.hint}>While registration is open you can add a new semester, certificate or project. New marks or files go to your department for a quick review; skills, projects and links update straight away.</p>}
                  </section>
                )}

                {/* Academics, from the registration. */}
                {active && s?.academics && (
                  <section className={styles.block} aria-label="Academics">
                    <h2 className={styles.blockHead}><Icon name="chart" size={14} />Academics</h2>
                    <div className={styles.figures}>
                      <Figure label="CGPA" value={s.academics.overallCgpa?.toFixed(2)} unit={`/ ${s.academics.gpaScale}`} />
                      <Figure label="10th / SSLC" value={s.academics.sslcPct?.toFixed(1)} unit="%" />
                      <Figure label="12th / HSSLC" value={s.academics.hslcPct?.toFixed(1)} unit="%" />
                      <Figure label="Arrears" value={s.academics.arrears.known ? String(s.academics.arrears.current) : undefined} unit={s.academics.arrears.known && s.academics.arrears.history ? `${s.academics.arrears.history} in history` : 'current'} warn={s.academics.arrears.current > 0} />
                    </div>
                  </section>
                )}

                {/* Coding analytics, from the usernames in their registration. */}
                {active && <MyCodingCard canEdit={canChange} />}

                {/* Upcoming drives for their department. */}
                {d.drives.length > 0 && (
                  <section className={styles.block} aria-label="Upcoming drives">
                    <h2 className={styles.blockHead}>
                      <Icon name="bag" size={14} />Upcoming drives
                      <Link href="/placement/drives" className={styles.headLink}>All drives<Icon name="chevRight" size={12} /></Link>
                    </h2>
                    <div className={styles.list}>
                      {d.drives.map((x, i) => (
                        <Link key={x.id} href={`/me/placement/drives/${x.id}`} className={styles.drive} style={{ animationDelay: `${i * 50}ms` }}>
                          <span className={styles.driveDate} aria-hidden="true">
                            <b>{Number(x.date.slice(8, 10))}</b>
                            <small>{fmt.day(x.date).replace(/^\d+\s*/, '')}</small>
                          </span>
                          <span className={styles.driveText}>
                            <b>{x.company}</b>
                            <small>{relDay(x.date, today)}</small>
                          </span>
                          <span className={styles.driveState}>{x.status === 'DRAFT' && x.opensAt ? `Opens ${fmt.day(x.opensAt)}` : p.status === 'NOT_INTERESTED' ? 'View only' : p.status === 'APPROVED' ? 'Open to you' : 'After approval'}</span>
                          <Icon name="chevRight" size={14} className={styles.chev} />
                        </Link>
                      ))}
                    </div>
                  </section>
                )}
              </div>

              <aside className={styles.aside} aria-label="Your decision and history">
                <section className={styles.panel}>
                  <h3 className={styles.panelHead}><Icon name="check" size={14} />Your decision</h3>
                  <div className={styles.decision}>
                    <Status color={STATUS_COLOR[p.status]}>{p.label}</Status>
                    <span>{p.respondedAt ? `Responded ${fmt.day(p.respondedAt)}${p.source ? ` · ${p.source.toLowerCase()}` : ''}` : 'You haven’t answered yet'}</span>
                    {p.reason && <span className={styles.reason}>Reason: {p.reason}{p.note ? ` — ${p.note}` : ''}</span>}
                  </div>
                  {p.pendingRequest && (
                    <p className={styles.request}><Icon name="history" size={12} />Asked to change to {p.pendingRequest.to === 'INTERESTED' ? 'Interested' : 'Not interested'} on {fmt.day(p.pendingRequest.at)} — waiting for the Placement Officer</p>
                  )}
                  <Link href="/me/profile" className={styles.panelLink}>Change preference<Icon name="chevRight" size={12} /></Link>
                </section>

                {d.season && <SeasonWindow season={d.season} now={me?.now} />}

                <section className={styles.panel}>
                  <h3 className={styles.panelHead}><Icon name="history" size={14} />History</h3>
                  {p.history.length ? (
                    <ol className={styles.history}>
                      {p.history.slice(0, 8).map((h, i) => (
                        <li key={h.id} className={cx(i === 0 && styles.historyNow)} style={{ animationDelay: `${150 + i * 50}ms` }}>
                          <i aria-hidden="true" />
                          <span><b>{h.label}</b><small>{h.meta}</small></span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className={styles.panelEmpty}>Nothing yet.</p>
                  )}
                </section>

                {d.stillActive.length > 0 && (
                  <section className={styles.panel}>
                    <h3 className={styles.panelHead}><Icon name="sparkle" size={14} />Your other modules</h3>
                    <p className={styles.panelEmpty}>They keep working whatever you decide about placements.</p>
                    <div className={styles.modules}>
                      {d.stillActive.map((m) => (
                        <span key={m.key} className={styles.module}><i style={{ background: m.color }} />{m.name}</span>
                      ))}
                    </div>
                  </section>
                )}
              </aside>
            </div>
            {p.status === 'NOT_INTERESTED' && <Notice tone="info">Drives are view-only while you’re not taking part. Change your preference to register and apply.</Notice>}
          </>
        )}
      </div>
      <StudentTabBar />
    </div>
  );
}

/** One academic figure: a number with its unit, or a dash. */
function Figure({ label, value, unit, warn }: { label: string; value?: string; unit?: string; warn?: boolean }) {
  return (
    <div className={styles.figure}>
      <span>{label}</span>
      <b className={cx(warn && styles.figureWarn)}>{value ?? '—'}{value && unit && <small>{unit}</small>}</b>
    </div>
  );
}

/** The season's response window: dates, how far through it is, and how long is left. */
function SeasonWindow({ season, now }: { season: { name: string; opensAt: string; closesAt: string; open: boolean }; now?: string }) {
  const t = now ? new Date(now).getTime() : Date.now();
  const from = new Date(season.opensAt).getTime();
  const to = new Date(season.closesAt).getTime();
  const progress = Math.min(1, Math.max(0, (t - from) / Math.max(1, to - from)));
  const left = Math.max(0, Math.ceil((to - t) / 86_400_000));
  return (
    <section className={styles.panel}>
      <h3 className={styles.panelHead}><Icon name="calendar" size={14} />Response window</h3>
      <div className={styles.season}>
        <span className={styles.seasonTop}>
          <span>{fmt.day(season.opensAt)} → {fmt.day(season.closesAt)}</span>
          <b className={cx(season.open && left <= 7 && styles.soon)}>{season.open ? `${left} day${left === 1 ? '' : 's'} left` : 'Closed'}</b>
        </span>
        <span className={styles.seasonTrack}><span style={{ width: `${progress * 100}%` }} /></span>
        <small>{season.open ? 'You can change your decision freely until it closes.' : 'Changes now go to the Placement Officer as a request.'}</small>
      </div>
    </section>
  );
}
