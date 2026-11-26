'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button, CreatedStamp, Drawer, Input, Menu, MenuItem, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useTerm } from '@/lib/session';
import { batchTerms, daysBetween, deptTermOf, fmtDay, semesterProblem, semState, shiftDay, spanLabel, termOf, type SemState, type Structure, type Rights } from '@/lib/structure';
import { SemesterCourses } from './SemesterCourses';

type Batch = Structure['batches'][number];
type Degree = Structure['degrees'][number];
type Dept = Structure['departments'][number];
type Dates = { startsOn: string; endsOn: string };

const STATE: Record<SemState, { label: string; cls: string }> = {
  done: { label: 'Completed', cls: 'bg-shell text-ink-3' },
  now: { label: 'Running now', cls: 'bg-accent-wash text-accent-ink' },
  break: { label: 'Ended · break', cls: 'bg-accent-wash text-accent-ink' },
  upcoming: { label: 'Upcoming', cls: 'border border-hairline bg-white text-ink-2' },
};

const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
/** "12 Oct 2026, 12:37 PM" (college time). */
const savedAt = (iso: string) => `${dayFmt.format(new Date(iso))}, ${timeFmt.format(new Date(iso))}`;

/**
 * One semester of one batch. It has dates only once someone enables it — for the whole batch, or for some of its
 * departments (their own dates, over the batch's). The semesters before and after are drawn so the order is obvious.
 * Then the courses it teaches. ‹ › walk through the batch's semesters.
 */
export function SemesterPanel({
  s,
  b,
  degree,
  semester,
  onSemester,
  onClose,
  rights,
}: {
  s: Structure;
  b: Batch;
  degree: Degree;
  semester: number;
  onSemester: (n: number) => void;
  onClose: () => void;
  /** What this person may change: whole-batch dates (the degree's level), a department's own dates, its courses. */
  rights: Rights;
}) {
  const t = useTerm();
  const total = degree.durationYears * 2;
  const sem = t('label.semester');
  const departments = s.departments.filter((d) => s.departmentBatches.some((x) => x.batchId === b.id && x.departmentId === d.id));
  const stamp = [termOf(s, b, semester)?.startsOn, ...s.departmentTerms.filter((x) => x.batchId === b.id && x.semester === semester).map((x) => `${x.departmentId}${x.startsOn}${x.endsOn}`)].join('|');
  return (
    <Drawer
      open
      onClose={onClose}
      width={700}
      title={`${sem} ${semester}`}
      subtitle={
        <span className="num">
          {degree.shortName} · {t('label.batch')} {b.label} · Year {Math.ceil(semester / 2)} · {semester % 2 ? 'odd' : 'even'} term
        </span>
      }
      headerExtra={
        <span className="flex items-center gap-0.5">
          <span className="num mr-1.5 text-12 text-ink-4 max-[560px]:hidden">
            {semester} of {total}
          </span>
          <Button size="icon" variant="ghost" aria-label={`Previous ${sem.toLowerCase()}`} disabled={semester <= 1} onClick={() => onSemester(semester - 1)}>
            <Icon name="chevLeft" size={15} />
          </Button>
          <Button size="icon" variant="ghost" aria-label={`Next ${sem.toLowerCase()}`} disabled={semester >= total} onClick={() => onSemester(semester + 1)}>
            <Icon name="chevRight" size={15} />
          </Button>
          <span className="mx-1.5 h-4 w-px bg-line" aria-hidden="true" />
        </span>
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        <div key={`${semester}`} className="flex animate-up flex-col gap-7 px-6 pb-12 pt-5 max-[700px]:px-4">
          <DatesPart key={stamp} s={s} b={b} total={total} semester={semester} departments={departments} rights={rights} />
          <section className="flex flex-col gap-3 border-t border-line pt-6" aria-labelledby="sem-courses">
            <h3 id="sem-courses" className="text-15 font-semibold tracking-[-.01em] text-ink">
              {t('label.course', { plural: true })}
            </h3>
            <SemesterCourses departments={departments} semester={semester} canEditOf={(d) => rights.addCourse(d)} />
          </section>
        </div>
      </div>
    </Drawer>
  );
}

/** `scope` starts empty — who it's for is always chosen, like the dates. */
type Edit = { scope: 'batch' | 'depts' | null; depts: string[]; startsOn: string; endsOn: string; changing: boolean };

function DatesPart({ s, b, total, semester, departments, rights }: { s: Structure; b: Batch; total: number; semester: number; departments: Dept[]; rights: Rights }) {
  const t = useTerm();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const label = `${t('label.semester')} ${semester}`;
  const deptWord = t('label.department', { lower: true });
  const deptsWord = t('label.department', { plural: true, lower: true });
  const info = batchTerms(s, b, total)[semester - 1]!;
  const whole = info.batch;
  const savedWhole = s.terms.find((x) => x.batchId === b.id && x.semester === semester);
  const own = s.departmentTerms.filter((x) => x.batchId === b.id && x.semester === semester);
  const nothing = !info.span;
  const state = semState(b, semester, s.now.today, info.span?.endsOn);
  // Whole-batch dates need the whole degree; a department's own dates, that department (in this batch).
  const canBatch = rights.batchDates(b);
  const mineDepts = departments.filter((d) => rights.deptDates(b, d.id));
  const canEdit = canBatch || mineDepts.length > 0;
  // Only one choice of who it's for (their own departments): no chooser, it's "Some departments".
  const onlyDepts = !canBatch && mineDepts.length > 0;
  // Nothing enabled yet: the form is open with nothing chosen — who it's for and the dates are always picked.
  const [edit, setEdit] = useState<Edit | null>(nothing && canEdit ? { scope: onlyDepts ? 'depts' : null, depts: [], startsOn: '', endsOn: '', changing: false } : null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['structure'] });

  // Neighbours for a scope: the batch's dates, or a department's own over the batch's.
  const around = (deptId: string | null) => ({
    prev: semester > 1 ? (deptId ? deptTermOf(s, b, deptId, semester - 1) : termOf(s, b, semester - 1)) : null,
    next: semester < total ? (deptId ? deptTermOf(s, b, deptId, semester + 1) : termOf(s, b, semester + 1)) : null,
  });
  const v = edit ? { startsOn: edit.startsOn, endsOn: edit.endsOn } : null;
  const problems: string[] = [];
  if (edit && v) {
    if (edit.scope === 'batch') {
      const n = around(null);
      const p = semesterProblem(semester, v, n.prev, n.next);
      if (p) problems.push(p);
    } else if (edit.scope === 'depts') {
      if (!edit.depts.length) problems.push(`Pick at least one ${deptWord}.`);
      for (const id of edit.depts) {
        const n = around(id);
        const p = semesterProblem(semester, v, n.prev, n.next);
        if (p) problems.push(`${departments.find((d) => d.id === id)?.code}: ${p}`);
      }
    }
  }
  const ready = !!edit?.scope && !!v?.startsOn && !!v?.endsOn && !problems.length;

  const save = useMutation({
    mutationFn: (e: Edit) =>
      e.scope === 'batch'
        ? api.put(`/structure/batches/${b.id}/semesters/${semester}`, { startsOn: e.startsOn, endsOn: e.endsOn })
        : api.put(`/structure/batches/${b.id}/semesters/${semester}/departments`, { departmentIds: e.depts, startsOn: e.startsOn, endsOn: e.endsOn }),
    onSuccess: (_r, e) => {
      const who = e.scope === 'batch' ? `the whole ${t('label.batch', { lower: true })}` : e.depts.map((id) => departments.find((d) => d.id === id)?.code).join(', ');
      toast({ message: `${label} ${e.changing ? 'dates saved' : 'enabled'} for ${who} · ${fmtDay(e.startsOn)} – ${fmtDay(e.endsOn)}` });
      setEdit(null);
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const offWhole = useMutation({
    mutationFn: () => api.del(`/structure/batches/${b.id}/semesters/${semester}`),
    onSuccess: () => {
      const was = whole;
      toast({
        message: `${label} turned off for the whole ${t('label.batch', { lower: true })}`,
        undo: was ? () => api.put(`/structure/batches/${b.id}/semesters/${semester}`, was).then(refresh) : undefined,
      });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const offDept = useMutation({
    mutationFn: (d: { id: string; was: Dates }) => api.del(`/structure/batches/${b.id}/semesters/${semester}/departments/${d.id}`),
    onSuccess: (_r, d) => {
      const code = departments.find((x) => x.id === d.id)?.code ?? deptWord;
      toast({ message: `${label} turned off for ${code}`, undo: () => api.put(`/structure/batches/${b.id}/semesters/${semester}/departments`, { departmentIds: [d.id], ...d.was }).then(refresh) });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  // The strip shows the whole batch — or the one department being edited.
  const focusDept = edit?.scope === 'depts' && edit.depts.length === 1 ? edit.depts[0]! : null;
  const n = around(focusDept);
  const focusCur = edit && (edit.scope === 'batch' || focusDept) ? v : focusDept ? deptTermOf(s, b, focusDept, semester) : whole;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="sem-dates">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h3 id="sem-dates" className="text-15 font-semibold tracking-[-.01em] text-ink">
          Dates
        </h3>
        <span className={cx('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-12 font-medium', STATE[state].cls)}>
          {(state === 'now' || state === 'break') && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />}
          {STATE[state].label}
        </span>
      </div>

      <Timeline
        semester={semester}
        total={total}
        prev={n.prev}
        next={n.next}
        cur={focusCur && focusCur.startsOn && focusCur.endsOn ? focusCur : null}
        bad={problems.length > 0 && !!v?.startsOn && !!v?.endsOn}
        who={focusDept ? departments.find((d) => d.id === focusDept)?.code : undefined}
      />

      {/* Where it's enabled: the whole batch, then each department (once it's enabled anywhere) */}
      {!nothing && (
        <div className="overflow-hidden rounded-10 border border-hairline">
          <ScopeRow
            title={`Whole ${t('label.batch', { lower: true })}`}
            sub={departments.length === 1 ? `Its 1 ${deptWord}` : `All ${departments.length} ${deptsWord}`}
            dates={whole}
            note={whole && savedWhole?.updatedAt ? `Saved ${savedAt(savedWhole.updatedAt)}` : undefined}
            strong
          >
            {canBatch &&
              (whole ? (
                <RowMenu
                  label={`Whole ${t('label.batch', { lower: true })} options`}
                  items={[
                    { icon: 'edit', label: 'Change dates', run: () => setEdit({ scope: 'batch', depts: [], startsOn: whole.startsOn, endsOn: whole.endsOn, changing: true }) },
                    {
                      icon: 'x',
                      label: 'Turn off',
                      danger: true,
                      run: async () =>
                        (await confirm({ title: `Turn off ${label} for the whole ${t('label.batch', { lower: true })}?`, body: 'Its dates are removed — you can undo it from the message that follows.', action: 'Turn off' })) && offWhole.mutate(),
                    },
                  ]}
                />
              ) : (
                <Button size="sm" variant={edit ? 'default' : 'primary'} onClick={() => setEdit({ scope: 'batch', depts: [], startsOn: '', endsOn: '', changing: false })}>
                  Enable
                </Button>
              ))}
          </ScopeRow>
          {departments.length > 0 &&
            departments.map((d) => {
              const mine = own.find((x) => x.departmentId === d.id);
              const eff = mine ?? whole;
              return (
                <ScopeRow key={d.id} title={d.code} sub={d.name} dates={eff} source={mine ? 'own' : whole ? 'batch' : null}>
                  {rights.deptDates(b, d.id) &&
                    (mine ? (
                      <RowMenu
                        label={`${d.code} options`}
                        items={[
                          { icon: 'edit', label: 'Change its dates', run: () => setEdit({ scope: 'depts', depts: [d.id], startsOn: mine.startsOn, endsOn: mine.endsOn, changing: true }) },
                          {
                            icon: 'x',
                            label: whole ? `Use the ${t('label.batch', { lower: true })}’s dates` : 'Turn off',
                            danger: !whole,
                            // Turning it off removes its dates — ask first; going back to the batch's dates just resets.
                            run: async () =>
                              (whole || (await confirm({ title: `Turn off ${label} for ${d.code}?`, body: 'Its dates are removed — you can undo it from the message that follows.', action: 'Turn off' }))) &&
                              offDept.mutate({ id: d.id, was: { startsOn: mine.startsOn, endsOn: mine.endsOn } }),
                          },
                        ]}
                      />
                    ) : (
                      <Button size="sm" onClick={() => setEdit({ scope: 'depts', depts: [d.id], startsOn: '', endsOn: '', changing: false })}>
                        {whole ? 'Own dates' : 'Enable'}
                      </Button>
                    ))}
                </ScopeRow>
              );
            })}
        </div>
      )}

      {/* The one form: who it's for, then its dates (always picked) */}
      {edit && canEdit && (
        <div className="flex animate-up flex-col gap-3.5 rounded-10 border border-line bg-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h4 className="text-135 font-semibold text-ink">{edit.changing ? `Change ${label} dates` : `Enable ${label}`}</h4>
            {!edit.changing && <CreatedStamp live />}
          </div>
          {
            <div className="flex flex-col gap-2">
              <span className="text-12 font-medium text-ink-3">
                For <span className="text-danger">*</span>
                {onlyDepts && (
                  <span className="font-normal text-ink-4">
                    {' '}
                    · {mineDepts.length === 1 ? `your ${deptWord}` : `your ${deptsWord}`} (the whole {t('label.batch', { lower: true })} is set by whoever manages the{' '}
                    {t('label.degree', { lower: true })})
                  </span>
                )}
              </span>
              <div className={cx('flex flex-wrap gap-[3px] self-start rounded-9 bg-shell p-[3px]', onlyDepts && 'hidden')} role="radiogroup" aria-label="Who it's for">
                {(
                  [
                    ['batch', `Whole ${t('label.batch', { lower: true })}`],
                    ['depts', `Some ${deptsWord}`],
                  ] as const
                ).map(([k, text]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={edit.scope === k}
                    onClick={() => setEdit({ ...edit, scope: k, depts: k === 'depts' ? edit.depts : [] })}
                    className={cx(
                      'h-7 rounded-7 border px-3 text-125 transition-all',
                      edit.scope === k ? 'border-card bg-white font-medium text-ink shadow-[0_1px_2px_rgba(23,24,27,.08)]' : 'border-transparent text-ink-3 hover:bg-white/60 hover:text-ink',
                    )}
                  >
                    {text}
                  </button>
                ))}
              </div>
              {edit.scope === 'depts' && (
                <div className="flex animate-up flex-col gap-2 rounded-9 border border-hairline bg-white p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-12 font-medium text-ink-3">
                      Pick one or more {deptsWord}{' '}
                      <span className="num font-normal text-ink-4">
                        · {edit.depts.length} of {mineDepts.length} selected
                      </span>
                    </span>
                    {mineDepts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setEdit({ ...edit, depts: edit.depts.length === mineDepts.length ? [] : mineDepts.map((d) => d.id) })}
                        className="text-12 font-medium text-link hover:underline underline-offset-2"
                      >
                        {edit.depts.length === mineDepts.length ? 'Clear all' : 'Select all'}
                      </button>
                    )}
                  </div>
                  {/* Checkboxes — so it reads as "pick several", not "pick one". */}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5" role="group" aria-label={`Pick ${deptsWord}`}>
                    {mineDepts.map((d) => {
                      const on = edit.depts.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          title={d.name}
                          onClick={() => setEdit((cur) => (cur ? { ...cur, depts: cur.depts.includes(d.id) ? cur.depts.filter((x) => x !== d.id) : [...cur.depts, d.id] } : cur))}
                          className={cx(
                            'flex min-w-0 items-center gap-2.5 rounded-8 border px-2.5 py-2 text-left transition-colors',
                            on ? 'border-accent/50 bg-accent-wash' : 'border-control bg-white hover:border-control-hover hover:bg-hover',
                          )}
                        >
                          <span
                            className={cx(
                              'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                              on ? 'border-accent bg-accent text-white' : 'border-check bg-white',
                            )}
                            aria-hidden="true"
                          >
                            {on && <Icon name="check" size={11} strokeWidth={3} />}
                          </span>
                          <span className="flex min-w-0 flex-col leading-tight">
                            <span className={cx('text-13 font-medium', on ? 'text-accent-ink' : 'text-ink')}>{d.code}</span>
                            <span className="truncate text-115 text-ink-4">{d.name}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          }
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
              Starts
              <Input
                type="date"
                aria-label={`${label} start`}
                value={edit.startsOn}
                min={n.prev ? shiftDay(n.prev.endsOn, 1) : undefined}
                max={n.next ? shiftDay(n.next.startsOn, -2) : undefined}
                invalid={problems.some((p) => /start after/.test(p))}
                onChange={(e) => setEdit({ ...edit, startsOn: e.target.value })}
                className="h-9! w-[164px]! bg-white! text-13!"
              />
            </label>
            <span className="pb-2 text-13 text-ink-5" aria-hidden="true">
              →
            </span>
            <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
              Ends
              <Input
                type="date"
                aria-label={`${label} end`}
                value={edit.endsOn}
                min={edit.startsOn ? shiftDay(edit.startsOn, 1) : undefined}
                max={n.next ? shiftDay(n.next.startsOn, -1) : undefined}
                invalid={problems.some((p) => /end (before|after)/.test(p))}
                onChange={(e) => setEdit({ ...edit, endsOn: e.target.value })}
                className="h-9! w-[164px]! bg-white! text-13!"
              />
            </label>
            {edit.startsOn && edit.endsOn && edit.endsOn > edit.startsOn && <span className="num pb-2.5 text-12 text-ink-3">{spanLabel(edit.startsOn, edit.endsOn)}</span>}
          </div>
          {edit.startsOn && edit.endsOn && problems.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {problems.map((p) => (
                <li key={p} className="flex items-start gap-1.5 text-12 font-medium text-danger">
                  <Icon name="warn" size={13} className="mt-px shrink-0" />
                  {p}
                </li>
              ))}
            </ul>
          ) : (
            <span className="num text-12 text-ink-3">
              {!edit.scope ? 'Choose who it’s for, then pick the dates. ' : !edit.startsOn || !edit.endsOn ? 'Pick the start and end dates. ' : ''}
              {n.prev
                ? `After ${t('label.semester')} ${semester - 1} (ends ${fmtDay(n.prev.endsOn)})`
                : semester > 1
                  ? `${t('label.semester')} ${semester - 1} isn’t enabled`
                  : `The first ${t('label.semester', { lower: true })} of the ${t('label.batch', { lower: true })}`}
              {n.next ? ` · before ${t('label.semester')} ${semester + 1} (starts ${fmtDay(n.next.startsOn)})` : ''}
            </span>
          )}
          <div className="flex items-center justify-end gap-2">
            {!nothing || edit.changing ? <Button onClick={() => setEdit(null)}>Cancel</Button> : null}
            <Button variant="primary" disabled={!ready} loading={save.isPending} onClick={() => save.mutate(edit)} className={cx(ready && 'save-due')}>
              {edit.changing
                ? 'Save dates'
                : edit.scope !== 'depts'
                  ? `Enable ${label}`
                  : edit.depts.length
                    ? `Enable for ${edit.depts.length} ${edit.depts.length === 1 ? deptWord : deptsWord}`
                    : `Enable for ${deptsWord}`}
            </Button>
          </div>
        </div>
      )}
      {nothing && !canEdit && <p className="text-12 text-ink-3">Not enabled yet — whoever manages this {t('label.batch', { lower: true })} enables it with its dates.</p>}
    </section>
  );
}

function ScopeRow({
  title,
  sub,
  dates,
  source,
  note,
  strong,
  children,
}: {
  title: string;
  sub?: string;
  dates: Dates | null;
  source?: 'own' | 'batch' | null;
  note?: string;
  strong?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={cx('flex items-center gap-3 border-t border-line-soft px-3.5 py-2.5 first:border-t-0', strong && 'bg-white')}>
      <span className="flex w-[148px] shrink-0 flex-col gap-px max-[560px]:w-[96px]">
        <span className={cx('truncate text-13 text-ink', strong ? 'font-semibold' : 'font-medium')}>{title}</span>
        {sub && (
          <span className="truncate text-12 text-ink-4" title={sub}>
            {sub}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        {dates ? (
          <>
            <span className="num truncate text-13 text-ink-2">
              {fmtDay(dates.startsOn)} → {fmtDay(dates.endsOn)}
              <span className="text-ink-4"> · {spanLabel(dates.startsOn, dates.endsOn)}</span>
            </span>
            <span className={cx('text-12', source === 'own' ? 'font-medium text-accent-ink' : 'text-ink-4')}>
              {source === 'own' ? 'Its own dates' : source === 'batch' ? 'Same as the batch' : (note ?? 'Enabled')}
            </span>
          </>
        ) : (
          <span className="text-13 text-ink-4">Not enabled</span>
        )}
      </span>
      <span className="flex shrink-0 items-center">{children}</span>
    </div>
  );
}

function RowMenu({ label, items }: { label: string; items: Array<{ icon: 'edit' | 'x'; label: string; run: () => void; danger?: boolean }> }) {
  return (
    <Menu
      align="right"
      trigger={({ toggle }) => (
        <Button size="icon" variant="ghost" aria-label={label} onClick={toggle}>
          <Icon name="dots" size={14} />
        </Button>
      )}
    >
      {(close) => (
        <>
          {items.map((x) => (
            <MenuItem key={x.label} icon={x.icon} danger={x.danger} onClick={() => (close(), x.run())}>
              {x.label}
            </MenuItem>
          ))}
        </>
      )}
    </Menu>
  );
}

/** Previous · this · next semester as one strip, with the break between each. */
function Timeline({ semester, total, prev, next, cur, bad, who }: { semester: number; total: number; prev: Dates | null; next: Dates | null; cur: Dates | null; bad: boolean; who?: string }) {
  const t = useTerm();
  const sem = t('label.semester');
  const gap = (a: string, b: string) => {
    const d = daysBetween(a, b) - 1;
    return d < 0 ? 'overlaps' : d === 0 ? 'no break' : `${d}-day break`;
  };
  const ok = !!cur && cur.endsOn > cur.startsOn;
  // Only the semesters that exist: the first has nothing before it, the last nothing after.
  const cols = [semester > 1 ? 'minmax(0,1fr) auto' : '', 'minmax(0,1.5fr)', semester < total ? 'auto minmax(0,1fr)' : ''].filter(Boolean).join(' ');
  return (
    <div className="grid grid-cols-[var(--cols)] items-center gap-2 max-[560px]:grid-cols-1" style={{ ['--cols' as string]: cols }}>
      {semester > 1 && (
        <>
          <Slot title={`${sem} ${semester - 1}`} line={prev ? `ends ${fmtDay(prev.endsOn)}` : 'Not enabled'} />
          <Gap text={prev && ok ? gap(prev.endsOn, cur!.startsOn) : ''} bad={bad && !!prev && ok && cur!.startsOn <= prev.endsOn} />
        </>
      )}
      <div
        className={cx(
          'flex min-w-0 flex-col gap-0.5 rounded-10 border px-3 py-2.5',
          !cur ? 'border-dashed border-check bg-white' : bad ? 'border-danger/50 bg-danger-wash' : 'border-accent/45 bg-accent-wash',
        )}
      >
        <span className={cx('text-12 font-semibold', !cur ? 'text-ink-3' : bad ? 'text-danger' : 'text-accent-ink')}>
          {sem} {semester}
          {who ? ` · ${who}` : ''}
        </span>
        <span className={cx('num truncate text-13 font-medium', cur ? 'text-ink' : 'text-ink-4')}>
          {ok ? `${fmtDay(cur!.startsOn)} → ${fmtDay(cur!.endsOn)}` : cur ? 'Pick both dates' : 'Not enabled'}
        </span>
      </div>
      {semester < total && (
        <>
          <Gap text={next && ok ? gap(cur!.endsOn, next.startsOn) : ''} bad={bad && !!next && ok && cur!.endsOn >= next.startsOn} />
          <Slot title={`${sem} ${semester + 1}`} line={next ? `starts ${fmtDay(next.startsOn)}` : 'Not enabled'} />
        </>
      )}
    </div>
  );
}

function Slot({ title, line }: { title: string; line: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-10 border border-hairline bg-subtle px-3 py-2.5">
      <span className="text-12 font-medium text-ink-3">{title}</span>
      <span className="num truncate text-12 text-ink-2">{line}</span>
    </div>
  );
}

function Gap({ text, bad }: { text: string; bad?: boolean }) {
  return (
    <span className="flex min-w-[56px] flex-col items-center gap-1 max-[560px]:hidden" aria-hidden={!text}>
      <span className={cx('h-px w-full', bad ? 'bg-danger' : 'bg-line')} />
      <span className={cx('num whitespace-nowrap text-115', bad ? 'font-medium text-danger' : 'text-ink-4')}>{text}</span>
    </span>
  );
}
