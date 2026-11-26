'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, SkeletonLines } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { EnableNextDialog } from '@/components/semesters/EnableNextDialog';
import { SemesterPanel } from '@/components/semesters/SemesterPanel';
import { ReachBanner } from '@/components/structure/Places';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useCan, useTerm } from '@/lib/session';
import { rightsOf, batchTerms, fmtDay, semState, shortDay, shortSpan, type SemInfo, type SemState, type Structure } from '@/lib/structure';

type Batch = Structure['batches'][number];
type Degree = Structure['degrees'][number];

export default function SemestersPage() {
  return (
    <Suspense>
      <Semesters />
    </Suspense>
  );
}

/**
 * Semesters — separate from Academic structure (which holds degrees, departments, batches and sections). Every batch
 * is a row of its semesters: done, running now, enabled with its own dates, or on the usual calendar. Open one to
 * enable it, set its dates and its courses; "Enable next semester" starts a term for many batches at once.
 */
function Semesters() {
  const q = useQuery({ queryKey: ['structure'], queryFn: () => api.get<Structure>('/structure') });
  const t = useTerm();
  const can = useCan();
  const params = useSearchParams();
  const router = useRouter();
  const s = q.data;
  // What this person may change where (their roles' scope + the areas they manage).
  const rights = s ? rightsOf(s, { peopleEdit: can('core.people.edit') }) : null;
  const [deg, setDeg] = useState<string | null>(null);
  const [open, setOpen] = useState<{ batchId: string; semester: number } | null>(null);
  const [bulk, setBulk] = useState(false);
  const [showDone, setShowDone] = useState(false);

  // Opened from a batch in Academic structure (?batch=…): its degree, and its current semester open.
  useEffect(() => {
    const id = params.get('batch');
    if (!s || !id) return;
    const b = s.batches.find((x) => x.id === id);
    const d = b && s.degrees.find((x) => x.id === b.degreeId);
    if (b && d) {
      setDeg(d.id);
      setOpen({ batchId: b.id, semester: b.status === 'ACTIVE' ? b.semester : b.status === 'UPCOMING' ? 1 : d.durationYears * 2 });
    }
    router.replace('/semesters', { scroll: false });
  }, [s, params, router]);

  const live = (d: Degree) => (s ? s.batches.filter((b) => b.degreeId === d.id && b.status !== 'GRADUATED') : []);
  const degree = s?.degrees.find((d) => d.id === deg) ?? s?.degrees.find((d) => live(d).length) ?? s?.degrees[0];
  const total = degree ? degree.durationYears * 2 : 0;
  const batches = useMemo(() => (s && degree ? s.batches.filter((b) => b.degreeId === degree.id) : []), [s, degree]);
  const running = batches.filter((b) => b.status !== 'GRADUATED').sort((a, b) => b.admissionYear - a.admissionYear);
  const done = batches.filter((b) => b.status === 'GRADUATED').sort((a, b) => b.admissionYear - a.admissionYear);
  const openBatch = open && s ? s.batches.find((b) => b.id === open.batchId) : undefined;
  const openDegree = openBatch && s ? s.degrees.find((d) => d.id === openBatch.degreeId) : undefined;

  // At a glance for this degree: running batches, semesters enabled, and what starts next.
  const glance = useMemo(() => {
    if (!s || !degree) return null;
    const today = s.now.today;
    let enabled = 0;
    let waiting = 0;
    let next: { b: Batch; n: number; startsOn: string } | null = null;
    for (const b of running) {
      const info = batchTerms(s, b, total);
      enabled += info.filter((x) => x.span).length;
      // The semester a running batch is in, but not enabled anywhere yet.
      if (b.status === 'ACTIVE' && !info[b.semester - 1]?.span) waiting++;
      for (const x of info) if (x.span && x.span.startsOn > today && (!next || x.span.startsOn < next.startsOn)) next = { b, n: x.semester, startsOn: x.span.startsOn };
    }
    return { running: running.filter((b) => b.status === 'ACTIVE').length, upcoming: running.filter((b) => b.status === 'UPCOMING').length, enabled, waiting, next };
  }, [s, degree, running, total]);

  const sem = t('label.semester');
  const sems = t('label.semester', { plural: true, lower: true });

  return (
    <>
      <PageBar
        crumbs={['Institution', 'Semesters', ...(degree ? [degree.shortName] : [])]}
        actions={
          rights && s && s.batches.some((b) => b.status !== 'GRADUATED' && rights.batchDates(b)) ? (
            <Button size="sm" variant="primary" icon="calendar" onClick={() => setBulk(true)}>
              Enable next {sem.toLowerCase()}
            </Button>
          ) : undefined
        }
      />
      {s && <ReachBanner s={s} />}
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-7 pb-14 pt-6 max-[900px]:px-4">
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">{t('label.semester', { plural: true })}</h1>
            <p className="max-w-[720px] text-12 leading-relaxed text-ink-3">
              Enable each {sem.toLowerCase()} and pick its start and end dates — for the whole {t('label.batch', { lower: true })}, or only some {t('label.department', { plural: true, lower: true })}{' '}
              in it — and set its {t('label.course', { plural: true, lower: true })}. Nothing is dated automatically: a {t('label.batch', { lower: true })} moves into a {sem.toLowerCase()} once it’s
              enabled and its start date comes.
            </p>
          </div>
          {s && (
            <span className="num inline-flex items-center gap-1.5 pt-1 text-12 text-ink-3">
              <Icon name="calendar" size={13} className="text-ink-4" />
              Today · {fmtDay(s.now.today)}
            </span>
          )}
        </header>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !s ? (
          <SkeletonLines rows={10} />
        ) : !s.degrees.length ? (
          <Empty
            title={`No ${t('label.degree', { plural: true, lower: true })} yet`}
            body={`Add a ${t('label.degree', { lower: true })}, its ${t('label.department', { plural: true, lower: true })} and ${t('label.batch', { plural: true, lower: true })} in Academic structure — their ${sems} show here.`}
            href="/structure"
            action="Open Academic structure"
          />
        ) : (
          <>
            {/* Degrees */}
            <div className="flex items-end gap-1 overflow-x-auto border-b border-line" role="tablist" aria-label={t('label.degree', { plural: true })}>
              {s.degrees.map((d) => {
                const on = d.id === degree?.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => {
                      setDeg(d.id);
                      setShowDone(false);
                    }}
                    className={cx(
                      'group relative -mb-px inline-flex h-10 shrink-0 items-center gap-1.5 px-3 text-13 transition-colors first:pl-0',
                      on ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink',
                    )}
                  >
                    {d.shortName}
                    <span className="num text-115 font-normal text-ink-4">{live(d).length}</span>
                    <span
                      aria-hidden="true"
                      className={cx('absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-ink transition-transform duration-300 group-first:left-0', on ? 'scale-x-100' : 'scale-x-0')}
                    />
                  </button>
                );
              })}
            </div>

            {degree && glance && (
              <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
                <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
                  <Figure label={`Running ${t('label.batch', { plural: true, lower: true })}`} value={String(glance.running)} note={glance.upcoming ? `+ ${glance.upcoming} not started` : undefined} />
                  <Figure label={`${t('label.semester', { plural: true })} enabled`} value={String(glance.enabled)} note={`of ${running.length * total} in ${degree.shortName}`} />
                  <Figure label="Running, not enabled" value={String(glance.waiting)} note={glance.waiting ? `Enable their current ${sems}` : 'All set'} tone={glance.waiting ? 'warn' : undefined} />
                  <Figure
                    label="Starts next"
                    value={glance.next ? shortDay(glance.next.startsOn) : '—'}
                    note={glance.next ? `${sem} ${glance.next.n} · ${t('label.batch')} ${glance.next.b.label}` : `None enabled ahead`}
                  />
                </div>
                <Legend />
              </div>
            )}

            {degree && (
              <div className="flex flex-col gap-3">
                {running.length === 0 && done.length === 0 ? (
                  <Empty
                    title={`No ${t('label.batch', { plural: true, lower: true })} in ${degree.shortName} yet`}
                    body={`Add a ${t('label.batch', { lower: true })} to a ${t('label.department', { lower: true })} in Academic structure — its ${sems} appear here to enable.`}
                    href="/structure"
                    action="Open Academic structure"
                  />
                ) : (
                  <ul className="overflow-hidden rounded-12 border border-card bg-white shadow-[0_1px_2px_rgba(23,24,27,.03)]">
                    {running.map((b) => (
                      <BatchRow key={b.id} s={s} b={b} total={total} open={open?.batchId === b.id ? open.semester : null} onOpen={(n) => setOpen({ batchId: b.id, semester: n })} />
                    ))}
                    {done.length > 0 && (
                      <li className="border-t border-line-soft">
                        <button
                          type="button"
                          onClick={() => setShowDone((v) => !v)}
                          aria-expanded={showDone}
                          className="flex w-full items-center gap-2 px-4 py-3 text-13 text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                        >
                          <Icon name="chevDown" size={14} className={cx('transition-transform duration-200', showDone && 'rotate-180')} />
                          {showDone ? 'Hide' : 'Show'} {done.length} completed {done.length === 1 ? t('label.batch', { lower: true }) : t('label.batch', { plural: true, lower: true })}
                        </button>
                      </li>
                    )}
                    {showDone &&
                      done.map((b) => (
                        <BatchRow key={b.id} s={s} b={b} total={total} open={open?.batchId === b.id ? open.semester : null} onOpen={(n) => setOpen({ batchId: b.id, semester: n })} muted />
                      ))}
                  </ul>
                )}
                {running.length > 0 && (
                  <p className="text-12 text-ink-4">
                    Click a {sem.toLowerCase()} to enable it, change its dates or add its {t('label.course', { plural: true, lower: true })}. {t('label.section', { plural: true })} live in{' '}
                    <Link href="/structure" className="font-medium text-link hover:underline underline-offset-2">
                      Academic structure
                    </Link>
                    .
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {s && openBatch && openDegree && open && (
        <SemesterPanel
          s={s}
          b={openBatch}
          degree={openDegree}
          semester={open.semester}
          onSemester={(n) => setOpen({ batchId: openBatch.id, semester: n })}
          onClose={() => setOpen(null)}
          rights={rights!}
        />
      )}
      {s && bulk && rights && <EnableNextDialog s={s} degreeId={degree?.id} canBatch={rights.batchDates} onClose={() => setBulk(false)} />}
    </>
  );
}

function Figure({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'warn' }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-12 text-ink-3">{label}</span>
      <span className={cx('num text-22 font-semibold leading-tight', tone === 'warn' ? 'text-warn-text' : 'text-ink')}>{value}</span>
      {note && <span className={cx('num text-12', tone === 'warn' ? 'text-warn-text/80' : 'text-ink-4')}>{note}</span>}
    </div>
  );
}

function Legend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-12 text-ink-3" aria-label="What the colours mean">
      <li className="inline-flex items-center gap-1.5">
        <span className="h-3 w-4 rounded-[4px] bg-subtle ring-1 ring-inset ring-line" aria-hidden="true" />
        Done
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="h-3 w-4 rounded-[4px] border border-accent/50 bg-accent-wash" aria-hidden="true" />
        Now
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="relative h-3 w-4 rounded-[4px] border border-accent/45 bg-white" aria-hidden="true">
          <span className="absolute -right-[3px] -top-[3px] h-[7px] w-[7px] rounded-full border-[1.5px] border-white bg-accent" />
        </span>
        Enabled
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="relative h-3 w-4 rounded-[4px] border border-accent/45 bg-white" aria-hidden="true">
          <span className="absolute -right-[3px] -top-[3px] h-[7px] w-[7px] rounded-full border-[1.5px] border-accent bg-white" />
        </span>
        Some {'departments'}
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="h-3 w-4 rounded-[4px] border border-dashed border-check bg-white" aria-hidden="true" />
        Not enabled
      </li>
    </ul>
  );
}

/** One batch: what it's on now, then its semesters left to right. */
function BatchRow({ s, b, total, open, onOpen, muted }: { s: Structure; b: Batch; total: number; open: number | null; onOpen: (n: number) => void; muted?: boolean }) {
  const t = useTerm();
  const sem = t('label.semester');
  const today = s.now.today;
  const info = batchTerms(s, b, total);
  const cur = b.status === 'ACTIVE' ? b.semester : 0;
  const curInfo = cur ? info[cur - 1]! : null;
  const curState = curInfo ? semState(b, cur, today, curInfo.span?.endsOn) : null;
  const deptsOf = s.departments.filter((d) => s.departmentBatches.some((x) => x.batchId === b.id && x.departmentId === d.id));
  const depts = deptsOf.map((d) => d.code);
  const first = info[0]!;
  const line =
    b.status === 'UPCOMING'
      ? first.span
        ? `Starts ${fmtDay(first.span.startsOn)}`
        : `${sem} 1 not enabled yet`
      : b.status === 'GRADUATED'
        ? 'Completed'
        : !curInfo?.span
          ? `${sem} ${cur} now · not enabled yet`
          : curState === 'break'
            ? `${sem} ${cur} ended ${shortDay(curInfo.span.endsOn)} · ${cur < total ? (info[cur]!.span ? `${sem} ${cur + 1} starts ${shortDay(info[cur]!.span!.startsOn)}` : `enable ${sem} ${cur + 1}`) : 'completing'}`
            : `${sem} ${cur} now · ends ${fmtDay(curInfo.span.endsOn)}`;
  const needsAction = b.status === 'ACTIVE' && (!curInfo?.span || (curState === 'break' && cur < total && !info[cur]!.span));
  return (
    <li className={cx('@container border-t border-line-soft first:border-t-0', muted && 'bg-subtle/60')}>
      {/* 10 semesters (5-year degrees) take the full width under the batch; 8 or fewer sit beside it. */}
      <div className={cx('grid items-center px-4 py-3.5', total > 8 ? 'grid-cols-1 gap-2.5' : 'grid-cols-[212px_minmax(0,1fr)] gap-5 @max-[820px]:grid-cols-1 @max-[820px]:gap-2.5')}>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <b className={cx('num text-135 font-semibold', muted ? 'text-ink-3' : 'text-ink')}>{b.label}</b>
            {b.isFinalYear && <span className="rounded-full bg-shell px-2 py-px text-115 font-medium text-ink-2">Final year</span>}
            {b.status === 'UPCOMING' && <span className="rounded-full bg-shell px-2 py-px text-115 font-medium text-ink-2">Not started</span>}
          </span>
          <span className={cx('num truncate text-12', needsAction ? 'font-medium text-warn-text' : 'text-ink-3')}>{line}</span>
          {depts.length > 0 && (
            <span className="truncate text-12 text-ink-4" title={depts.join(', ')}>
              {depts.slice(0, 4).join(' · ')}
              {depts.length > 4 ? ` · +${depts.length - 4}` : ''}
            </span>
          )}
        </div>
        <ol
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}
          aria-label={`${t('label.batch')} ${b.label} ${t('label.semester', { plural: true, lower: true })}`}
        >
          {info.map((x) => (
            <SemCell
              key={x.semester}
              x={x}
              departments={deptsOf.length}
              state={semState(b, x.semester, today, x.span?.endsOn)}
              selected={open === x.semester}
              onClick={() => onOpen(x.semester)}
              many={total > 8}
            />
          ))}
        </ol>
      </div>
    </li>
  );
}

function SemCell({ x, departments, state, selected, onClick, many }: { x: SemInfo; departments: number; state: SemState; selected: boolean; onClick: () => void; many?: boolean }) {
  const t = useTerm();
  const live = state === 'now' || state === 'break';
  const whole = !!x.batch;
  const some = !whole && x.depts.length > 0;
  const enabled = whole || some;
  const [months, year] = x.span ? shortSpan(x.span.startsOn, x.span.endsOn).split(' ') : ['', ''];
  const what = state === 'done' ? 'done' : state === 'now' ? 'running now' : state === 'break' ? 'ended — next not started' : 'upcoming';
  const scope = whole ? 'enabled for the whole batch' : some ? `enabled for ${x.depts.length} of ${departments} departments` : 'not enabled';
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        title={`${t('label.semester')} ${x.semester}${x.span ? ` · ${fmtDay(x.span.startsOn)} – ${fmtDay(x.span.endsOn)}` : ''} · ${what} · ${scope}`}
        className={cx(
          'group relative flex h-[54px] w-full min-w-0 flex-col items-start justify-center gap-0.5 rounded-9 border px-2 text-left outline-none transition-all duration-150 focus-visible:shadow-focus motion-safe:hover:-translate-y-px',
          state === 'done' && 'border-transparent bg-subtle ring-1 ring-inset ring-line hover:bg-hover',
          live && (enabled ? 'border-accent/50 bg-accent-wash hover:border-accent' : 'border-dashed border-warn/60 bg-warn-wash hover:border-warn'),
          state === 'upcoming' &&
            (enabled
              ? 'border-accent/45 bg-white hover:border-accent hover:shadow-[0_4px_12px_-8px_rgba(29,93,82,.5)]'
              : 'border-dashed border-check bg-white hover:border-ink-4 hover:shadow-[0_4px_12px_-8px_rgba(23,24,27,.35)]'),
          selected && 'shadow-[0_0_0_2px_#fff,0_0_0_4px_#1D5D52]',
        )}
      >
        <span className={cx('flex w-full min-w-0 items-center gap-1 text-125 font-medium', state === 'done' ? 'text-ink-3' : live ? (enabled ? 'text-accent-ink' : 'text-warn-text') : 'text-ink')}>
          {state === 'done' && <Icon name="check" size={11} strokeWidth={2.6} className="shrink-0 text-ink-4" />}
          {live && (
            <span className="relative inline-flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
              {state === 'now' && <span className={cx('absolute inset-0 rounded-full opacity-50 motion-safe:animate-ping-soft', enabled ? 'bg-accent' : 'bg-warn')} />}
              <span className={cx('relative h-1.5 w-1.5 rounded-full', enabled ? 'bg-accent' : 'bg-warn')} />
            </span>
          )}
          <span className="truncate">Sem {x.semester}</span>
        </span>
        <span
          className={cx('num w-full truncate text-115', live ? (enabled ? 'text-accent-ink/80' : 'font-medium text-warn-text') : enabled && state === 'upcoming' ? 'text-accent-ink' : 'text-ink-4')}
        >
          {x.span ? (
            some ? (
              `${x.depts.length} of ${departments} depts`
            ) : (
              <>
                {months}
                {/* Ten narrow cells: the months alone (full dates on hover). */}
                <span className={cx(many && '@max-[1000px]:hidden')}> {year}</span>
              </>
            )
          ) : state === 'done' ? (
            'Done'
          ) : (
            'Not enabled'
          )}
        </span>
        {whole && <span className="absolute -right-[3px] -top-[3px] h-2 w-2 rounded-full border-[1.5px] border-white bg-accent" aria-hidden="true" />}
        {some && <span className="absolute -right-[3px] -top-[3px] h-2 w-2 rounded-full border-[1.5px] border-accent bg-white" aria-hidden="true" />}
      </button>
    </li>
  );
}

function Empty({ title, body, href, action }: { title: string; body: string; href: string; action: string }) {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-12 border border-dashed border-control-hover px-6 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-10 bg-shell text-ink-3">
        <Icon name="calendar" size={18} />
      </span>
      <span className="text-14 font-semibold text-ink">{title}</span>
      <span className="max-w-[420px] text-12 text-ink-3">{body}</span>
      <Link href={href} className="mt-1 inline-flex h-8 items-center rounded-8 border border-control bg-white px-3 text-13 font-medium text-ink hover:bg-hover">
        {action}
      </Link>
    </div>
  );
}
