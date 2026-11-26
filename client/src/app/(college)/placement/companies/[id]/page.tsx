'use client';

/** One company: profile hero, outcomes, its drives, the students it placed, contact persons and address. */
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Button, ButtonLink, Dialog, EmptyState, ErrorState, Skeleton, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { CompanyDrawer, CompanyLogo } from '@/components/placement/companies/CompanyDrawer';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { addressOf, type CompanyContact, type CompanyDetail } from '@/lib/placementCompanies';
import { DRIVE_STATUS_LABEL, type DriveStatus } from '@/lib/placementDrives';
import { useCountUp } from '@/lib/useCountUp';
import styles from './company.module.css';
import { pageZoom } from '@/lib/zoom';

type Tone = 'orange' | 'indigo' | 'cyan' | 'teal' | 'amber';
const pillTone: Record<DriveStatus, string> = { UPCOMING: styles.pillUpcoming!, ONGOING: styles.pillOngoing!, COMPLETED: styles.pillCompleted! };
const initialsOf = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pctOf = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : 0);
const stagger = (i: number): CSSProperties => ({ animationDelay: `${i * 60}ms` });

/** Tracks the cursor so the card's light and border glow follow it. */
function trackSpot(event: MouseEvent<HTMLElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  const z = pageZoom(event.currentTarget);
  event.currentTarget.style.setProperty('--mx', `${(event.clientX - box.left) / z}px`);
  event.currentTarget.style.setProperty('--my', `${(event.clientY - box.top) / z}px`);
}

function Stat({ label, icon, tone, value, accent, index, children }: { label: string; icon: IconName; tone: Tone; value: number; accent?: boolean; index: number; children: ReactNode }) {
  const shown = useCountUp(value);
  return (
    <div className={cx(styles.stat, styles.spot, styles[tone], styles.rise)} style={stagger(index + 1)} onMouseMove={trackSpot}>
      <div className={styles.statHead}>
        <span className={styles.toneIcon}><Icon name={icon} size={14} /></span>
        {label}
      </div>
      <strong className={cx(styles.statValue, accent && styles.statAccent)}>{fmt.int(shown)}</strong>
      <span className={styles.statHint}>{children}</span>
    </div>
  );
}

function Card({ title, icon, tone, count, action, index, children, flush }: { title: string; icon: IconName; tone: Tone; count?: number; action?: ReactNode; index: number; children: ReactNode; flush?: boolean }) {
  return (
    <section className={cx(styles.card, styles[tone], styles.rise)} style={stagger(index)}>
      <div className={styles.cardHead}>
        <span className={styles.toneIcon}><Icon name={icon} size={13} /></span>
        <h2>{title}</h2>
        {count !== undefined && <span className={styles.count}>{fmt.int(count)}</span>}
        {action && <span className={styles.cardAction}>{action}</span>}
      </div>
      {flush ? children : <div className={styles.cardBody}>{children}</div>}
    </section>
  );
}

function Reach({ kind, value, tag, onCopy }: { kind: 'mail' | 'phone'; value: string; tag?: string; onCopy: (value: string, what: string) => void }) {
  const href = kind === 'mail' ? `mailto:${value}` : `tel:${value.replace(/[^\d+]/g, '')}`;
  return (
    <div className={styles.reach}>
      <Icon name={kind} size={13} />
      <a href={href} title={value}>{value}</a>
      {tag && <span className={styles.reachTag}>{tag}</span>}
      <button type="button" className={styles.copy} aria-label={`Copy ${value}`} title="Copy" onClick={() => onCopy(value, kind === 'mail' ? 'Email' : 'Phone number')}>
        <Icon name="file" size={12} />
      </button>
    </div>
  );
}

function ContactCard({ person, onCopy }: { person: CompanyContact; onCopy: (value: string, what: string) => void }) {
  return (
    <div className={cx(styles.contactCard, person.isPrimary && styles.primaryCard)}>
      <div className={styles.contactInner}>
        <div className={styles.contactTop}>
          <span className={styles.contactAvatar} aria-hidden="true">{initialsOf(person.name) || '?'}</span>
          <div className={styles.contactName}>
            <b>{person.name}</b>
            <span>{person.designation || 'Contact person'}</span>
          </div>
          {person.isPrimary && <span className={styles.badge}><Icon name="check" size={10} strokeWidth={2.6} />Primary</span>}
        </div>
        <div className={styles.reachList}>
          {person.primaryEmail && <Reach kind="mail" value={person.primaryEmail} onCopy={onCopy} />}
          {person.primaryPhone && <Reach kind="phone" value={person.primaryPhone} onCopy={onCopy} />}
          {person.secondaryEmail && <Reach kind="mail" value={person.secondaryEmail} tag="Alt" onCopy={onCopy} />}
          {person.secondaryPhone && <Reach kind="phone" value={person.secondaryPhone} tag="Alt" onCopy={onCopy} />}
        </div>
      </div>
    </div>
  );
}

function LoadingProfile() {
  return (
    <div className={styles.page}>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, { label: 'Companies', href: '/placement/companies' }, '…']} />
      <div className={styles.content} aria-busy="true" aria-label="Loading company">
        <Skeleton h={148} className={styles.skeletonHero} />
        <div className={styles.skeletonStats}>
          {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={96} className="rounded-12!" />)}
        </div>
        <div className={styles.grid}>
          <Skeleton h={260} className="rounded-14!" />
          <Skeleton h={260} className="rounded-14!" />
        </div>
      </div>
    </div>
  );
}

export default function CompanyPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['placement', 'companies', 'detail', id], queryFn: () => api.get<CompanyDetail>(`/placement/companies/${id}`) });
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const del = useMutation({
    mutationFn: () => api.del(`/placement/companies/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['placement', 'companies'] });
      toast({ message: 'Company deleted' });
      router.push('/placement/companies');
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const copy = (value: string, what: string) => {
    navigator.clipboard.writeText(value).then(
      () => toast({ message: `${what} copied` }),
      () => toast({ message: `Couldn’t copy — ${value}`, tone: 'error' }),
    );
  };
  const c = q.data;
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!c) return <LoadingProfile />;
  const address = addressOf(c);
  const s = c.stats;
  const website = c.website.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const location = [c.city, c.state].filter(Boolean).join(', ');
  const live = c.drives.filter((x) => x.status !== 'COMPLETED').length;
  const funnel: Array<{ label: string; value: number; tone: Tone }> = [
    { label: 'Invited', value: s.invited, tone: 'indigo' },
    { label: 'Attended', value: s.attended, tone: 'cyan' },
    { label: 'Placed', value: s.placed, tone: 'teal' },
    { label: 'Offers', value: s.offers, tone: 'amber' },
  ];

  return (
    <div className={styles.page}>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, { label: 'Companies', href: '/placement/companies' }, c.name]} />
      <div className={styles.content}>
        <header className={cx(styles.hero, styles.rise)}>
          <span className={styles.heroDots} aria-hidden="true" />
          <span className={styles.heroGlow} aria-hidden="true" />
          <span className={styles.heroGlowAlt} aria-hidden="true" />
          <span className={styles.heroBeam} aria-hidden="true" />
          <div className={styles.heroRow}>
            <span className={styles.logoRing}>
              <span className={styles.logoInner}><CompanyLogo name={c.name} url={c.logoUrl} size={68} /></span>
            </span>
            <div className={styles.heroInfo}>
              <span className={styles.eyebrow}><span className={styles.eyebrowDot} />Recruiting partner</span>
              <h1 className={styles.name} title={c.name}>{c.name}</h1>
              <div className={styles.chips}>
                {c.industries.map((industry) => <span key={industry} className={cx(styles.chip, styles.industryChip)}>{industry}</span>)}
                {website && (
                  <a href={c.website} target="_blank" rel="noreferrer" className={styles.chip}>
                    <Icon name="globe" size={12} />{website}<Icon name="external" size={10} />
                  </a>
                )}
                {location && <span className={styles.chip}><Icon name="pin" size={12} />{location}</span>}
                <span className={styles.chip}><Icon name="calendar" size={12} />Added {fmt.date(c.createdAt)}</span>
              </div>
            </div>
            <div className={styles.heroActions}>
              {c.can.delete && <Button size="icon" variant="default" icon="trash" aria-label="Delete company" title="Delete company" onClick={() => setConfirm(true)} className={cx('h-8! w-8!', styles.iconDanger)} />}
              {c.can.edit && <Button icon="edit" onClick={() => setEditing(true)}>Edit</Button>}
              {c.can.addDrive && (
                <ButtonLink variant="primary" icon="plus" href={`/placement/drives/new?company=${c.id}`} className={styles.shimmer}>
                  Add drive
                </ButtonLink>
              )}
            </div>
          </div>
        </header>

        <section className={styles.stats} aria-label="Outcomes">
          <Stat index={0} label="Drives held" icon="bag" tone="orange" value={s.drives}>{live ? <><b>{fmt.int(live)}</b> upcoming or ongoing</> : 'None scheduled'}</Stat>
          <Stat index={1} label="Students invited" icon="person" tone="indigo" value={s.invited}>Across all drives</Stat>
          <Stat index={2} label="Attended" icon="check" tone="cyan" value={s.attended}>{s.invited ? <><b>{fmt.pct(pctOf(s.attended, s.invited))}</b> of invited</> : 'No invites yet'}</Stat>
          <Stat index={3} label="Students placed" icon="sparkle" tone="teal" value={s.placed} accent>{s.attended ? <><b>{fmt.pct(pctOf(s.placed, s.attended))}</b> of attendees</> : 'No attendees yet'}</Stat>
          <Stat index={4} label="Offers" icon="file" tone="amber" value={s.offers}>{s.placed ? <><b>{(s.offers / s.placed).toFixed(1)}</b> per placed student</> : 'No offers yet'}</Stat>
        </section>

        <div className={styles.grid}>
          <div className={styles.col}>
            <Card index={3} title="About" icon="info" tone="orange">
              {c.about ? (
                <p className={styles.about}>{c.about}</p>
              ) : (
                <p className={styles.muted}>
                  No description yet.{' '}
                  {c.can.edit && <button type="button" className={styles.linkButton} onClick={() => setEditing(true)}>Add one</button>}
                </p>
              )}
            </Card>

            <Card
              index={4}
              title="Recruitment drives"
              icon="bag"
              tone="orange"
              count={c.drives.length}
              flush
              action={c.can.addDrive ? <ButtonLink size="sm" icon="plus" href={`/placement/drives/new?company=${c.id}`}>New drive</ButtonLink> : undefined}
            >
              {c.drives.length ? (
                <div className={styles.driveList}>
                  {c.drives.map((x) => {
                    const [day, month] = fmt.day(x.heldFrom).split(' ');
                    return (
                      <Link key={x.id} href={`/placement/drives/${x.id}`} className={cx(styles.drive, styles.spot, styles.orange)} onMouseMove={trackSpot}>
                        <span className={styles.dateTile} aria-hidden="true"><b>{day}</b><span>{month}</span></span>
                        <span className={styles.driveMain}>
                          <span className={styles.driveTitle}>
                            <span>{x.role || 'Drive'}</span>
                            <span className={cx(styles.pill, pillTone[x.status])}><span className={styles.pillDot} />{DRIVE_STATUS_LABEL[x.status]}</span>
                          </span>
                          <span className={styles.driveMeta}>
                            <span className={styles.code}>{x.code}</span>
                            {[x.type, x.mode, x.duration].filter(Boolean).map((part) => ` · ${part}`).join('')}
                          </span>
                        </span>
                        <span className={styles.driveStats}>
                          <span className={styles.driveStat}><b>{fmt.int(x.invited)}</b><span>Invited</span></span>
                          <span className={styles.driveStat}><b>{fmt.int(x.attended)}</b><span>Attended</span></span>
                          <span className={cx(styles.driveStat, styles.driveStatAccent)}><b>{fmt.int(x.selected)}</b><span>Selected</span></span>
                        </span>
                        <Icon name="chevRight" size={15} className={styles.chev} />
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <EmptyState title="No drives yet" compact>Create this company’s first recruitment drive.</EmptyState>
              )}
            </Card>

            <Card index={5} title="Students placed" icon="sparkle" tone="teal" count={c.placed.length} flush>
              {c.placed.length ? (
                <div className={styles.tableScroll}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">Student</th>
                        <th scope="col">Degree · Department</th>
                        <th scope="col">Batch</th>
                        <th scope="col">Role</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.placed.map((p) => (
                        <tr key={`${p.userId}-${p.driveId}`}>
                          <td>
                            <div className={styles.student}>
                              <span className={styles.studentAvatar} aria-hidden="true">{initialsOf(p.name)}</span>
                              <span className={styles.studentName}>
                                <Link href={`/placement/registrations/${p.userId}`}>{p.name}</Link>
                                <span>{p.roll || '—'}</span>
                              </span>
                            </div>
                          </td>
                          <td>{[p.degree, p.department, p.section].filter(Boolean).join(' · ')}</td>
                          <td className="mono">{p.batch}</td>
                          <td>
                            <div className="flex flex-col">
                              <span>{p.role || 'Drive'}</span>
                              <span className={styles.small}>{p.date}</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className={styles.cardBody}><p className={styles.muted}>No final selections yet.</p></div>
              )}
            </Card>

            <Card index={6} title="Address" icon="pin" tone="orange">
              {address ? (
                <div className={styles.address}>
                  <span className={styles.pinTile}><Icon name="pin" size={15} /></span>
                  <p className={styles.addressText}>{address}</p>
                </div>
              ) : (
                <p className={styles.muted}>No address added.</p>
              )}
            </Card>
          </div>

          <div className={styles.col}>
            <Card index={3} title="Recruitment funnel" icon="filter" tone="indigo">
              {s.invited ? (
                <div className={styles.funnel}>
                  {funnel.map((step, i) => (
                    <div key={step.label} className={cx(styles.funnelRow, styles[step.tone])}>
                      <div className={styles.funnelLabel}>
                        {step.label}
                        <b>{fmt.int(step.value)}</b>
                        <span>{fmt.pct(pctOf(step.value, s.invited))}</span>
                      </div>
                      <div className={styles.track}>
                        {step.value > 0 && <div className={styles.fill} style={{ width: `${pctOf(step.value, s.invited) * 100}%`, animationDelay: `${200 + i * 120}ms` }} />}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={styles.muted}>The funnel fills in once students are invited to a drive.</p>
              )}
            </Card>

            <Card
              index={4}
              title="Contact persons"
              icon="user"
              tone="teal"
              count={c.contacts.length}
              action={c.can.edit ? <Button size="sm" icon={c.contacts.length ? 'edit' : 'plus'} onClick={() => setEditing(true)}>{c.contacts.length ? 'Manage' : 'Add'}</Button> : undefined}
            >
              {c.contacts.length ? (
                <div className={styles.contacts}>
                  {[...c.contacts].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((p) => <ContactCard key={p.uid} person={p} onCopy={copy} />)}
                </div>
              ) : (
                <p className={styles.muted}>No contact persons yet.</p>
              )}
            </Card>
          </div>
        </div>
      </div>

      <CompanyDrawer open={editing} onClose={() => setEditing(false)} initial={c} onSaved={(r) => qc.setQueryData(['placement', 'companies', 'detail', id], r)} />
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Delete ${c.name}?`}
        description="The company, its contacts and logo are removed. This can’t be undone."
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="danger" icon="trash" loading={del.isPending} onClick={() => del.mutate()}>
              Delete company
            </Button>
          </>
        }
      />
    </div>
  );
}
