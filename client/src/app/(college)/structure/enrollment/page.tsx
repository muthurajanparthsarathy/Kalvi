'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { BulkBar, BulkButton, Button, ButtonLink, CreatedStamp, Dialog, ErrorState, Field, Input, Menu, MenuItem, SkeletonLines, useConfirm, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { ReachBanner } from '@/components/structure/Places';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { PersonRow } from '@/lib/people';
import { useCan, useTerm } from '@/lib/session';
import { sectionSemester, sectionsInSemester, rightsOf, type Structure } from '@/lib/structure';

type Previous = Array<{ id: string; sectionId: string | null; semester?: number }>;
type Section = Structure['sections'][number];

export default function EnrollmentPage() {
  return (
    <Suspense>
      <Enrollment />
    </Suspense>
  );
}

/**
 * A batch's enrollment for one semester, in full view: that semester's sections as tabs (plus "Without a section" —
 * anyone not in one of them). Each tab lists who's in it — move them or take them out — and "Enroll students" picks more
 * from the batch, right there. Opened from "Manage enrollment" in Academic structure (?dept=…&batch=…&sem=…&section=…|none).
 */
function Enrollment() {
  const params = useSearchParams();
  const router = useRouter();
  const t = useTerm();
  const can = useCan();
  const deptId = params.get('dept') ?? '';
  const batchId = params.get('batch') ?? '';
  const q = useQuery({ queryKey: ['structure'], queryFn: () => api.get<Structure>('/structure') });
  const s = q.data;
  const department = s?.departments.find((d) => d.id === deptId);
  const degree = department ? s?.degrees.find((d) => d.id === department.degreeId) : undefined;
  const batch = s?.batches.find((b) => b.id === batchId);
  // The semester: as asked, else the section's, else the one the batch takes its sections from now.
  const asked = Number(params.get('sem')) || s?.sections.find((x) => x.id === params.get('section'))?.semester || (s ? sectionSemester(s, deptId, batchId) : 0);
  const sections = useMemo(
    () => (s ? sectionsInSemester(s.sections.filter((x) => x.departmentId === deptId && x.batchId === batchId), asked).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : []),
    [s, deptId, batchId, asked],
  );
  // A semester carrying on an earlier one's sections: their list is that semester's.
  const sem = sections[0]?.semester ?? asked;
  // The batch's students this person reaches (their People scope, plus the areas they manage).
  const students = useQuery({
    queryKey: ['people', 'enroll', deptId, batchId, sem],
    queryFn: () => api.get<{ items: PersonRow[] }>('/structure/students', { departmentId: deptId, batchId, semester: sem }).then((r) => r.items),
    enabled: !!department && !!batch && sem > 0,
  });
  // What they may change here: enroll into a section (People → edit, or managing it), rename / remove sections (the batch's level).
  const r = s ? rightsOf(s, { peopleEdit: can('core.people.edit') }) : null;
  const live = batch?.status !== 'GRADUATED';
  const targets = r && department && batch && live ? sections.filter((x) => r.enroll(department, batch.id, x.id)) : [];
  const Sec = t('label.section');
  const words = t('label.student', { plural: true, lower: true });

  // The open tab: a section, or "none" (without a section). Defaults to the first section.
  const wanted = params.get('section');
  const tab = wanted === 'none' ? 'none' : (sections.find((x) => x.id === wanted)?.id ?? sections[0]?.id ?? 'none');
  const go = (next: string) => router.replace(`/structure/enrollment?dept=${deptId}&batch=${batchId}&sem=${sem}&section=${next}`, { scroll: false });

  const all = students.data ?? [];
  const loose = all.filter((p) => !sections.some((x) => x.id === p.sectionId));
  const back = department && batch ? `/structure?dept=${department.id}&batch=${batch.id}` : '/structure';

  if (q.isError)
    return (
      <div className="p-6">
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      </div>
    );
  if (s && (!department || !batch))
    return (
      <div className="flex flex-col items-start gap-3 p-8">
        <p className="text-13 text-ink-2">This {t('label.batch', { lower: true })} isn’t here any more.</p>
        <ButtonLink href="/structure">Back to Academic structure</ButtonLink>
      </div>
    );
  if (!s || !department || !batch)
    return (
      <div className="p-6">
        <SkeletonLines rows={10} />
      </div>
    );

  return (
    <>
      <PageBar crumbs={['Institution', { label: 'Academic structure', href: back }, degree?.shortName ?? '', department.code, `${t('label.batch')} ${batch.label}`, 'Enrollment']} />
      <ReachBanner s={s} />
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-7 pb-24 pt-5 max-[900px]:px-4">
        <Link href={back} className="inline-flex items-center gap-1 self-start text-13 font-medium text-link hover:underline underline-offset-2">
          <Icon name="chevLeft" size={14} />
          {department.code} {t('label.batch', { plural: true, lower: true })}
        </Link>
        <header className="flex flex-col gap-0.5">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">
            Enrollment · {t('label.batch')} <span className="num">{batch.label}</span> · {t('label.semester')} <span className="num">{sem}</span>
          </h1>
          <p className="num text-12 text-ink-3">
            {department.name} · {degree?.shortName}
            {batch.status === 'ACTIVE' ? ` · ${t('label.semester')} ${batch.semester} now` : batch.status === 'UPCOMING' ? ' · not started' : ' · completed'}
          </p>
        </header>

        <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
          <Figure label={`${t('label.student', { plural: true })} in the ${t('label.batch', { lower: true })}`} value={students.data ? all.length : null} />
          <Figure label={`In ${t('label.section', { plural: true, lower: true })}`} value={students.data ? all.length - loose.length : null} />
          <Figure label={`Without a ${Sec.toLowerCase()}`} value={students.data ? loose.length : null} warn={loose.length > 0} />
        </div>

        {/* The sections, as tabs */}
        <div className="flex items-end gap-1 overflow-x-auto border-b border-line" role="tablist" aria-label={t('label.section', { plural: true })}>
          {sections.map((x) => {
            const n = all.filter((p) => p.sectionId === x.id).length;
            const on = tab === x.id;
            return (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => go(x.id)}
                className={cx(
                  'group relative -mb-px inline-flex h-11 shrink-0 items-center gap-1.5 px-3.5 text-13 transition-colors first:pl-0',
                  on ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink',
                )}
              >
                {Sec} {x.name}
                <span className={cx('num rounded-full px-1.5 text-115', on ? 'bg-ink text-white' : 'bg-shell text-ink-3')}>{students.data ? n : x.students}</span>
                <span
                  aria-hidden="true"
                  className={cx('absolute bottom-0 left-3.5 right-3.5 h-[2px] rounded-full bg-ink transition-transform duration-300 group-first:left-0', on ? 'scale-x-100' : 'scale-x-0')}
                />
              </button>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'none'}
            onClick={() => go('none')}
            className={cx(
              'group relative -mb-px inline-flex h-11 shrink-0 items-center gap-1.5 px-3.5 text-13 transition-colors',
              tab === 'none' ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink',
              !sections.length && 'pl-0',
            )}
          >
            Without a {Sec.toLowerCase()}
            <span className={cx('num rounded-full px-1.5 text-115', loose.length ? 'bg-warn-wash font-medium text-warn-text' : 'bg-shell text-ink-3')}>{students.data ? loose.length : '…'}</span>
            <span
              aria-hidden="true"
              className={cx('absolute bottom-0 left-3.5 right-3.5 h-[2px] rounded-full bg-ink transition-transform duration-300', tab === 'none' ? 'scale-x-100' : 'scale-x-0')}
            />
          </button>
        </div>

        {!students.data ? (
          <SkeletonLines rows={8} />
        ) : tab === 'none' ? (
          <Unplaced key="none" students={loose} sections={targets} canEdit={targets.length > 0} word={t('label.student', { lower: true })} words={words} sec={Sec} onPlaced={(to) => go(to)} />
        ) : (
          <SectionTab
            key={tab}
            section={sections.find((x) => x.id === tab)!}
            sections={sections}
            targets={targets}
            all={all}
            canEdit={targets.some((x) => x.id === tab)}
            canRename={!!r?.editSection(department, batch.id)}
            canRemove={!!r?.removeSection(department, batch.id)}
            onRemoved={() => go(sections.find((x) => x.id !== tab)?.id ?? 'none')}
          />
        )}
      </div>
    </>
  );
}

// ───────────────────────────── one section ─────────────────────────────

function useMoves() {
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['structure'] });
    void qc.invalidateQueries({ queryKey: ['people'] });
  };
  const undo = (previous: Previous) => async () => {
    await api.post('/people/bulk/move-section/undo', { previous });
    refresh();
  };
  const move = useMutation({
    mutationFn: (v: { ids: string[]; to: string; message: (n: number) => string }) => api.post<{ moved: number; previous: Previous }>('/people/bulk/move-section', { ids: v.ids, sectionId: v.to }),
    onSuccess: (r, v) => {
      toast({ message: v.message(r.moved), undo: undo(r.previous) });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const clear = useMutation({
    mutationFn: (v: { ids: string[]; semester: number; message: (n: number) => string }) => api.post<{ cleared: number; previous: Previous }>('/people/bulk/clear-section', { ids: v.ids, semester: v.semester }),
    onSuccess: (r, v) => {
      toast({ message: v.message(r.cleared), undo: undo(r.previous) });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  return { move, clear, refresh };
}

function SectionTab({
  section,
  sections,
  targets,
  all,
  canEdit,
  canRename,
  canRemove,
  onRemoved,
}: {
  section: Section;
  sections: Section[];
  /** Sections this person may move students into. */
  targets: Section[];
  all: PersonRow[];
  /** Enroll into / take out of this section. */
  canEdit: boolean;
  canRename: boolean;
  canRemove: boolean;
  onRemoved: () => void;
}) {
  const t = useTerm();
  const confirm = useConfirm();
  const Sec = t('label.section');
  const word = t('label.student', { lower: true });
  const words = t('label.student', { plural: true, lower: true });
  const title = `${Sec} ${section.name}`;
  const [mode, setMode] = useState<'list' | 'enroll'>('list');
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<null | 'rename' | 'remove'>(null);
  const { move, clear, refresh } = useMoves();
  const mine = all.filter((p) => p.sectionId === section.id);
  const others = targets.filter((x) => x.id !== section.id);
  const needle = find.trim().toLowerCase();
  const shown = mine.filter((p) => !needle || `${p.name} ${p.code ?? ''} ${p.email}`.toLowerCase().includes(needle));
  const allShown = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const plural = (n: number) => `${n} ${n === 1 ? word : words}`;
  const moveTo = (ids: string[], to: string) =>
    move.mutate({ ids, to, message: (n) => `Moved ${plural(n)} to ${Sec} ${sections.find((x) => x.id === to)?.name}` }, { onSuccess: () => setPicked(new Set()) });
  // Taking students out of the section asks first (Undo still follows).
  const takeOut = async (ids: string[]) => {
    if (!(await confirm({ title: `Take ${plural(ids.length)} out of ${title}?`, body: 'They stay in the batch with no section until they’re put in one.', action: 'Take out' }))) return;
    clear.mutate({ ids, semester: section.semester, message: (n) => `Took ${plural(n)} out of ${title}` }, { onSuccess: () => setPicked(new Set()) });
  };

  if (mode === 'enroll') return <EnrollInto section={section} title={title} all={all} sections={sections} onDone={() => setMode('list')} />;

  return (
    <section className="flex animate-up flex-col gap-3" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="flex items-baseline gap-1.5 text-15 font-semibold text-ink">
            {title}
            <span className="num text-12 font-normal text-ink-4">{plural(mine.length)}</span>
          </h2>
          <CreatedStamp entity={{ type: 'section', id: section.id }} />
        </div>
        <div className="flex items-center gap-2">
          {mine.length > 0 && (
            <div className="relative w-[240px] max-w-full">
              <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
              <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name, roll number or email" aria-label={`Find a ${word}`} className="h-8! pl-8! text-13!" />
            </div>
          )}
          {(canRename || canRemove) && (
            <Menu
              align="right"
              trigger={({ toggle }) => (
                <Button size="icon" variant="ghost" aria-label={`${title} options`} onClick={toggle} className="h-8! w-8!">
                  <Icon name="dots" size={15} />
                </Button>
              )}
            >
              {(close) => (
                <>
                  {canRename && (
                    <MenuItem icon="edit" onClick={() => (close(), setDialog('rename'))}>
                      Rename {Sec.toLowerCase()}
                    </MenuItem>
                  )}
                  {canRemove && (
                    <MenuItem icon="trash" danger disabled={mine.length > 0} hint={mine.length ? `Has ${words}` : undefined} onClick={() => (close(), setDialog('remove'))}>
                      Remove {Sec.toLowerCase()}
                    </MenuItem>
                  )}
                </>
              )}
            </Menu>
          )}
          {canEdit && (
            <Button variant="primary" icon="plus" onClick={() => setMode('enroll')}>
              Enroll {words}
            </Button>
          )}
        </div>
      </div>

      {mine.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-12 border border-dashed border-control-hover px-6 py-10 text-center">
          <span className="text-14 font-semibold text-ink">
            No {words} in {title} yet
          </span>
          <span className="max-w-[420px] text-12 text-ink-3">
            Enroll {words} of this batch — those without a {Sec.toLowerCase()}, or move some from another one.
          </span>
          {canEdit && (
            <Button variant="primary" icon="plus" onClick={() => setMode('enroll')} className="mt-1">
              Enroll {words}
            </Button>
          )}
        </div>
      ) : (
        <div role="table" aria-label={`${title} ${words}`} className="rounded-12 border border-hairline bg-white">
          <div role="row" className={cx(LIST_COLS, 'h-[36px] rounded-t-12 border-b border-line bg-subtle px-4 text-115 font-medium text-group')}>
            <span role="columnheader">
              {canEdit && (
                <Box
                  on={allShown}
                  label="Select all shown"
                  onClick={() =>
                    setPicked((cur) => {
                      const next = new Set(cur);
                      for (const p of shown) {
                        if (allShown) next.delete(p.id);
                        else next.add(p.id);
                      }
                      return next;
                    })
                  }
                />
              )}
            </span>
            <span role="columnheader">S.No</span>
            <span role="columnheader">Name</span>
            <span role="columnheader">Roll number</span>
            <span role="columnheader">Degree</span>
            <span role="columnheader">Department</span>
            <span role="columnheader">{t('label.batch')}</span>
            <span role="columnheader" className="max-[1100px]:hidden">
              Email
            </span>
            <span role="columnheader" className="text-right">
              Actions
            </span>
          </div>
          {shown.length === 0 && (
            <p className="px-4 py-3 text-12 text-ink-3">
              No {word} matches “{find}”.
            </p>
          )}
          {shown.map((p, i) => {
            const on = picked.has(p.id);
            return (
              <div
                key={p.id}
                role="row"
                className={cx(LIST_COLS, 'min-h-[44px] border-b border-line-soft px-4 py-1 transition-colors last:rounded-b-12 last:border-b-0', on ? 'bg-accent-row' : 'hover:bg-hover')}
              >
                <span>{canEdit && <Box on={on} label={`Select ${p.name}`} onClick={() => setPicked((cur) => toggle(cur, p.id))} />}</span>
                <span className="num text-13 text-ink-4">{i + 1}</span>
                <span className="truncate text-13 font-medium text-ink">{p.name}</span>
                <span className="num truncate text-13 text-ink-2">{p.code ?? '—'}</span>
                <span className="truncate text-13 text-ink-2">{p.degree ?? '—'}</span>
                <Dept p={p} />
                <span className="num truncate text-13 text-ink-2">{p.batch ?? '—'}</span>
                <span className="truncate text-13 text-ink-3 max-[1100px]:hidden">{p.email}</span>
                <span className="flex justify-end">
                  {canEdit && (
                    <Menu
                      align="right"
                      trigger={({ toggle: open }) => (
                        <Button size="sm" iconRight="chevDown" onClick={open}>
                          Move
                        </Button>
                      )}
                    >
                      {(close) => (
                        <>
                          {others.map((x) => (
                            <MenuItem key={x.id} icon="swap" onClick={() => (close(), moveTo([p.id], x.id))}>
                              To {Sec} {x.name}
                            </MenuItem>
                          ))}
                          <MenuItem icon="x" danger onClick={() => (close(), takeOut([p.id]))}>
                            Out of this {Sec.toLowerCase()}
                          </MenuItem>
                        </>
                      )}
                    </Menu>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {canEdit && (
        <BulkBar count={picked.size} onClear={() => setPicked(new Set())}>
          {others.length > 0 && (
            <Menu
              align="left"
              placement="top"
              dark
              trigger={({ toggle: open }) => (
                <BulkButton icon="swap" onClick={open}>
                  Move to…
                </BulkButton>
              )}
            >
              {(close) => (
                <>
                  {others.map((x) => (
                    <MenuItem key={x.id} onClick={() => (close(), moveTo([...picked], x.id))}>
                      {Sec} {x.name}
                    </MenuItem>
                  ))}
                </>
              )}
            </Menu>
          )}
          <BulkButton icon="x" onClick={() => takeOut([...picked])}>
            Out of {title}
          </BulkButton>
        </BulkBar>
      )}

      {dialog === 'rename' && <RenameDialog id={section.id} name={section.name} label={Sec} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'remove' && (
        <RemoveDialog
          id={section.id}
          title={title}
          onClose={() => setDialog(null)}
          onDone={() => {
            refresh();
            onRemoved();
          }}
        />
      )}
    </section>
  );
}

// ───────────────────────────── enroll into a section ─────────────────────────────

function EnrollInto({ section, title, all, sections, onDone }: { section: Section; title: string; all: PersonRow[]; sections: Section[]; onDone: () => void }) {
  const t = useTerm();
  const Sec = t('label.section');
  const word = t('label.student', { lower: true });
  const words = t('label.student', { plural: true, lower: true });
  const { move } = useMoves();
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'none' | 'all' | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const here = all.filter((p) => p.sectionId === section.id);
  const others = all.filter((p) => p.sectionId !== section.id);
  const loose = others.filter((p) => !sections.some((x) => x.id === p.sectionId));
  // Start on "Without a section" when there are any (a view choice, not a selection).
  const view = show ?? (loose.length ? 'none' : 'all');
  const needle = find.trim().toLowerCase();
  const shown = (view === 'none' ? loose : others).filter((p) => !needle || `${p.name} ${p.code ?? ''}`.toLowerCase().includes(needle));
  const chosen = others.filter((p) => picked.has(p.id));
  const moving = chosen.filter((p) => sections.some((x) => x.id === p.sectionId));
  const allShown = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const nameOf = (id: string | null | undefined) => {
    const x = sections.find((y) => y.id === id);
    return x ? `${Sec} ${x.name}` : null;
  };
  const enroll = () => move.mutate({ ids: chosen.map((p) => p.id), to: section.id, message: (n) => `Enrolled ${n} ${n === 1 ? word : words} in ${title}` }, { onSuccess: onDone });

  return (
    <div className="grid animate-up grid-cols-[minmax(0,1fr)_300px] items-start gap-5 max-[1180px]:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" onClick={onDone} className="inline-flex items-center gap-1 text-13 font-medium text-link hover:underline underline-offset-2">
              <Icon name="chevLeft" size={14} />
              {title}
            </button>
            <span className="text-ink-5">/</span>
            <h2 className="text-15 font-semibold text-ink">Enroll {words}</h2>
          </div>
          <CreatedStamp live />
        </div>

        {others.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-12 border border-dashed border-control-hover px-6 py-10 text-center">
            <span className="text-14 font-semibold text-ink">{all.length ? `Every ${word} of this batch is already in ${title}` : `No ${words} in this batch yet`}</span>
            {!all.length && (
              <span className="max-w-[440px] text-12 text-ink-3">
                Add them in{' '}
                <Link href="/people/import" className="font-medium text-link hover:underline underline-offset-2">
                  People → Bulk upload
                </Link>{' '}
                or one by one in People — then enroll them here.
              </span>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-[3px] rounded-9 bg-shell p-[3px]" role="radiogroup" aria-label={`Which ${words}`}>
                {(
                  [
                    ['none', `Without a ${Sec.toLowerCase()}`, loose.length],
                    ['all', `All not in ${title}`, others.length],
                  ] as const
                ).map(([k, label, n]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={view === k}
                    onClick={() => setShow(k)}
                    className={cx(
                      'inline-flex h-8 items-center gap-1.5 rounded-7 border px-3 text-13 transition-all',
                      view === k ? 'border-card bg-white font-medium text-ink shadow-[0_1px_2px_rgba(23,24,27,.08)]' : 'border-transparent text-ink-3 hover:bg-white/60 hover:text-ink',
                    )}
                  >
                    {label}
                    <span className="num text-12 font-normal text-ink-4">{n}</span>
                  </button>
                ))}
              </div>
              <div className="relative ml-auto w-[260px] max-w-full">
                <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
                <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name or roll number" aria-label={`Find a ${word}`} className="h-9! pl-8! text-13!" />
              </div>
            </div>
            <div role="table" aria-label={`Pick ${words}`} className="rounded-12 border border-hairline bg-white">
              <div role="row" className={cx(PICK_COLS, 'h-[36px] rounded-t-12 border-b border-line bg-subtle px-4 text-115 font-medium text-group')}>
                <span role="columnheader">
                  <Box
                    on={allShown}
                    label={allShown ? 'Clear these' : 'Select all shown'}
                    onClick={() =>
                      setPicked((cur) => {
                        const next = new Set(cur);
                        for (const p of shown) {
                          if (allShown) next.delete(p.id);
                          else next.add(p.id);
                        }
                        return next;
                      })
                    }
                  />
                </span>
                <span role="columnheader">S.No</span>
                <span role="columnheader">Name</span>
                <span role="columnheader">Roll number</span>
                <span role="columnheader">Degree</span>
                <span role="columnheader">Department</span>
                <span role="columnheader">{t('label.batch')}</span>
                <span role="columnheader">Now in</span>
              </div>
              {shown.length === 0 ? (
                <p className="px-4 py-4 text-12 text-ink-3">{needle ? `No ${word} matches “${find}”.` : `Everyone has a ${Sec.toLowerCase()} — switch to “All not in ${title}” to move some here.`}</p>
              ) : (
                shown.map((p, i) => {
                  const on = picked.has(p.id);
                  const from = nameOf(p.sectionId);
                  return (
                    <div
                      key={p.id}
                      role="row"
                      aria-selected={on}
                      tabIndex={0}
                      onClick={() => setPicked((cur) => toggle(cur, p.id))}
                      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), setPicked((cur) => toggle(cur, p.id)))}
                      className={cx(
                        PICK_COLS,
                        'min-h-[42px] cursor-pointer border-b border-line-soft px-4 py-1 outline-none transition-colors last:rounded-b-12 last:border-b-0 focus-visible:bg-hover',
                        on ? 'bg-accent-row' : 'hover:bg-hover',
                      )}
                    >
                      <span>
                        <Box on={on} label={`Select ${p.name}`} onClick={() => setPicked((cur) => toggle(cur, p.id))} />
                      </span>
                      <span className="num text-13 text-ink-4">{i + 1}</span>
                      <span className={cx('truncate text-13 font-medium', on ? 'text-accent-ink' : 'text-ink')}>{p.name}</span>
                      <span className="num truncate text-13 text-ink-2">{p.code ?? '—'}</span>
                      <span className="truncate text-13 text-ink-2">{p.degree ?? '—'}</span>
                      <Dept p={p} />
                      <span className="num truncate text-13 text-ink-2">{p.batch ?? '—'}</span>
                      <span className={cx('truncate text-13', from ? 'text-ink-3' : 'font-medium text-warn-text')}>{from ?? `No ${Sec.toLowerCase()}`}</span>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* What's about to happen, and the button */}
      <aside className="sticky top-4 flex flex-col gap-4 rounded-12 border border-card bg-white p-4 shadow-[0_1px_2px_rgba(23,24,27,.03)] max-[1180px]:static">
        <div className="flex flex-col gap-0.5">
          <span className="text-12 font-medium text-ink-3">Enrolling into</span>
          <span className="text-15 font-semibold text-ink">{title}</span>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-3 border-t border-line-soft pt-3.5">
          <Stat label="Selected" value={chosen.length} tone={chosen.length ? 'accent' : undefined} />
          <Stat label={`Already in`} value={here.length} />
          <Stat label="Without a section" value={chosen.length - moving.length} />
          <Stat label="Moving from another" value={moving.length} tone={moving.length ? 'warn' : undefined} />
        </dl>
        {chosen.length > 0 && (
          <div className="flex flex-wrap gap-1 border-t border-line-soft pt-3.5">
            {chosen.slice(0, 10).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPicked((cur) => toggle(cur, p.id))}
                title={`Remove ${p.name}`}
                className="inline-flex h-7 items-center gap-1 rounded-7 border border-accent/40 bg-accent-wash pl-2 pr-1.5 text-12 font-medium text-accent-ink hover:border-accent"
              >
                {p.name}
                <Icon name="x" size={11} />
              </button>
            ))}
            {chosen.length > 10 && <span className="inline-flex h-7 items-center px-1 text-12 text-ink-3">and {chosen.length - 10} more</span>}
          </div>
        )}
        {moving.length > 0 && (
          <p className="flex items-start gap-1.5 text-12 font-medium text-warn-text">
            <Icon name="warn" size={13} className="mt-px shrink-0" />
            {moving.length} {moving.length === 1 ? word : words} will move out of their current {Sec.toLowerCase()}.
          </p>
        )}
        <div className="flex flex-col gap-2 border-t border-line-soft pt-3.5">
          <Button variant="primary" disabled={!chosen.length} loading={move.isPending} onClick={enroll} className={cx('w-full', chosen.length > 0 && 'save-due')}>
            {chosen.length ? `Enroll ${chosen.length} ${chosen.length === 1 ? word : words}` : `Pick ${words} to enroll`}
          </Button>
          <Button onClick={onDone} className="w-full">
            Cancel
          </Button>
        </div>
      </aside>
    </div>
  );
}

// ───────────────────────────── without a section ─────────────────────────────

function Unplaced({
  students,
  sections,
  canEdit,
  word,
  words,
  sec,
  onPlaced,
}: {
  students: PersonRow[];
  sections: Section[];
  canEdit: boolean;
  word: string;
  words: string;
  sec: string;
  onPlaced: (sectionId: string) => void;
}) {
  const t = useTerm();
  const { move } = useMoves();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const put = (ids: string[], to: string) =>
    move.mutate(
      { ids, to, message: (n) => `Put ${n} ${n === 1 ? word : words} in ${sec} ${sections.find((x) => x.id === to)?.name}` },
      {
        onSuccess: () => {
          setPicked(new Set());
          if (ids.length === students.length) onPlaced(to);
        },
      },
    );
  const allOn = students.length > 0 && students.every((p) => picked.has(p.id));
  if (!students.length)
    return (
      <div className="flex animate-up flex-col items-center gap-1.5 rounded-12 border border-dashed border-control-hover px-6 py-10 text-center">
        <Icon name="check" size={18} className="text-accent" />
        <span className="text-14 font-semibold text-ink">Everyone has a {sec.toLowerCase()}</span>
        <span className="text-12 text-ink-3">All {words} of this batch are placed.</span>
      </div>
    );
  return (
    <section className="flex animate-up flex-col gap-3">
      <p className="text-12 text-ink-3">
        These {words} are in the batch but not in a {sec.toLowerCase()} yet — put each in one, or tick several and use the bar below.
      </p>
      <div role="table" className="rounded-12 border border-hairline bg-white">
        <div role="row" className={cx(PICK_COLS, 'h-[36px] rounded-t-12 border-b border-line bg-subtle px-4 text-115 font-medium text-group')}>
          <span role="columnheader">{canEdit && <Box on={allOn} label="Select all" onClick={() => setPicked(allOn ? new Set() : new Set(students.map((p) => p.id)))} />}</span>
          <span role="columnheader">S.No</span>
          <span role="columnheader">Name</span>
          <span role="columnheader">Roll number</span>
          <span role="columnheader">Degree</span>
          <span role="columnheader">Department</span>
          <span role="columnheader">{t('label.batch')}</span>
          <span role="columnheader" className="text-right">
            Put in
          </span>
        </div>
        {students.map((p, i) => {
          const on = picked.has(p.id);
          return (
            <div
              key={p.id}
              role="row"
              className={cx(PICK_COLS, 'min-h-[44px] border-b border-line-soft px-4 py-1 transition-colors last:rounded-b-12 last:border-b-0', on ? 'bg-accent-row' : 'hover:bg-hover')}
            >
              <span>{canEdit && <Box on={on} label={`Select ${p.name}`} onClick={() => setPicked((cur) => toggle(cur, p.id))} />}</span>
              <span className="num text-13 text-ink-4">{i + 1}</span>
              <span className="truncate text-13 font-medium text-ink">{p.name}</span>
              <span className="num truncate text-13 text-ink-2">{p.code ?? '—'}</span>
              <span className="truncate text-13 text-ink-2">{p.degree ?? '—'}</span>
              <Dept p={p} />
              <span className="num truncate text-13 text-ink-2">{p.batch ?? '—'}</span>
              <span className="flex justify-end">
                {canEdit && sections.length > 0 && (
                  <Menu
                    align="right"
                    trigger={({ toggle: open }) => (
                      <Button size="sm" iconRight="chevDown" onClick={open}>
                        Put in…
                      </Button>
                    )}
                  >
                    {(close) => (
                      <>
                        {sections.map((x) => (
                          <MenuItem key={x.id} onClick={() => (close(), put([p.id], x.id))}>
                            {sec} {x.name}
                          </MenuItem>
                        ))}
                      </>
                    )}
                  </Menu>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {canEdit && sections.length > 0 && (
        <BulkBar count={picked.size} onClear={() => setPicked(new Set())}>
          <Menu
            align="left"
            placement="top"
            dark
            trigger={({ toggle: open }) => (
              <BulkButton icon="plus" onClick={open}>
                Put in…
              </BulkButton>
            )}
          >
            {(close) => (
              <>
                {sections.map((x) => (
                  <MenuItem key={x.id} onClick={() => (close(), put([...picked], x.id))}>
                    {sec} {x.name}
                  </MenuItem>
                ))}
              </>
            )}
          </Menu>
        </BulkBar>
      )}
    </section>
  );
}

// ───────────────────────────── bits ─────────────────────────────

const LIST_COLS =
  'grid grid-cols-[28px_44px_minmax(0,1.4fr)_minmax(0,1fr)_72px_minmax(0,1.3fr)_84px_minmax(0,1.6fr)_120px] items-center gap-3 max-[1100px]:grid-cols-[28px_44px_minmax(0,1.4fr)_minmax(0,1fr)_72px_minmax(0,1.3fr)_84px_120px]';
const PICK_COLS = 'grid grid-cols-[28px_44px_minmax(0,1.5fr)_minmax(0,1fr)_72px_minmax(0,1.3fr)_84px_minmax(0,1fr)] items-center gap-3';

const toggle = (cur: Set<string>, id: string) => {
  const next = new Set(cur);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};

/** "CSE  Computer Science & Engineering" — the code, then the name (full on hover). */
function Dept({ p }: { p: PersonRow }) {
  if (!p.department) return <span className="text-13 text-ink-4">—</span>;
  return (
    <span className="flex min-w-0 items-baseline gap-1.5" title={`${p.department.code} · ${p.department.name}`}>
      <span className="shrink-0 text-13 font-medium text-ink-2">{p.department.code}</span>
      <span className="truncate text-12 text-ink-4">{p.department.name}</span>
    </span>
  );
}

function Box({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cx('flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors', on ? 'border-accent bg-accent text-white' : 'border-check bg-white hover:border-ink-4')}
    >
      {on && <Icon name="check" size={11} strokeWidth={3} />}
    </button>
  );
}

function Figure({ label, value, warn }: { label: string; value: number | null; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-12 text-ink-3">{label}</span>
      <span className={cx('num text-22 font-semibold leading-tight', warn ? 'text-warn-text' : 'text-ink')}>{value ?? '—'}</span>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'accent' | 'warn' }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-12 text-ink-3">{label}</dt>
      <dd className={cx('num text-20 font-semibold leading-tight', tone === 'accent' ? 'text-accent-ink' : tone === 'warn' ? 'text-warn-text' : 'text-ink')}>{value}</dd>
    </div>
  );
}

function RenameDialog({ id, name, label, onClose, onDone }: { id: string; name: string; label: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [v, setV] = useState(name);
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => api.patch(`/structure/sections/${id}`, { name: v.trim() }),
    onSuccess: () => {
      toast({ message: `Renamed to ${label} ${v.trim()}` });
      onDone();
      onClose();
    },
    onError: (e: Error) => setErr(e instanceof ApiError ? (e.fieldErrors.name ?? e.message) : e.message),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={420}
      title={`Rename ${label} ${name}`}
      stamp={<CreatedStamp entity={{ type: 'section', id }} />}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!v.trim() || v.trim() === name} loading={m.isPending} onClick={() => m.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <Field label={`${label} name`} required error={err ?? undefined}>
        {(fid) => (
          <Input id={fid} data-autofocus value={v} maxLength={20} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && m.mutate()} className="max-w-[220px]" />
        )}
      </Field>
    </Dialog>
  );
}

function RemoveDialog({ id, title, onClose, onDone }: { id: string; title: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.del(`/structure/sections/${id}`),
    onSuccess: () => {
      toast({ message: `${title} removed` });
      onClose();
      onDone();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Remove ${title}?`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={m.isPending} onClick={() => m.mutate()}>
            Remove
          </Button>
        </>
      }
    >
      <p className="text-13 text-ink-2">It has no students. Other sections of the batch stay as they are.</p>
    </Dialog>
  );
}
