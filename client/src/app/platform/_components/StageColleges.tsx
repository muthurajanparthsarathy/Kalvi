'use client';

/**
 * Colleges by stage, opened large: the colleges at the stage picked beside the donut, with what matters there.
 * Onboarding — the exact step (Invited · Invite expired · Setting up · Ready to go live), setup out of 8 recounted
 * when the window opens, the next step and whose move it is, students added of licensed, the College Admin's last
 * sign-in, days at this step, modules (trial or active) and renewal. Draft — created, days in draft, modules picked,
 * licensed students, owner and next step. Live and Suspended — since when, students, the admin's last sign-in,
 * modules and renewal. A college's name opens it (an onboarding one on its Setup tab). Server: GET /platform/overview/stages.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ErrorState, SkeletonLines } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { day } from './insights';
import s from './overview.module.css';

export type StageGroup = 'draft' | 'onboarding' | 'live' | 'suspended';
export type StageCollege = {
  id: string;
  name: string;
  code: string;
  city: string | null;
  group: StageGroup;
  stage: string;
  daysInStage: number;
  setup: { done: number; total: number } | null;
  next: { title: string; who: string; detail: string | null } | null;
  students: number;
  licensed: number;
  admin: { name: string; status: string; lastSignIn: string | null } | null;
  modules: Array<{ key: string; name: string; trial: boolean }>;
  renewsOn: string | null;
  liveAt: string | null;
  createdAt: string;
  accountOwner: string | null;
};

/** An onboarding college's exact step, as a label and its pill tone. */
export const STEP: Record<string, { label: string; tone?: string }> = {
  INVITED: { label: 'Invited' },
  INVITE_EXPIRED: { label: 'Invite expired', tone: s.pillDanger },
  SETTING_UP: { label: 'Setting up', tone: s.pillWarn },
  READY: { label: 'Ready to go live', tone: s.pillOk },
};
const NAME: Record<StageGroup, string> = { draft: 'Draft', onboarding: 'Onboarding', live: 'Live', suspended: 'Suspended' };
const LIST: Record<StageGroup, string> = {
  draft: '/platform/colleges?stage=DRAFT',
  onboarding: '/platform/colleges?stage=ONBOARDING',
  live: '/platform/colleges?view=live',
  suspended: '/platform/colleges?stage=SUSPENDED',
};
const days = (n: number) => (n <= 0 ? 'Today' : `${fmt.int(n)} ${n === 1 ? 'day' : 'days'}`);

type Col = { head: string; w: number; grow?: number; right?: boolean; cell: (c: StageCollege, i: number) => ReactNode };

const college = (c: StageCollege) => (
  <span className="flex min-w-0 flex-col leading-[1.35]">
    <Link href={`/platform/colleges/${c.id}${c.group === 'onboarding' ? '?tab=setup' : ''}`} className="truncate font-semibold hover:underline" title={c.name}>
      {c.name}
    </Link>
    <span className={cx('truncate text-12', s.ink2)}>
      {c.code}
      {c.city ? ` · ${c.city}` : ''}
    </span>
  </span>
);
const sno: Col = { head: 'S.No', w: 32, cell: (_c, i) => <span className={cx('num', s.ink3)}>{i + 1}</span> };
const name: Col = { head: 'College', w: 150, grow: 1.3, cell: college };
const students: Col = { head: 'Students', w: 104, right: true, cell: (c) => <span className="num">{c.licensed ? `${fmt.int(c.students)} / ${fmt.int(c.licensed)}` : fmt.int(c.students)}</span> };
const adminSignIn: Col = {
  head: 'Admin sign-in',
  w: 100,
  cell: (c) => <span className={cx('num text-12', c.admin?.lastSignIn ? s.ink2 : s.ink3)}>{c.admin ? (c.admin.lastSignIn ? day(c.admin.lastSignIn) : 'Never') : '—'}</span>,
};
const modules: Col = {
  head: 'Modules',
  w: 144,
  grow: 1.1,
  cell: (c) =>
    c.modules.length ? (
      <span className={s.modList} title={c.modules.map((m) => `${m.name}${m.trial ? ' (trial)' : ''}`).join(', ')}>
        {c.modules.map((m) => (
          <span key={m.key} className={s.modName}>
            {m.name}
            {m.trial && <span className={cx(s.pill, s.pillWarn, s.modTrial)}>Trial</span>}
          </span>
        ))}
      </span>
    ) : (
      <span className={s.ink3}>—</span>
    ),
};
const renewal: Col = { head: 'Renewal', w: 92, cell: (c) => <span className={cx('num text-12', c.renewsOn ? s.ink2 : s.ink3)}>{c.renewsOn ? day(c.renewsOn) : '—'}</span> };
const next: Col = {
  head: 'Next step',
  w: 160,
  grow: 1.5,
  cell: (c) =>
    c.next ? (
      <span className="flex min-w-0 flex-col leading-[1.35]">
        <span className="truncate font-medium" title={c.next.detail ? `${c.next.title} · ${c.next.detail}` : c.next.title}>
          {c.next.title}
          {c.next.detail && <span className={s.ink2}> · {c.next.detail}</span>}
        </span>
        <span className={cx('truncate text-12', s.ink2)}>{c.next.who}</span>
      </span>
    ) : (
      <span className={s.ink3}>—</span>
    ),
};

/** The columns each stage shows. */
const COLS: Record<StageGroup, Col[]> = {
  onboarding: [
    sno,
    name,
    { head: 'Step', w: 118, cell: (c) => <span className={cx(s.pill, STEP[c.stage]?.tone)}>{STEP[c.stage]?.label ?? c.stage}</span> },
    {
      head: 'Setup',
      w: 92,
      cell: (c) =>
        c.setup ? (
          <span className={s.setupCell} aria-label={`Setup ${c.setup.done} of ${c.setup.total}`}>
            <span className="num">
              {c.setup.done}/{c.setup.total}
            </span>
            <span className={s.setupTrack} aria-hidden="true">
              <span className={s.setupFill} style={{ width: `${(c.setup.done / c.setup.total) * 100}%` }} />
            </span>
          </span>
        ) : (
          <span className={s.ink3}>—</span>
        ),
    },
    next,
    students,
    adminSignIn,
    { head: 'At this step', w: 80, right: true, cell: (c) => <span className="num text-12">{days(c.daysInStage)}</span> },
    modules,
    renewal,
  ],
  draft: [
    sno,
    name,
    { head: 'Created', w: 92, cell: (c) => <span className={cx('num text-12', s.ink2)}>{day(c.createdAt)}</span> },
    { head: 'In draft', w: 76, right: true, cell: (c) => <span className="num text-12">{days(c.daysInStage)}</span> },
    modules,
    { head: 'Licensed', w: 76, right: true, cell: (c) => <span className="num">{fmt.int(c.licensed)}</span> },
    { head: 'Account owner', w: 120, cell: (c) => <span className={cx('truncate', c.accountOwner ? '' : s.ink3)}>{c.accountOwner ?? '—'}</span> },
    next,
  ],
  live: [
    sno,
    name,
    { head: 'Live since', w: 92, cell: (c) => <span className={cx('num text-12', s.ink2)}>{c.liveAt ? day(c.liveAt) : '—'}</span> },
    students,
    adminSignIn,
    modules,
    renewal,
  ],
  suspended: [sno, name, { head: 'Suspended for', w: 100, right: true, cell: (c) => <span className="num text-12">{days(c.daysInStage)}</span> }, students, modules, renewal],
};

export function StageColleges({ group }: { group: StageGroup }) {
  const q = useQuery({ queryKey: ['platform', 'overview', 'stages'], queryFn: () => api.get<{ colleges: StageCollege[] }>('/platform/overview/stages') });
  const rows = (q.data?.colleges ?? []).filter((c) => c.group === group);
  const cols = COLS[group];
  const template = cols.map((c) => (c.grow ? `minmax(${c.w}px,${c.grow}fr)` : `${c.w}px`)).join(' ');
  const minWidth = cols.reduce((a, c) => a + c.w, 0) + 10 * (cols.length - 1) + 32;
  return (
    <section className={s.stageList} aria-label={`${NAME[group]} colleges`}>
      <header className={s.stageListHead}>
        <span>
          {NAME[group]}
          {q.data && <span className={s.ink2}> · {rows.length === 1 ? '1 college' : `${fmt.int(rows.length)} colleges`}</span>}
        </span>
        <Link href={LIST[group]} className={s.stageListLink}>
          Open list
          <Icon name="chevRight" size={13} />
        </Link>
      </header>
      {q.isError ? (
        <div className="p-4">
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        </div>
      ) : q.isLoading ? (
        <SkeletonLines rows={3} className="px-4 py-3" />
      ) : !rows.length ? (
        <p className={s.empty}>No colleges at this stage</p>
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label={`${NAME[group]} colleges`} className={s.table} style={{ minWidth }}>
            <div role="row" className={cx('grid items-end gap-2.5', s.tableHead)} style={{ gridTemplateColumns: template }}>
              {cols.map((c) => (
                <span key={c.head} role="columnheader" className={c.right ? 'text-right' : undefined}>
                  {c.head}
                </span>
              ))}
            </div>
            {rows.map((r, i) => (
              <div role="row" key={r.id} className={cx('grid items-center gap-2.5', s.tableRow)} style={{ gridTemplateColumns: template }}>
                {cols.map((c) => (
                  <span key={c.head} role="cell" className={cx('min-w-0', c.right && 'text-right')}>
                    {c.cell(r, i)}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
