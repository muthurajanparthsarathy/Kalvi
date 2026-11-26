'use client';

/**
 * Student home — Placement overview: where they stand, what needs them now, their drives (with inline
 * Accept / Decline), schedule, registration, academics and recent placement messages.
 * Other modules (LMS …) add their own sections to the home page later.
 */
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Button, ButtonLink, SkeletonLines, Status, STATUS_COLORS, useToast } from '@/components/ui';
import { Tracker } from '@/components/placement/Tracker';
import { CompletionMeter, timeLeft } from '@/components/placement/hub/RegWindow';
import { MY_PLACEMENT } from '@/components/placement/student';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { PStatus } from '@/lib/placement';
import { REVIEW_TONE, WINDOW_TONE, type Completion, type RegWindow, type ReviewStatus } from '@/lib/placementHub';
import { useMe } from '@/lib/session';

type Tone = keyof typeof STATUS_COLORS;
type RoundState = 'SELECTED' | 'NOT_SELECTED' | 'CURRENT' | 'LATER' | 'NONE';
type Schedule = { date: string; startTime: string; endTime: string; mode: string; venue: string; link: string; instructions: string };
type Drive = {
  id: string;
  company: string;
  role: string | null;
  mode: string | null;
  type: string | null;
  location: string | null;
  heldFrom: string;
  duration: string;
  status: 'UPCOMING' | 'ONGOING' | 'COMPLETED';
  response: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  staffStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  staffReason: string | null;
  canRespond: boolean;
  stage: string;
  stageLabel: string;
  stageTone: Tone;
  rounds: Array<{ no: number; name: string; duration: string; state: RoundState; schedule: Schedule | null }>;
  /** Final selected — when the last round's result was published. */
  selectedOn: string | null;
  roundsCleared: number;
};
export type StudentDashboard = {
  season: { name: string } | null;
  participation: { status: PStatus; label: string; step: number } | null;
  canRespond: boolean;
  stats: { invited: number; awaiting: number; accepted: number; approved: number; inProgress: number; selected: number; notSelected: number };
  /** Every company that selected the student (all rounds cleared). */
  selected: Drive[];
  actions: Array<{ key: string; tone: Tone; title: string; detail: string; href: string; cta: string }>;
  drives: Drive[];
  upcoming: Array<{ driveId: string; company: string; title: string; date: string; startTime: string; endTime: string; mode: string; venue: string; link: string; instructions: string }>;
  registration: null | {
    state: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED';
    reviewStatus: ReviewStatus;
    reviewLabel: string;
    reviewNote: string | null;
    submittedAt: string | null;
    completion: Completion;
    window: RegWindow & { open: boolean; reason: string | null };
    documents: { total: number; approved: number; pending: number; rejected: number };
    rejected: Array<{ label: string; remarks: string | null }>;
    hasResume: boolean;
  };
  academics: null | { overallCgpa: number | null; ugCgpa: number | null; pgCgpa: number | null; diplomaCgpa: number | null; sslcPct: number | null; hslcPct: number | null; arrears: { known: boolean; current: number; history: number }; gpaScale: number };
  otherDrives: Array<{ id: string; company: string; role: string | null; duration: string; heldFrom: string; status: string }>;
  activity: Array<{ id: string; title: string; body: string | null; href: string | null; at: string; read: boolean }>;
};

export const DASHBOARD_KEY = ['placement', 'me', 'dashboard'] as const;

/** "14:30" → "2:30 PM" */
const t12 = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayParts = (iso: string) => {
  const [, m, d] = iso.split('-').map(Number);
  return { day: String(d), mon: MON[(m ?? 1) - 1]! };
};

function Card({ title, icon, action, children, className }: { title: string; icon?: Parameters<typeof Icon>[0]['name']; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('flex flex-col gap-3 rounded-[16px] bg-white p-[18px] shadow-[0_1px_2px_rgba(23,24,27,.04)]', className)}>
      <div className="flex items-center gap-2">
        {icon && <Icon name={icon} size={15} className="text-ink-3" />}
        <h2 className="text-14 font-semibold">{title}</h2>
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, note, tone, href }: { label: string; value: number; note?: string; tone?: Tone; href: string }) {
  return (
    <Link href={href} className="flex flex-col gap-0.5 rounded-[14px] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(23,24,27,.04)] transition-colors hover:bg-subtle">
      <span className="flex items-center gap-1.5 text-12 text-ink-3">
        {tone && <i className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLORS[tone] }} aria-hidden />}
        {label}
      </span>
      <b className="num text-24 font-semibold tracking-[-.01em]" style={tone && value ? { color: STATUS_COLORS[tone] } : undefined}>
        {value}
      </b>
      {note && <span className="truncate text-11 text-ink-4">{note}</span>}
    </Link>
  );
}

function RoundDots({ rounds }: { rounds: Drive['rounds'] }) {
  if (!rounds.length) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {rounds.map((r) => (
        <span
          key={r.no}
          title={`Round ${r.no} · ${r.name}`}
          className={cx(
            'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-11',
            r.state === 'SELECTED' ? 'border-ok/30 bg-[#E9F4EE] text-ok' : r.state === 'NOT_SELECTED' ? 'border-danger/30 bg-danger-wash text-danger' : r.state === 'CURRENT' ? 'border-accent bg-white font-medium text-accent' : 'border-line bg-subtle text-ink-4',
          )}
        >
          {r.state === 'SELECTED' ? <Icon name="check" size={10} strokeWidth={3} /> : r.state === 'NOT_SELECTED' ? <Icon name="x" size={10} strokeWidth={3} /> : <b className="font-mono">{r.no}</b>}
          <span className="max-w-[110px] truncate">{r.name}</span>
        </span>
      ))}
    </span>
  );
}

function DriveRow({ d, onRespond, busy }: { d: Drive; onRespond: (id: string, r: 'ACCEPTED' | 'DECLINED') => void; busy: boolean }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line-soft py-3 last:border-b-0">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-10 bg-m-placement text-14 font-semibold text-white">{d.company.slice(0, 1).toUpperCase()}</span>
        <div className="flex min-w-0 flex-1 flex-col">
          <Link href={`/me/placement/drives/${d.id}`} className="truncate font-semibold hover:underline">
            {d.company}
          </Link>
          <span className="truncate text-12 text-ink-3">{[d.role, d.type, d.duration, d.location].filter(Boolean).join(' · ')}</span>
        </div>
        <Status tone={d.stageTone} className="shrink-0 text-12">
          {d.stageLabel}
        </Status>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-12">
        <RoundDots rounds={d.rounds} />
        {d.staffReason && <span className="text-12 text-ink-3">Reason: {d.staffReason}</span>}
        <span className="flex-1" />
        {d.canRespond && d.response !== 'ACCEPTED' && (
          <Button size="sm" variant="primary" icon="check" disabled={busy} onClick={() => onRespond(d.id, 'ACCEPTED')}>
            Accept
          </Button>
        )}
        {d.canRespond && d.response !== 'DECLINED' && (
          <Button size="sm" variant="danger" icon="x" disabled={busy} onClick={() => onRespond(d.id, 'DECLINED')}>
            Decline
          </Button>
        )}
        <ButtonLink size="sm" variant="ghost" href={`/me/placement/drives/${d.id}`} iconRight="chevRight">
          View
        </ButtonLink>
      </div>
    </div>
  );
}

/** The companies that selected the student — every round cleared. */
export function SelectedCard({ drives }: { drives: Array<Pick<Drive, 'id' | 'company' | 'role' | 'type' | 'mode' | 'location' | 'duration' | 'selectedOn' | 'roundsCleared'>> }) {
  return (
    <section className="flex flex-col gap-3 rounded-[16px] border border-ok/25 bg-[#F1F8F3] p-[18px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-ok text-white">
          <Icon name="check" size={14} strokeWidth={3} />
        </span>
        <h2 className="text-15 font-semibold">
          Selected by {drives.length} compan{drives.length === 1 ? 'y' : 'ies'}
        </h2>
        <span className="text-12 text-ink-3">You cleared every round of {drives.length === 1 ? 'this drive' : 'these drives'}.</span>
        <ButtonLink href="/placement/drives?tab=selected" size="sm" variant="ghost" iconRight="chevRight" className="ml-auto">
          View all
        </ButtonLink>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {drives.map((x) => (
          <Link key={x.id} href={`/me/placement/drives/${x.id}`} className="flex items-start gap-3 rounded-[14px] bg-white p-3.5 shadow-[0_1px_2px_rgba(23,24,27,.05)] transition-shadow hover:shadow-[0_2px_8px_rgba(23,24,27,.08)]">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-10 bg-ok text-15 font-semibold text-white">{x.company.slice(0, 1).toUpperCase()}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <b className="truncate font-semibold">{x.company}</b>
              <span className="truncate text-12 text-ink-2">{[x.role, x.type].filter(Boolean).join(' · ') || 'Final selection'}</span>
              <span className="truncate text-11 text-ink-3">{[x.location, x.duration].filter(Boolean).join(' · ')}</span>
              <span className="mt-1 inline-flex items-center gap-1 text-11 font-medium text-ok">
                <Icon name="check" size={10} strokeWidth={3} />
                {x.roundsCleared} round{x.roundsCleared === 1 ? '' : 's'} cleared{x.selectedOn ? ` · selected ${fmt.day(x.selectedOn)}` : ''}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

const ACTION_ICON: Record<Tone, Parameters<typeof Icon>[0]['name']> = { danger: 'warn', warn: 'mail', progress: 'calendar', ok: 'check', neutral: 'info' };

export function PlacementDashboard({ engaged }: { engaged: boolean }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: DASHBOARD_KEY, queryFn: () => api.get<StudentDashboard>('/placement/me/dashboard'), retry: false, refetchInterval: 60_000 });
  const respond = useMutation({
    mutationFn: (v: { id: string; response: 'ACCEPTED' | 'DECLINED' }) => api.post(`/placement/me/drives/${v.id}/respond`, { response: v.response }),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: DASHBOARD_KEY });
      void qc.invalidateQueries({ queryKey: ['placement', 'me', 'drives'] });
      void qc.invalidateQueries({ queryKey: MY_PLACEMENT });
      toast({ message: v.response === 'ACCEPTED' ? 'Accepted — the placement cell approves participants next' : 'Declined' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const d = q.data;
  if (q.isLoading) return <SkeletonLines rows={8} />;
  if (!d) return null;
  const s = d.stats;
  const reg = d.registration;
  const ac = d.academics;

  // Opted out / not decided: only what they can still see.
  if (!engaged) {
    return d.otherDrives.length ? (
      <Card title="Drives at college · view only" icon="bag">
        {d.otherDrives.map((x) => (
          <Link key={x.id} href={`/me/placement/drives/${x.id}`} className="flex items-center gap-3 border-b border-line-soft py-2 text-13 last:border-b-0 hover:bg-subtle">
            <span className="mono w-[54px] text-ink-3">{fmt.dayPad(x.heldFrom)}</span>
            <span className="flex-1 font-medium">{x.company}</span>
            <span className="text-12 text-ink-3">{x.role}</span>
          </Link>
        ))}
      </Card>
    ) : null;
  }

  return (
    <div className="flex flex-col gap-[18px]">
      {/* Where I stand */}
      <section className="flex flex-col gap-4 rounded-[16px] bg-white p-[18px] shadow-[0_1px_2px_rgba(23,24,27,.04)]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-6 bg-m-placement text-white">
            <Icon name="bag" size={12} strokeWidth={2} />
          </span>
          <span className="text-14 font-semibold">Placement{d.season ? ` · season ${d.season.name}` : ''}</span>
          <ButtonLink href="/me/placement" size="sm" variant="ghost" iconRight="chevRight" className="ml-auto">
            My placement
          </ButtonLink>
        </div>
        {d.participation && <Tracker status={d.participation.status} />}
      </section>

      {/* Numbers */}
      <div className="grid grid-cols-6 gap-3 max-[1100px]:grid-cols-3 max-[520px]:grid-cols-2">
        <Tile label="Invitations" value={s.invited} note="drives you’re eligible for" href="/placement/drives" />
        <Tile label="Awaiting you" value={s.awaiting} note="accept or decline" tone="warn" href="/placement/drives" />
        <Tile label="Accepted" value={s.accepted} note="by you" tone="progress" href="/placement/drives" />
        <Tile label="Approved" value={s.approved} note="by the placement cell" tone="progress" href="/placement/drives" />
        <Tile label="In progress" value={s.inProgress} note="rounds under way" tone="progress" href="/placement/drives" />
        <Tile label="Selected" value={s.selected} note={s.notSelected ? `${s.notSelected} not selected` : 'final selections'} tone="ok" href="/placement/drives?tab=selected" />
      </div>

      {d.selected.length > 0 && <SelectedCard drives={d.selected} />}

      <div className="grid grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] items-start gap-[18px] max-[1000px]:grid-cols-1">
        <div className="flex flex-col gap-[18px]">
          <Card title="Needs your attention" icon="warn">
            {d.actions.length ? (
              <ul className="flex flex-col">
                {d.actions.map((a) => (
                  <li key={a.key} className="flex items-center gap-3 border-b border-line-soft py-2.5 last:border-b-0">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: `${STATUS_COLORS[a.tone]}1A`, color: STATUS_COLORS[a.tone] }}>
                      <Icon name={ACTION_ICON[a.tone]} size={14} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-13 font-medium">{a.title}</span>
                      <span className="truncate text-12 text-ink-3">{a.detail}</span>
                    </span>
                    <ButtonLink href={a.href} size="sm" variant={a.tone === 'danger' ? 'primary' : 'default'}>
                      {a.cta}
                    </ButtonLink>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-13 text-ink-3">
                <Icon name="check" size={14} className="text-ok" /> You’re all set — nothing needs you right now.
              </p>
            )}
          </Card>

          <Card title="My drives" icon="bag" action={<ButtonLink href="/placement/drives" size="sm" variant="ghost">All drives</ButtonLink>}>
            {d.drives.length ? (
              <div className="flex flex-col">
                {d.drives.map((x) => (
                  <DriveRow key={x.id} d={x} busy={respond.isPending} onRespond={(id, r) => respond.mutate({ id, response: r })} />
                ))}
                {!d.canRespond && d.drives.some((x) => x.stage === 'RESPOND') && <p className="pt-2 text-12 text-ink-3">Accepting drives isn’t enabled for your account — ask the placement cell.</p>}
              </div>
            ) : (
              <p className="text-13 text-ink-3">{d.participation?.status === 'APPROVED' ? 'No invitations yet — drives you’re eligible for will appear here and in your inbox.' : 'Invitations start once your registration is confirmed by the placement cell.'}</p>
            )}
          </Card>

          <Card title="Your schedule" icon="calendar">
            {d.upcoming.length ? (
              <ul className="flex flex-col">
                {d.upcoming.map((u) => {
                  const p = dayParts(u.date);
                  return (
                    <li key={`${u.driveId}-${u.title}`} className="flex items-center gap-3 border-b border-line-soft py-2.5 last:border-b-0">
                      <span className="flex w-11 shrink-0 flex-col items-center rounded-10 bg-subtle py-1 leading-tight">
                        <b className="num text-16">{p.day}</b>
                        <span className="text-11 text-ink-3">{p.mon}</span>
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <Link href={`/me/placement/drives/${u.driveId}`} className="truncate text-13 font-medium hover:underline">
                          {u.company} · {u.title}
                        </Link>
                        <span className="truncate text-12 text-ink-3">{[u.startTime && `${t12(u.startTime)}${u.endTime ? ` – ${t12(u.endTime)}` : ''}`, u.mode, u.venue || u.link].filter(Boolean).join(' · ')}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-13 text-ink-3">No rounds scheduled for you yet. Round dates and venues appear here once the placement cell schedules them.</p>
            )}
          </Card>

          {d.otherDrives.length > 0 && (
            <Card title="Other drives at college" icon="building">
              {d.otherDrives.map((x) => (
                <Link key={x.id} href={`/me/placement/drives/${x.id}`} className="flex items-center gap-3 border-b border-line-soft py-2 text-13 last:border-b-0 hover:bg-subtle">
                  <span className="mono w-[54px] text-ink-3">{fmt.dayPad(x.heldFrom)}</span>
                  <span className="flex-1 font-medium">{x.company}</span>
                  <span className="text-12 text-ink-3">{x.role ?? 'View only'}</span>
                </Link>
              ))}
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-[18px]">
          {reg && (
            <Card
              title="Registration"
              icon="file"
              action={<Status tone={reg.state === 'SUBMITTED' ? REVIEW_TONE[reg.reviewStatus] : 'neutral'}>{reg.state === 'SUBMITTED' ? reg.reviewLabel : reg.state === 'DRAFT' ? 'Draft' : 'Not started'}</Status>}
            >
              <CompletionMeter c={reg.completion} />
              <div className="flex items-start gap-2 rounded-10 bg-subtle px-3 py-2 text-12">
                <Status tone={WINDOW_TONE[reg.window.state]}>{reg.window.state === 'OPEN' ? 'Open' : reg.window.label}</Status>
                <span className="text-ink-3">
                  {reg.window.state === 'OPEN'
                    ? `until ${fmt.dayTime(reg.window.closesAt)}${me ? ` · ${timeLeft(reg.window.closesAt!, me.now)}` : ''}`
                    : reg.window.state === 'SCHEDULED'
                      ? `opens ${fmt.dayTime(reg.window.opensAt)}`
                      : reg.window.state === 'CLOSED'
                        ? `closed ${fmt.dayTime(reg.window.closesAt)}`
                        : 'the placement cell opens it for a set time'}
                </span>
              </div>
              {reg.documents.total > 0 && (
                <div className="grid grid-cols-3 gap-2 text-center">
                  {(
                    [
                      ['Approved', reg.documents.approved, 'ok'],
                      ['Pending', reg.documents.pending, 'warn'],
                      ['Rejected', reg.documents.rejected, 'danger'],
                    ] as const
                  ).map(([l, n, tone]) => (
                    <span key={l} className="flex flex-col rounded-10 border border-line-soft py-1.5">
                      <b className="num text-16" style={n ? { color: STATUS_COLORS[tone] } : undefined}>
                        {n}
                      </b>
                      <span className="text-11 text-ink-3">{l} documents</span>
                    </span>
                  ))}
                </div>
              )}
              {reg.rejected.length > 0 && (
                <ul className="flex flex-col gap-1 rounded-10 bg-danger-wash px-3 py-2 text-12 text-danger">
                  {reg.rejected.map((x) => (
                    <li key={x.label}>
                      <b className="font-medium">{x.label}</b>
                      {x.remarks ? ` — ${x.remarks}` : ''}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2">
                {reg.window.open ? (
                  <ButtonLink href={reg.state === 'SUBMITTED' && reg.reviewStatus !== 'CHANGES_REQUIRED' ? '/me/placement/register?edit=1' : '/me/placement/register'} variant="primary" icon="edit" className="flex-1">
                    {reg.reviewStatus === 'CHANGES_REQUIRED' ? 'Fix and resubmit' : reg.state === 'SUBMITTED' ? 'Edit registration' : reg.state === 'DRAFT' ? 'Continue registration' : 'Start registration'}
                  </ButtonLink>
                ) : null}
                {reg.state !== 'NOT_STARTED' && (
                  <ButtonLink href="/me/placement/register" className="flex-1">
                    View registration
                  </ButtonLink>
                )}
              </div>
            </Card>
          )}

          {ac && (
            <Card title="Academics" icon="tree">
              <div className="flex items-end gap-2">
                <b className="num text-[28px] font-semibold leading-none">{ac.overallCgpa ?? '—'}</b>
                <span className="pb-0.5 text-12 text-ink-3">Overall CGPA / {ac.gpaScale}</span>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-13">
                {(
                  [
                    ['UG CGPA', ac.ugCgpa],
                    ['PG CGPA', ac.pgCgpa],
                    ['Diploma CGPA', ac.diplomaCgpa],
                    ['HSSLC (12th)', ac.hslcPct != null ? `${ac.hslcPct}%` : null],
                    ['SSLC (10th)', ac.sslcPct != null ? `${ac.sslcPct}%` : null],
                  ] as const
                )
                  .filter(([, v]) => v != null)
                  .map(([k, v]) => (
                    <div key={k} className="flex flex-col rounded-10 bg-subtle px-3 py-2">
                      <dt className="text-11 text-ink-3">{k}</dt>
                      <dd className="num font-semibold">{v}</dd>
                    </div>
                  ))}
                <div className="flex flex-col rounded-10 bg-subtle px-3 py-2">
                  <dt className="text-11 text-ink-3">Arrears</dt>
                  <dd className={cx('num font-semibold', ac.arrears.current > 0 && 'text-danger')}>{ac.arrears.known ? `${ac.arrears.current} current · ${ac.arrears.history} cleared` : '—'}</dd>
                </div>
              </dl>
            </Card>
          )}

          <Card title="Recent activity" icon="inbox" action={<ButtonLink href="/inbox" size="sm" variant="ghost">Inbox</ButtonLink>}>
            {d.activity.length ? (
              <ul className="flex flex-col">
                {d.activity.map((a) => {
                  const body = (
                    <span className="flex gap-2.5 py-2">
                      <i className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', a.read ? 'bg-transparent' : 'bg-m-placement')} aria-hidden />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className={cx('text-13', !a.read && 'font-medium')}>{a.title}</span>
                        <span className="text-11 text-ink-4">{me ? fmt.ago(a.at, me.now) : ''}</span>
                      </span>
                    </span>
                  );
                  return (
                    <li key={a.id} className="border-b border-line-soft last:border-b-0">
                      {a.href ? (
                        <Link href={a.href} className="block rounded-6 hover:bg-subtle">
                          {body}
                        </Link>
                      ) : (
                        body
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-13 text-ink-3">No placement messages yet.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
