'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, ButtonLink, CreatedStamp, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Menu, MenuItem, NamePicker, Notice, Select, SkeletonLines, Status, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { useCan, useMe, useTerm } from '@/lib/session';
import { deptTermOf, deriveBatch, fmtDay, isCurrentSection, rightsOf, sectionsInSemester, type AreaNode, type Rights, type Structure } from '@/lib/structure';
import type { CourseCard } from '@/lib/lms';
import { ReachBanner } from '@/components/structure/Places';

type Degree = Structure['degrees'][number];
type Dept = Structure['departments'][number];
type Batch = Structure['batches'][number];
type Section = Structure['sections'][number];
type T = ReturnType<typeof useTerm>;

type DialogState =
  | null
  | { kind: 'degree' | 'department' | 'import' | 'batch' }
  | { kind: 'editDept' | 'removeDept'; department: Dept }
  | { kind: 'editDegree' | 'removeDegree'; degree: Degree }
  | { kind: 'section'; batch: Batch; semester: number }
  /** `semester`: the later semester carrying it over, when it's changed from there. */
  | { kind: 'editSection'; section: Section; title: string; semester?: number }
  | { kind: 'removeSection'; section: Section; title: string; semester?: number }
  | { kind: 'removeBatch'; batch: Batch }
  | { kind: 'deptAdded'; id: string; name: string }
  | { kind: 'batchAdded'; id: string; label: string; sections: number };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (iso: string) => iso.split('-').map(Number) as [number, number, number];
/** "14 Jul" */
const shortDay = (iso: string) => `${parts(iso)[2]} ${MON[parts(iso)[1] - 1]}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function StructurePage() {
  // "View as": an admin previews exactly what someone else sees (/structure?viewAs=<person>).
  const [viewAs, setViewAs] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('viewAs')));
  const q = useQuery({ queryKey: viewAs ? ['structure', 'as', viewAs] : ['structure'], queryFn: () => api.get<Structure>('/structure', viewAs ? { viewAs } : undefined) });
  const t = useTerm();
  const can = useCan();
  const [deg, setDeg] = useState<string | null>(null);
  const [dept, setDept] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [history, setHistory] = useState(false);
  // A batch named in the address (?dept=…&batch=…) or just added: shown and flashed in the list.
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!focus) return;
    const id = setTimeout(() => setFocus(null), 2600);
    return () => clearTimeout(id);
  }, [focus]);
  // A degree just added: its tab opens and glows for a moment.
  const [newDegree, setNewDegree] = useState<string | null>(null);
  useEffect(() => {
    if (!newDegree) return;
    document.querySelector(`[data-degree="${newDegree}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
    const id = setTimeout(() => setNewDegree(null), 2200);
    return () => clearTimeout(id);
  }, [newDegree, q.data]);
  const router = useRouter();
  const [filter, setFilter] = useState('');

  const s = q.data;
  const degree = s?.degrees.find((d) => d.id === deg) ?? s?.degrees[0];
  // Newest department first.
  const depts = useMemo(() => [...(s?.departments.filter((d) => d.degreeId === degree?.id) ?? [])].reverse(), [s, degree]);
  const department = depts.find((d) => d.id === dept) ?? depts[0];
  const shown = depts.filter((d) => !filter.trim() || `${d.name} ${d.code}`.toLowerCase().includes(filter.trim().toLowerCase()));

  // What this person may change where (their roles' scope + the areas they manage; nothing while previewing).
  const r: Rights | null = s ? rightsOf(s, { peopleEdit: can('core.people.edit') }) : null;
  const exitPreview = () => {
    setViewAs(null);
    setDeg(null);
    setDept(null);
    window.history.replaceState(null, '', '/structure');
  };
  const close = () => setDialog(null);
  /** Batches a department runs (linked explicitly — a batch may have no sections). */
  const batchesOf = (d: Dept) => (s ? s.batches.filter((b) => s.departmentBatches.some((x) => x.batchId === b.id && x.departmentId === d.id)) : []);
  const studentsOf = (d: Dept) => (s ? s.sections.filter((x) => x.departmentId === d.id).reduce((a, x) => a + x.current, 0) + s.unsectioned.filter((u) => u.departmentId === d.id).reduce((a, u) => a + u.count, 0) : 0);

  const deptBatches = department ? batchesOf(department) : [];
  // Opened from a link or reloaded: pick its degree and department once (and flash the batch, if given).
  const restored = useRef(false);
  useEffect(() => {
    if (!s || restored.current) return;
    restored.current = true;
    const params = new URLSearchParams(window.location.search);
    const d = s.departments.find((x) => x.id === params.get('dept'));
    if (!d) return;
    setDeg(d.degreeId);
    setDept(d.id);
    if (params.get('batch')) setFocus(params.get('batch'));
    window.history.replaceState(null, '', viewAs ? `/structure?viewAs=${viewAs}` : '/structure');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s]);
  const running = deptBatches.filter((b) => b.status === 'ACTIVE');
  const curSections = s && department ? s.sections.filter((x) => x.departmentId === department.id && running.some((b) => b.id === x.batchId) && isCurrentSection(s, x)).length : 0;

  return (
    <>
      <PageBar
        crumbs={['Institution', 'Academic structure', ...(degree ? [degree.shortName] : []), ...(department ? [department.code] : [])]}
        actions={
          <>
            {r?.importSheet && (
              <Button size="sm" icon="upload" onClick={() => setDialog({ kind: 'import' })}>
                Import from sheet
              </Button>
            )}
            {r?.history && (
              <Button size="sm" icon="history" onClick={() => setHistory(true)}>
                History
              </Button>
            )}
          </>
        }
      />
      {/* Desktop: pinned to the viewport; the department list and the main panel scroll on their own. */}
      <div className="flex min-h-0 flex-col min-[901px]:h-[calc(var(--app-h)-70px)]">
        {s && <ReachBanner s={s} onExitPreview={exitPreview} />}
        {s && s.degrees.length > 0 && (
          <div className="flex shrink-0 items-end gap-1 border-b border-line px-5 max-[900px]:px-2">
            <div className="flex items-end gap-1 overflow-x-auto overflow-y-hidden" role="tablist" aria-label={t('label.degree', { plural: true })}>
              {s.degrees.map((d) => {
                const on = d.id === degree?.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="tab"
                    data-degree={d.id}
                    aria-selected={on}
                    onClick={() => {
                      setDeg(d.id);
                      setDept(null);
                      setFilter('');
                    }}
                    className={cx('relative -mb-px inline-flex h-11 shrink-0 items-center gap-1.5 rounded-t-8 px-3 text-13 max-[1180px]:px-2.5 transition-colors duration-700', on ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink', newDegree === d.id && 'bg-accent-row text-accent-ink')}
                  >
                    {d.shortName}
                    <span className="num text-115 font-normal text-ink-4">{s.departments.filter((x) => x.degreeId === d.id).length}</span>
                    <span aria-hidden="true" className={cx('absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-ink transition-transform duration-300', on ? 'scale-x-100' : 'scale-x-0')} />
                  </button>
                );
              })}
            </div>
            {degree && r && (r.editDegree || r.removeDegree) && (
              <div className="mb-1.5 shrink-0">
                <DegreeMenu
                  name={degree.shortName}
                  onEdit={r.editDegree ? () => setDialog({ kind: 'editDegree', degree }) : undefined}
                  onRemove={r.removeDegree ? () => setDialog({ kind: 'removeDegree', degree }) : undefined}
                />
              </div>
            )}
            {r?.addDegree && (
              <DashedAdd onClick={() => setDialog({ kind: 'degree' })} className="mb-1.5 ml-1">
                Add {t('label.degree', { lower: true })}
              </DashedAdd>
            )}
          </div>
        )}

        {q.isError ? (
          <div className="p-6">
            <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
          </div>
        ) : !s ? (
          <div className="p-6">
            <SkeletonLines rows={10} />
          </div>
        ) : s.degrees.length === 0 ? (
          <div className="flex flex-1 items-center justify-center bg-field p-6">
            <Starter
              icon="tree"
              title={`Add your first ${t('label.degree', { lower: true })}`}
              body={`A ${t('label.degree', { lower: true })} like B.E. holds ${t('label.department', { plural: true, lower: true })}. Its ${t('label.semester', { plural: true, lower: true })} come from the duration.`}
              action={r?.addDegree && <AddButton onClick={() => setDialog({ kind: 'degree' })}>Add {t('label.degree', { lower: true })}</AddButton>}
              secondary={r?.importSheet && <Button onClick={() => setDialog({ kind: 'import' })}>Import from sheet</Button>}
            />
          </div>
        ) : (
          degree && (
            <div className="flex min-h-0 flex-1 max-[1000px]:flex-col max-[1000px]:overflow-y-auto">
              {/* Departments */}
              <aside className="flex w-[268px] shrink-0 flex-col border-r border-line max-[1000px]:w-full max-[1000px]:border-b max-[1000px]:border-r-0">
                <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2.5 pt-4">
                  <span className="flex items-baseline gap-1.5 text-12 font-medium text-ink-3">
                    {t('label.department', { plural: true })}
                    <span className="num font-normal text-ink-4">{depts.length}</span>
                  </span>
                  {r?.addDepartment(degree.id) && (
                    <DashedAdd onClick={() => setDialog({ kind: 'department' })} small>
                      Add {t('label.department', { lower: true })}
                    </DashedAdd>
                  )}
                </div>
                {depts.length > 4 && (
                  <div className="relative shrink-0 px-4 pb-2">
                    <Icon name="search" size={14} className="pointer-events-none absolute left-7 top-1/2 -translate-y-[calc(50%+4px)] text-ink-4" />
                    <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${t('label.department', { plural: true, lower: true })}`} aria-label={`Filter ${t('label.department', { plural: true, lower: true })}`} className="h-9! pl-8!" />
                  </div>
                )}
                <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-4 pb-4 max-[1000px]:max-h-[300px]">
                  {shown.map((d, i) => {
                    const on = d.id === department?.id;
                    const nb = batchesOf(d).filter((b) => b.status !== 'GRADUATED').length;
                    const ns = studentsOf(d);
                    return (
                      <li key={d.id}>
                        <div
                          role="button"
                          tabIndex={0}
                          aria-current={on ? 'true' : undefined}
                          onClick={() => setDept(d.id)}
                          onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setDept(d.id))}
                          className={cx(
                            'group relative flex w-full cursor-pointer items-center gap-3 rounded-10 border px-2.5 py-2 text-left transition-all duration-150 outline-none focus-visible:shadow-focus',
                            on ? 'border-card bg-white shadow-[0_1px_2px_rgba(23,24,27,.06),0_8px_20px_-16px_rgba(23,24,27,.35)]' : 'border-transparent hover:bg-hover',
                          )}
                        >
                          {on && <span aria-hidden="true" className="absolute bottom-2.5 left-0 top-2.5 w-[2px] rounded-full bg-accent" />}
                          <DeptTile code={d.code} />
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="line-clamp-2 text-13 font-medium leading-snug text-ink" title={d.name}>
                              {d.name}
                            </span>
                            {nb ? (
                              <span className="num truncate text-12 text-ink-3">
                                {plural(nb, t('label.batch', { lower: true }), t('label.batch', { plural: true, lower: true }))} · {plural(ns, t('label.student', { lower: true }), t('label.student', { plural: true, lower: true }))}
                              </span>
                            ) : (
                              <span className="text-12 text-warn-text">
                                No {t('label.batch', { plural: true, lower: true })} yet
                                {r?.addBatch(d) && (
                                  <>
                                    {' · '}
                                    <button
                                      type="button"
                                      className="font-medium text-link hover:underline underline-offset-2"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDept(d.id);
                                        setDialog({ kind: 'batch' });
                                      }}
                                    >
                                      set up
                                    </button>
                                  </>
                                )}
                              </span>
                            )}
                          </span>
                          {r && (r.editDepartment(d) || r.removeDepartment(d)) && (
                            <span className={cx('-mr-1 shrink-0 transition-opacity duration-150', on ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[role=menu]]:opacity-100 [@media(hover:none)]:opacity-100')}>
                              <DeptMenu
                                code={d.code}
                                small
                                up={shown.length > 4 && i >= shown.length - 2}
                                onEdit={r.editDepartment(d) ? () => setDialog({ kind: 'editDept', department: d }) : undefined}
                                onRemove={r.removeDepartment(d) ? () => setDialog({ kind: 'removeDept', department: d }) : undefined}
                              />
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                  {depts.length > 0 && shown.length === 0 && <li className="px-3 py-2 text-12 text-ink-3">No match for “{filter}”.</li>}
                </ul>
              </aside>

              {/* Department */}
              <section className="flex min-h-0 min-w-0 flex-1 flex-col">
                {department ? (
                  <div key={department.id} className="min-h-0 flex-1 animate-up overflow-y-auto">
                    <div className="flex flex-col gap-5 px-7 pb-10 pt-6 max-[900px]:px-4">
                      <header className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <DeptTile code={department.code} large />
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <h2 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">{department.name}</h2>
                            <p className="text-12 text-ink-3">
                              {degree.shortName} · Regulation {degree.regulation}
                              {department.hod && ` · ${t('label.hod')} ${department.hod.name}`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {r?.editDepartment(department) && (
                            <Button icon="edit" onClick={() => setDialog({ kind: 'editDept', department })}>
                              Edit
                            </Button>
                          )}
                          {r?.removeDepartment(department) && <DeptMenu code={department.code} onRemove={() => setDialog({ kind: 'removeDept', department })} />}
                          {r?.addBatch(department) && (
                            <Button variant="primary" icon="plus" onClick={() => setDialog({ kind: 'batch' })}>
                              Add {t('label.batch', { lower: true })}
                            </Button>
                          )}
                        </div>
                      </header>

                      {/* The department's batches, each with its sections right under it (semesters live on their own page). */}
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-2.5">
                        <h3 className="flex items-baseline gap-1.5 text-135 font-semibold text-ink">
                          {t('label.batch', { plural: true })}
                          <span className="num text-12 font-normal text-ink-4">{deptBatches.length}</span>
                        </h3>
                        {deptBatches.length > 0 && (
                          <span className="text-12 text-ink-3">
                            Open a {t('label.batch', { lower: true })} for its {t('label.semester', { plural: true, lower: true })}, {t('label.section', { plural: true, lower: true })} and courses · dates are set in{' '}
                            <Link href="/semesters" className="font-medium text-link hover:underline underline-offset-2">
                              {t('label.semester', { plural: true })}
                            </Link>
                          </span>
                        )}
                      </div>

                      <BatchesPanel
                        key={department.id}
                        s={s}
                        degree={degree}
                        department={department}
                        batches={deptBatches}
                        rights={r!}
                        onDialog={setDialog}
                        focus={focus}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center p-6">
                    <Starter
                      icon="building"
                      title={`Add a ${t('label.department', { lower: true })} to ${degree.shortName}`}
                      body={`Each ${t('label.department', { lower: true })} opens its own ${t('label.batch', { plural: true, lower: true })} and ${t('label.section', { plural: true, lower: true })}.`}
                      action={r?.addDepartment(degree.id) && <AddButton onClick={() => setDialog({ kind: 'department' })}>Add {t('label.department', { lower: true })}</AddButton>}
                    />
                  </div>
                )}
              </section>
            </div>
          )
        )}
      </div>

      {s && (
        <>
          <DegreeDialog
            open={dialog?.kind === 'degree'}
            onClose={close}
            s={s}
            onCreated={(id) => {
              // The new degree opens (it has no departments yet — the page offers "Add a department").
              setDeg(id);
              setDept(null);
              setFilter('');
              setNewDegree(id);
            }}
          />
          {degree && (
            <DepartmentDialog
              open={dialog?.kind === 'department'}
              onClose={close}
              degree={degree}
              s={s}
              onCreated={(d) => {
                // The new department opens, and the next step is offered.
                setDept(d.id);
                setDialog({ kind: 'deptAdded', id: d.id, name: d.name });
              }}
            />
          )}
          {dialog?.kind === 'deptAdded' && (
            <NextStepDialog
              title={`${dialog.name} added`}
              description={`Next, add its first ${t('label.batch', { lower: true })} — you can do it now or later.`}
              steps={[
                { label: t('label.department'), detail: dialog.name, done: true },
                { label: `Add a ${t('label.batch', { lower: true })}`, detail: `One for each intake, e.g. ${degree ? deriveBatch(s.now.ayStart, degree.durationYears).label : ''}` },
                { label: t('label.section', { plural: true }), detail: `Added with the ${t('label.batch', { lower: true })}, or right under it later` },
                { label: t('label.semester', { plural: true }), detail: `Enabled with their dates and ${t('label.course', { plural: true, lower: true })} in Semesters` },
              ]}
              onLater={close}
              primary={department && r?.addBatch(department) ? { label: `Add a ${t('label.batch', { lower: true })} now`, run: () => setDialog({ kind: 'batch' }) } : undefined}
            />
          )}
          {dialog?.kind === 'batchAdded' && (
            <NextStepDialog
              title={`${t('label.batch')} ${dialog.label} added${department ? ` to ${department.code}` : ''}`}
              description={`Next, enable its ${t('label.semester', { plural: true, lower: true })} with their dates — now or later.`}
              steps={[
                { label: t('label.department'), detail: department?.name ?? '', done: true },
                { label: t('label.batch'), detail: dialog.label, done: true },
                dialog.sections > 0
                  ? { label: t('label.section', { plural: true }), detail: `${dialog.sections} added — rename or add more under the ${t('label.batch', { lower: true })}`, done: true }
                  : { label: t('label.section', { plural: true }), detail: `None yet — add them under the ${t('label.batch', { lower: true })}` },
                { label: t('label.semester', { plural: true }), detail: `Enable each one with its dates — in Semesters` },
              ]}
              onLater={close}
              primary={{
                label: 'Go to Semesters',
                run: () => {
                  const id = dialog.id;
                  close();
                  router.push(`/semesters?batch=${id}`);
                },
              }}
            />
          )}
          {dialog?.kind === 'editDegree' && <EditDegreeDialog key={dialog.degree.id} degree={dialog.degree} s={s} onClose={close} />}
          {dialog?.kind === 'removeDegree' && (
            <RemoveDegreeDialog
              key={dialog.degree.id}
              degree={dialog.degree}
              onClose={close}
              onRemoved={() => {
                // The tabs fall back to the first degree.
                setDeg(null);
                setDept(null);
                setFilter('');
                close();
              }}
            />
          )}
          {dialog?.kind === 'editDept' && <EditDepartmentDialog key={dialog.department.id} open onClose={close} department={dialog.department} s={s} />}
          {dialog?.kind === 'removeDept' && (
            <RemoveDepartmentDialog
              key={dialog.department.id}
              department={dialog.department}
              degree={s.degrees.find((d) => d.id === dialog.department.degreeId)}
              onClose={close}
              onRemoved={() => {
                // The list falls back to the degree's next department.
                setDept(null);
                setFilter('');
                close();
              }}
            />
          )}
          {degree && department && dialog?.kind === 'batch' && <BatchDialog open onClose={close} onCreated={(id, label, sections) => (setFocus(id), setDialog({ kind: 'batchAdded', id, label, sections }))} s={s} degree={degree} department={department} />}
          {department && dialog?.kind === 'section' && (
            <SectionDialog
              open
              onClose={close}
              code={department.code}
              taken={s.sections.filter((x) => x.departmentId === department.id && x.batchId === dialog.batch.id && x.semester === dialog.semester).map((x) => x.name)}
              departmentId={department.id}
              batchId={dialog.batch.id}
              semester={dialog.semester}
              label={`${department.code} · ${t('label.batch')} ${dialog.batch.label} · ${t('label.semester')} ${dialog.semester}`}
            />
          )}
          {department && dialog?.kind === 'editSection' && <EditSectionDialog key={dialog.section.id} open onClose={close} section={dialog.section} departmentId={department.id} title={dialog.title} semester={dialog.semester} />}
          {dialog?.kind === 'removeSection' && (
            <ConfirmRemove
              open
              onClose={close}
              title={dialog.semester ? `Remove ${dialog.title} from ${t('label.semester')} ${dialog.semester}?` : `Remove ${dialog.title}?`}
              body={
                dialog.semester
                  ? `${t('label.semester')} ${dialog.section.semester} keeps it. From ${t('label.semester')} ${dialog.semester} on it's gone, and its ${t('label.student', { plural: true, lower: true })} show as without a ${t('label.section', { lower: true })} there.`
                  : `The ${t('label.section', { lower: true })} has no ${t('label.student', { plural: true, lower: true })}. Other ${t('label.batch', { plural: true, lower: true })} keep theirs.`
              }
              path={`/structure/sections/${dialog.section.id}${dialog.semester ? `?semester=${dialog.semester}` : ''}`}
              success={`${dialog.title} removed`}
            />
          )}
          {department && dialog?.kind === 'removeBatch' && (
            <ConfirmRemove
              open
              onClose={close}
              title={`Remove ${t('label.batch', { lower: true })} ${dialog.batch.label} from ${department.code}?`}
              body={`Its empty ${t('label.section', { plural: true, lower: true })} in ${department.code} are removed. Other ${t('label.department', { plural: true, lower: true })} are not affected.`}
              path={`/structure/batches/${dialog.batch.id}?departmentId=${department.id}`}
              success={`${t('label.batch')} ${dialog.batch.label} removed from ${department.code}`}
            />
          )}
          <ImportDialog open={dialog?.kind === 'import'} onClose={close} />
          <HistoryDrawer open={history} onClose={() => setHistory(false)} />
        </>
      )}
    </>
  );
}

/** "+ Add degree" / "+ Add department" / "+ Add course": dashed; the plus turns on hover. Sizes match Button md / sm. */
function DashedAdd({ children, onClick, small, className }: { children: ReactNode; onClick: () => void; small?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'group inline-flex shrink-0 items-center gap-1.5 rounded-8 border border-dashed border-control-hover bg-white font-medium text-ink-2 transition-colors hover:border-ink-4 hover:text-ink',
        small ? 'h-7 px-2.5 text-125' : 'h-8 px-3 text-13',
        className,
      )}
    >
      <Icon name="plus" size={small ? 12 : 13} className="text-ink-4 transition-transform duration-300 group-hover:rotate-90 group-hover:text-ink" />
      {children}
    </button>
  );
}

/** A department's code on a soft tile — the same colour for the same code everywhere. */
const DEPT_TONES = [
  { bg: '#e6f2ef', fg: '#1d5d52' },
  { bg: '#eceffb', fg: '#3a4ba0' },
  { bg: '#fbf1e2', fg: '#8a5a14' },
  { bg: '#fbecef', fg: '#9c3550' },
  { bg: '#e8f3fa', fg: '#245e86' },
  { bg: '#f1ecfa', fg: '#5b3f9c' },
  { bg: '#eef4ee', fg: '#476a55' },
  { bg: '#f8efe9', fg: '#8f5f40' },
];
/** One type size per tile (11px in lists, 13px in headers) — wide enough for five letters, longer codes widen it. */
function DeptTile({ code, large }: { code: string; large?: boolean }) {
  const tone = DEPT_TONES[Array.from(code).reduce((a, ch) => a + ch.charCodeAt(0), 0) % DEPT_TONES.length]!;
  return (
    <span
      aria-hidden="true"
      className={cx(
        'num inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold leading-none shadow-[inset_0_0_0_1px_rgba(23,24,27,.05)]',
        large ? 'h-[42px] min-w-[48px] rounded-10 px-1 text-13' : 'h-[34px] min-w-[40px] rounded-8 px-[3px] text-11',
      )}
      style={{ background: tone.bg, color: tone.fg }}
    >
      {code}
    </span>
  );
}

/** "Added" — what was done (ticked) and what comes next, with "Later" or the next step now. */
function NextStepDialog({
  title,
  description,
  steps,
  onLater,
  primary,
}: {
  title: string;
  description: string;
  steps: Array<{ label: string; detail: string; done?: boolean }>;
  onLater: () => void;
  primary?: { label: string; run: () => void };
}) {
  const next = steps.findIndex((x) => !x.done);
  return (
    <Dialog
      open
      onClose={onLater}
      width={460}
      title={
        <span className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-white">
            <Icon name="check" size={13} strokeWidth={2.6} />
          </span>
          {title}
        </span>
      }
      description={description}
      footer={
        <>
          <Button onClick={onLater}>Later</Button>
          {primary && (
            <Button variant="primary" onClick={primary.run}>
              {primary.label}
            </Button>
          )}
        </>
      }
    >
      <ol className="flex flex-col">
        {steps.map((x, i) => (
          <li key={x.label} className="relative flex gap-3 pb-3.5 last:pb-0">
            {i < steps.length - 1 && <span aria-hidden="true" className={cx('absolute bottom-0 left-[11px] top-7 w-px', x.done ? 'bg-accent/50' : 'bg-line')} />}
            <span className={cx('relative z-[1] flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-12 font-semibold', x.done ? 'bg-accent text-white' : i === next ? 'bg-ink text-white' : 'bg-shell text-ink-3')}>
              {x.done ? <Icon name="check" size={12} strokeWidth={2.6} /> : i + 1}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5 pt-0.5">
              <span className={cx('text-13 font-medium', x.done ? 'text-ink-3' : 'text-ink')}>
                {x.label}
                {i === next && <span className="ml-2 text-115 font-medium text-accent-ink">Next</span>}
              </span>
              <span className="text-12 text-ink-3">{x.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

function AddButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button variant="primary" icon="plus" onClick={onClick}>
      {children}
    </Button>
  );
}

function Starter({ icon, title, body, action, secondary }: { icon: IconName; title: string; body: string; action?: ReactNode; secondary?: ReactNode }) {
  return (
    <div className="flex max-w-[420px] animate-up flex-col items-center gap-3 text-center">
      <span className="relative flex h-12 w-12 items-center justify-center">
        <span aria-hidden="true" className="absolute inset-0 animate-ping-soft rounded-full bg-ink/10" />
        <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-shell text-ink-2">
          <Icon name={icon} size={20} />
        </span>
      </span>
      <b className="text-15 font-semibold">{title}</b>
      <p className="text-13 text-ink-3">{body}</p>
      {(action || secondary) && (
        <div className="mt-1 flex gap-2">
          {action}
          {secondary}
        </div>
      )}
    </div>
  );
}

// ───────────── Batches & sections ─────────────

type BatchTone = 'upcoming' | 'running' | 'final' | 'graduated';
const batchTone = (b: Batch): BatchTone => (b.status === 'UPCOMING' ? 'upcoming' : b.status === 'GRADUATED' ? 'graduated' : b.isFinalYear ? 'final' : 'running');
const TONE_LABEL: Record<BatchTone, string> = { upcoming: 'Upcoming', running: 'Running', final: 'Final year', graduated: 'Completed' };

function Dot({ on }: { on?: boolean }) {
  return <span aria-hidden="true" className={cx('inline-block h-1.5 w-1.5 shrink-0 rounded-full', on ? 'bg-accent' : 'bg-ink-5')} />;
}

function BatchStatus({ b, className = 'text-13 text-ink-2' }: { b: Batch; className?: string }) {
  const tone = batchTone(b);
  return (
    <span className={cx('inline-flex items-center gap-1.5', className)}>
      <Dot on={tone === 'running' || tone === 'final'} />
      {TONE_LABEL[tone]}
    </span>
  );
}

/**
 * A batch, open: its semesters as pills. Under the one picked: its dates, its own sections (`children`) and its LMS
 * courses, when the person can see them.
 */
function BatchOpen({ s, batch, department, total, now, courses, children }: { s: Structure; batch: Batch; department: Dept; total: number; now: number; courses?: CourseCard[]; children: (sem: number) => ReactNode }) {
  const t = useTerm();
  const [sem, setSem] = useState(now);
  const mine = courses?.filter((c) => c.batch?.id === batch.id) ?? [];
  const unsorted = mine.filter((c) => !c.semester);
  const list = sem === 0 ? unsorted : mine.filter((c) => c.semester === sem);
  const term = sem ? deptTermOf(s, batch, department.id, sem) : undefined;
  const tabs = [...Array.from({ length: total }, (_, i) => i + 1), ...(unsorted.length ? [0] : [])];
  return (
    <div className="flex animate-up flex-col gap-3 border-t border-line-soft bg-subtle/60 py-3 pl-[38px] pr-4">
      <div className="flex flex-col gap-1.5">
        <div role="group" aria-label={`${t('label.semester', { plural: true })} of ${batch.label}`} className="flex flex-wrap gap-1.5">
          {tabs.map((n) => {
            const on = n === sem;
            const count = n ? mine.filter((c) => c.semester === n).length : unsorted.length;
            return (
              <button key={n} type="button" aria-pressed={on} onClick={() => setSem(n)} className={cx('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-12 font-medium transition-colors', on ? 'border-ink bg-ink text-white' : 'border-control bg-white text-ink-2 hover:border-control-hover')}>
                {n ? `Sem ${n}` : `No ${t('label.semester', { lower: true })}`}
                {count > 0 && <span className={cx('num rounded-full px-1.5 text-[11px]', on ? 'bg-white/20 text-white' : 'bg-shell text-ink-3')}>{count}</span>}
                {batch.status === 'ACTIVE' && n === now && <span className={cx('h-1.5 w-1.5 rounded-full', on ? 'bg-[#7ee2a8]' : 'bg-ok')} title={`This ${t('label.semester', { lower: true })} now`} aria-label="now" />}
              </button>
            );
          })}
        </div>
        {sem > 0 && (
          <span className="text-12 text-ink-3">
            {t('label.semester')} {sem} · {term ? `${fmtDay(term.startsOn)} – ${fmtDay(term.endsOn)}` : 'Not enabled'}
            {!term && (
              <>
                {' · '}
                <Link href={`/semesters?batch=${batch.id}`} className="font-medium text-link hover:underline underline-offset-2">
                  Set its dates
                </Link>
              </>
            )}
          </span>
        )}
      </div>
      {sem > 0 && <div className="flex flex-col gap-2">{children(sem)}</div>}
      {courses && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-baseline gap-1.5 text-13 font-semibold text-ink">
              Courses
              <span className="num text-12 font-normal text-ink-4">{list.length}</span>
            </span>
            <Link href="/lms/courses" className="text-12 font-medium text-link hover:underline underline-offset-2">
              Open Courses
            </Link>
          </div>
          {list.length ? (
            <ul className="flex flex-col rounded-10 border border-line bg-white">
              {list.map((c) => (
                <li key={c.id} className="border-b border-line-soft last:border-0">
                  <Link href={`/lms/courses/${c.id}`} className="flex items-center gap-3 px-4 py-2 hover:bg-subtle">
                    <span className="num w-[76px] shrink-0 truncate text-12 text-ink-3">{c.code}</span>
                    <span className="min-w-0 flex-1 truncate text-13 font-medium text-ink">{c.title}</span>
                    <span className="shrink-0 rounded-full bg-shell px-2 py-px text-115 font-medium text-ink-3">{c.section ? `${t('label.section')} ${c.section.name}` : `All ${t('label.section', { plural: true, lower: true })}`}</span>
                    <span className="num w-[84px] shrink-0 text-right text-12 text-ink-3 max-[700px]:hidden">{fmt.plural(c.students, t('label.student', { lower: true }), t('label.student', { plural: true, lower: true }))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-10 border border-dashed border-control-hover bg-white px-4 py-3 text-12 text-ink-3">{sem ? `No courses in ${t('label.semester')} ${sem} yet.` : 'Every course here has a semester.'}</div>
          )}
        </div>
      )}
    </div>
  );
}

// Batch · Status · Current term · Students · ⋯ — the batch's sections sit right under its row.
const COLS = 'grid grid-cols-[minmax(104px,1fr)_minmax(92px,1fr)_minmax(128px,1.5fr)_56px_28px] items-center gap-3';
// Sections table: S.No · Section · Students · Actions — evenly spaced, no wide empty gap.
const SEC_COLS = 'grid grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)_minmax(260px,1.4fr)] items-center gap-3';

function BatchesPanel({
  s,
  degree,
  department,
  batches,
  rights,
  onDialog,
  focus,
}: {
  s: Structure;
  degree: Degree;
  department: Dept;
  batches: Batch[];
  /** What the signed-in person may change where. */
  rights: Rights;
  onDialog: (d: DialogState) => void;
  /** A batch to bring into view and flash (from a link, or just added). */
  focus?: string | null;
}) {
  const t = useTerm();
  const router = useRouter();
  const can = useCan();
  const canPeople = can('core.people.view');
  // The department's LMS courses, shown under each batch's semesters (for those who can see them).
  const lmsCourses = useQuery({ queryKey: ['lms', 'courses', 'LIVE', department.id], queryFn: () => api.get<{ items: CourseCard[] }>('/lms/courses', { status: 'LIVE', departmentId: department.id }), enabled: can('lms.courses.view'), retry: false });
  const live = batches.filter((b) => b.status !== 'GRADUATED').sort((a, b) => b.admissionYear - a.admissionYear);
  const done = batches.filter((b) => b.status === 'GRADUATED').sort((a, b) => b.admissionYear - a.admissionYear);
  const [showDone, setShowDone] = useState(false);
  // Each batch opens and closes on its own (a batch just added or linked to opens).
  const [opened, setOpened] = useState<Set<string>>(() => new Set(focus ? [focus] : []));
  const flip = (id: string) =>
    setOpened((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  useEffect(() => {
    if (!focus) return;
    setOpened((cur) => new Set(cur).add(focus));
    if (done.some((b) => b.id === focus)) setShowDone(true);
    const id = setTimeout(() => document.getElementById(`batch-${focus}`)?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 120);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  if (!batches.length) {
    return (
      <div className="flex min-h-[300px] items-center justify-center rounded-12 border border-dashed border-control-hover">
        <Starter
          icon="calendar"
          title={`No ${t('label.batch', { plural: true, lower: true })} in ${department.code} yet`}
          body={`Add a ${t('label.batch', { lower: true })} for each intake — e.g. ${deriveBatch(s.now.ayStart, degree.durationYears).label} — with its ${t('label.section', { plural: true, lower: true })}. Its ${t('label.semester', { plural: true, lower: true })} are enabled in Semesters.`}
          action={rights.addBatch(department) && <AddButton onClick={() => onDialog({ kind: 'batch' })}>Add first {t('label.batch', { lower: true })}</AddButton>}
        />
      </div>
    );
  }

  const total = degree.durationYears * 2;
  const sec = t('label.section', { lower: true });
  const stud = (n: number) => plural(n, t('label.student', { lower: true }), t('label.student', { plural: true, lower: true }));
  const row = (b: Batch) => {
    const tone = batchTone(b);
    const cur = b.status === 'ACTIVE' ? b.semester : b.status === 'UPCOMING' ? 1 : total;
    const term = deptTermOf(s, b, department.id, cur);
    // Each semester has its own sections; the row counts the ones the batch uses now.
    const secs = s.sections.filter((x) => x.departmentId === department.id && x.batchId === b.id).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
    const unsectioned = s.unsectioned.find((u) => u.departmentId === department.id && u.batchId === b.id)?.count ?? 0;
    const students = secs.reduce((a, x) => a + x.current, 0) + unsectioned;
    const isOpen = opened.has(b.id);
    return (
      <div key={b.id} id={`batch-${b.id}`} className={cx('border-t border-line-soft', tone === 'graduated' && !isOpen && 'bg-subtle/50')}>
        {/* The row opens and closes its sections (its own buttons excepted) */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isOpen}
          aria-label={`${b.label} — ${isOpen ? 'hide' : 'show'} its ${t('label.section', { plural: true, lower: true })}`}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('button, a, [role=menu]')) return;
            flip(b.id);
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
              e.preventDefault();
              flip(b.id);
            }
          }}
          className={cx(
            COLS,
            'cursor-pointer px-4 py-2.5 outline-none transition-colors duration-700 hover:bg-hover focus-visible:bg-hover',
            isOpen && 'shadow-[inset_2px_0_0_#1D5D52]',
            focus === b.id && 'bg-accent-row',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Icon name="chevRight" size={14} className={cx('shrink-0 text-ink-4 transition-transform duration-200', isOpen && 'rotate-90 text-accent-ink')} />
            <span className="flex min-w-0 flex-col leading-tight">
              <b className={cx('num text-13 font-semibold', tone === 'graduated' ? 'text-ink-3' : 'text-ink')}>{b.label}</b>
              <span className="truncate text-115 text-ink-4">{secs.some((x) => isCurrentSection(s, x)) ? plural(secs.filter((x) => isCurrentSection(s, x)).length, sec, t('label.section', { plural: true, lower: true })) : `No ${t('label.section', { plural: true, lower: true })}`}</span>
            </span>
          </span>
          <BatchStatus b={b} />
          <span className={cx('num truncate text-13', term ? 'text-ink-2' : 'text-ink-4')}>{term ? `${shortDay(term.startsOn)} – ${fmtDay(term.endsOn)}` : 'Not enabled'}</span>
          <span className={cx('num text-right text-13 font-semibold', students ? 'text-ink' : 'text-ink-4')}>{students}</span>
          <span className="flex justify-end">
            <Menu
              align="right"
              trigger={({ toggle }) => (
                <Button size="icon" variant="ghost" aria-label={`${b.label} options`} onClick={toggle}>
                  <Icon name="dots" size={15} />
                </Button>
              )}
            >
              {(closeMenu) => (
                <>
                  <MenuItem
                    icon="calendar"
                    onClick={() => {
                      closeMenu();
                      router.push(`/semesters?batch=${b.id}`);
                    }}
                  >
                    {t('label.semester', { plural: true })} & {t('label.course', { plural: true, lower: true })}
                  </MenuItem>
                  {rights.removeBatch(department) && (
                    <MenuItem
                      icon="trash"
                      danger
                      disabled={students > 0}
                      hint={students > 0 ? `Has ${t('label.student', { plural: true, lower: true })}` : undefined}
                      onClick={() => {
                        closeMenu();
                        onDialog({ kind: 'removeBatch', batch: b });
                      }}
                    >
                      Remove {t('label.batch', { lower: true })}
                    </MenuItem>
                  )}
                </>
              )}
            </Menu>
          </span>
        </div>
        {/* Open: its semesters, then its sections as a proper table — "Add sections" at its top right — and the semester's courses */}
        {isOpen && (
          <BatchOpen s={s} batch={b} department={department} total={total} now={cur} courses={lmsCourses.data?.items}>
            {(sem) => {
              // Its own sections, or the ones it's carrying on from the last semester that has some.
              const inSem = sectionsInSemester(secs, sem);
              const from = inSem[0]?.semester ?? sem;
              const carried = from !== sem;
              return (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-baseline gap-1.5 text-13 font-semibold text-ink">
                      {t('label.section', { plural: true })}
                      <span className="num text-12 font-normal text-ink-4">{inSem.length}</span>
                    </span>
                    {rights.addSection(department, b.id) && tone !== 'graduated' && (
                      <Button size="sm" icon="plus" onClick={() => onDialog({ kind: 'section', batch: b, semester: sem })}>
                        Add {t('label.section', { plural: true, lower: true })}
                      </Button>
                    )}
                  </div>
                  {carried && (
                    <span className="text-12 text-ink-3">
                      Carried on from {t('label.semester')} {from}. Adding, editing or deleting here gives {t('label.semester')} {sem} its own; {t('label.semester')} {from} stays as it is.
                    </span>
                  )}
                  {inSem.length > 0 ? (
                    <div role="table" aria-label={`${b.label} ${t('label.section', { plural: true, lower: true })}`} className="rounded-10 border border-line bg-white">
                      <div role="row" className={cx(SEC_COLS, 'h-[34px] rounded-t-10 border-b border-line bg-subtle px-4 text-115 font-medium text-group')}>
                        <span role="columnheader">S.No</span>
                        <span role="columnheader">{t('label.section')}</span>
                        <span role="columnheader">{t('label.student', { plural: true })}</span>
                        <span role="columnheader">Actions</span>
                      </div>
                      {inSem.map((x, i) => {
                        const title = secTitle(t('label.section'), x.name);
                        return (
                          <div key={x.id} role="row" className={cx(SEC_COLS, 'min-h-[42px] border-b border-line-soft px-4 py-1 transition-colors last:rounded-b-10 last:border-b-0 hover:bg-hover')}>
                            <span className="num text-13 text-ink-4">{i + 1}</span>
                            <span className="truncate text-13 font-medium text-ink">{title}</span>
                            <span>
                              {x.current && canPeople ? (
                                <Link href={`/people?section=${x.id}`} title={`View ${title}’s ${t('label.student', { plural: true, lower: true })}`} className="num text-13 font-semibold text-ink underline-offset-2 hover:text-link hover:underline">
                                  {x.students}
                                </Link>
                              ) : (
                                <span className={cx('num text-13', x.students ? 'font-semibold text-ink' : 'text-ink-4')}>{x.students}</span>
                              )}
                            </span>
                            <span className="flex items-center gap-1">
                              <ButtonLink href={`/structure/enrollment?dept=${department.id}&batch=${b.id}&sem=${from}&section=${x.id}`} size="sm" icon="person">
                                {rights.enroll(department, b.id, x.id) ? 'Manage enrollment' : `View ${t('label.student', { plural: true, lower: true })}`}
                              </ButtonLink>
                                {tone !== 'graduated' && rights.editSection(department, b.id) && (
                                  <Button size="icon" variant="ghost" aria-label={`Edit ${title}`} title="Edit" onClick={() => onDialog({ kind: 'editSection', section: x, title, semester: carried ? sem : undefined })}>
                                    <Icon name="edit" size={14} />
                                  </Button>
                                )}
                                {tone !== 'graduated' && rights.removeSection(department, b.id) && (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label={`Delete ${title}`}
                                    title={carried ? (inSem.length > 1 ? 'Delete' : `The only ${sec} here — add another first, or delete it in ${t('label.semester')} ${from}`) : x.students ? `Move its ${t('label.student', { plural: true, lower: true })} first` : 'Delete'}
                                    disabled={carried ? inSem.length < 2 : x.students > 0}
                                    onClick={() => onDialog({ kind: 'removeSection', section: x, title, semester: carried ? sem : undefined })}
                                  >
                                    <Icon name="trash" size={14} />
                                  </Button>
                                )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-10 border border-dashed border-control-hover bg-white px-4 py-3 text-12 text-ink-3">
                      No {t('label.section', { plural: true, lower: true })} in {t('label.semester')} {sem} yet — add them, then enroll {t('label.student', { plural: true, lower: true })} into each.
                    </div>
                  )}
                  {unsectioned > 0 && rights.enroll(department, b.id, null) && (
                    <Link href={`/structure/enrollment?dept=${department.id}&batch=${b.id}&sem=${sem}&section=none`} className="self-start text-12 font-medium text-warn-text hover:underline underline-offset-2">
                      {stud(unsectioned)} without a {sec} — enroll them →
                    </Link>
                  )}
                </>
              );
            }}
          </BatchOpen>
        )}
      </div>
    );
  };

  const ids = [...live, ...(showDone ? done : [])].map((b) => b.id);
  const allOpen = ids.length > 0 && ids.every((id) => opened.has(id));
  return (
    <div className="flex flex-col gap-2">
    <div className="flex items-center justify-end gap-1">
      <button type="button" onClick={() => setOpened(allOpen ? new Set() : new Set(ids))} className="inline-flex h-7 items-center gap-1.5 rounded-7 px-2 text-12 font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink">
        <Icon name="chevDown" size={13} className={cx('transition-transform duration-200', allOpen && 'rotate-180')} />
        {allOpen ? 'Collapse all' : 'Expand all'}
      </button>
    </div>
    <div className="@container rounded-12 border border-hairline bg-white">
      <div>
        <div className={cx(COLS, 'h-[34px] rounded-t-12 bg-subtle px-4 text-115 font-medium text-group')}>
          <span>{t('label.batch')}</span>
          <span>Status</span>
          <span>Current term</span>
          <span className="text-right">{t('label.student', { plural: true })}</span>
          <span />
        </div>
        {live.map(row)}
        {done.length > 0 && (
          <>
            {showDone && done.map(row)}
            <button type="button" onClick={() => setShowDone((v) => !v)} className="flex w-full items-center gap-2 border-t border-line-soft px-4 py-3 text-13 text-ink-3 hover:bg-hover hover:text-ink" aria-expanded={showDone}>
              <Icon name="chevDown" size={14} className={cx('transition-transform', showDone && 'rotate-180')} />
              {showDone ? 'Hide' : 'Show'} {plural(done.length, 'completed batch', 'completed batches')}
            </button>
          </>
        )}
      </div>
    </div>
    </div>
  );
}

/** "Section A", "Section Alpha" — the name the college gave, after the word for a section (user, 2026-10-12). */
function secTitle(label: string, name: string) {
  return `${label} ${name}`;
}

/** Short badge text for a section: "A", "AL". */
const badge = (name: string) => name.slice(0, 2).toUpperCase();


/** What goes with a removal: one row per kind of thing, count on the right. */
function RemovalRows({ rows }: { rows: Array<{ label: string; count: number; detail?: string }> }) {
  if (!rows.length) return null;
  return (
    <ul className="flex flex-col divide-y divide-line-soft rounded-10 border border-line">
      {rows.map((r) => (
        <li key={r.label} className="flex items-start justify-between gap-4 px-3.5 py-2.5">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-13 text-ink">{r.label}</span>
            {r.detail && <span className="text-12 text-ink-3">{r.detail}</span>}
          </span>
          <span className="num shrink-0 text-13 font-semibold text-ink">{fmt.int(r.count)}</span>
        </li>
      ))}
    </ul>
  );
}

/** ⋯ beside the degree tabs: edit or remove the open degree (named in each item, so it's clear which). */
function DegreeMenu({ name, onEdit, onRemove }: { name: string; onEdit?: () => void; onRemove?: () => void }) {
  return (
    <Menu
      trigger={({ open, toggle }) => (
        <Button size="icon" variant="ghost" aria-label={`${name} options`} title={`${name} options`} aria-haspopup="menu" aria-expanded={open} onClick={toggle} className="h-8! w-8!">
          <Icon name="dots" size={15} />
        </Button>
      )}
    >
      {(closeMenu) => (
        <>
          {onEdit && (
            <MenuItem
              icon="edit"
              onClick={() => {
                closeMenu();
                onEdit();
              }}
            >
              Edit {name}
            </MenuItem>
          )}
          {onRemove && (
            <MenuItem
              icon="trash"
              danger
              onClick={() => {
                closeMenu();
                onRemove();
              }}
            >
              Remove {name}
            </MenuItem>
          )}
        </>
      )}
    </Menu>
  );
}

function EditDegreeDialog({ degree, s, onClose }: { degree: Degree; s: Structure; onClose: () => void }) {
  const t = useTerm();
  const start = { name: degree.name, shortName: degree.shortName, code: degree.code, durationYears: String(degree.durationYears), level: degree.level, regulation: degree.regulation ?? '' };
  const [v, setV] = useState(start);
  const set = (k: keyof typeof start, val: string) => setV((x) => ({ ...x, [k]: val }));
  const taken = useMemo(() => new Map(s.degrees.filter((d) => d.id !== degree.id).map((d) => [d.name.trim().toLowerCase(), `Already ${d.shortName}`])), [s.degrees, degree.id]);
  // Batch years (2026–2030) come from the duration, so it's fixed once a batch exists.
  const batches = s.batches.filter((b) => b.degreeId === degree.id).length;
  const dirty = (Object.keys(start) as Array<keyof typeof start>).some((k) => v[k].trim() !== start[k]);
  const valid = v.name.trim().length >= 3 && v.shortName.trim().length >= 2 && v.code.trim().length >= 2 && !!v.durationYears && !!v.level;
  const { m, err } = useStructureMutation(
    () =>
      api.patch(`/structure/degrees/${degree.id}`, {
        name: v.name.trim(),
        shortName: v.shortName.trim(),
        code: v.code.trim(),
        durationYears: Number(v.durationYears),
        level: v.level,
        regulation: v.regulation.trim() || start.regulation || '2021',
      }),
    `${v.shortName.trim()} updated`,
    onClose,
  );
  const dur = Number(v.durationYears) || 0;
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Edit ${t('label.degree', { lower: true })}`}
      description={`${degree.shortName} · ${plural(s.departments.filter((d) => d.degreeId === degree.id).length, t('label.department', { lower: true }), t('label.department', { plural: true, lower: true }))}`}
      stamp={<CreatedStamp entity={{ type: 'degree', id: degree.id }} />}
      footer={
        <>
          {!valid && <span className="mr-auto text-12 text-ink-3">Fill every required field</span>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!dirty || !valid} loading={m.isPending} onClick={() => m.mutate(undefined)} className={cx(dirty && valid && 'save-due')}>
            Save changes
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      <div className="grid grid-cols-2 gap-4">
        <Field label="Name" required error={err.name} className="col-span-2">
          {(id) => <NamePicker id={id} kind="degree_name" noun="degree" placeholder={`Select ${t('label.degree', { lower: true })}`} value={v.name} onChange={(name) => set('name', name)} taken={taken} invalid={!!err.name} />}
        </Field>
        <Field label="Short name" required error={err.shortName} help="Shown on the tabs, e.g. B.E.">
          {(id) => <Input id={id} value={v.shortName} maxLength={40} onChange={(e) => set('shortName', e.target.value)} />}
        </Field>
        <Field label="Code" required error={err.code} help="2–12 letters, digits or dots">
          {(id) => <Input id={id} value={v.code} maxLength={12} onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9.]/g, ''))} />}
        </Field>
        <Field label="Duration (years)" required error={err.durationYears} help={batches ? `Fixed — ${plural(batches, t('label.batch', { lower: true }), t('label.batch', { plural: true, lower: true }))} already use it` : undefined}>
          {(id) => (
            <Select id={id} value={v.durationYears} disabled={batches > 0} onChange={(e) => set('durationYears', e.target.value)}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Level" required error={err.level}>
          {(id) => (
            <Select id={id} value={v.level} onChange={(e) => set('level', e.target.value)}>
              {['UG', 'PG', 'Integrated', 'Diploma', 'Doctoral'].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Regulation" error={err.regulation} help="Shown with its departments, e.g. 2021">
          {(id) => <Input id={id} value={v.regulation} maxLength={20} onChange={(e) => set('regulation', e.target.value)} placeholder="2021" />}
        </Field>
      </div>
      {dur > 0 && !batches && dur !== degree.durationYears && (
        <p className="num text-12 text-ink-3">
          Becomes <b className="font-semibold text-ink">{dur * 2}</b> {t('label.semester', { plural: true, lower: true })} · a {t('label.batch', { lower: true })} admitted in 2026 becomes <b className="font-medium text-ink">{deriveBatch(2026, dur).label}</b>
        </p>
      )}
    </Dialog>
  );
}

type DegreeUsage = { students: number; staff: number; departments: string[]; batches: number; sections: number; courses: number; semesterDates: number; curricula: number };

/** Remove a degree: blocked while people are in it; otherwise lists what goes with it and asks for its name. */
function RemoveDegreeDialog({ degree, onClose, onRemoved }: { degree: Degree; onClose: () => void; onRemoved: () => void }) {
  const t = useTerm();
  const noun = (key: string, n: number) => (n === 1 ? t(key, { lower: true }) : t(key, { plural: true, lower: true }));
  const deg = t('label.degree', { lower: true });
  const u = useQuery({ queryKey: ['degree-usage', degree.id], queryFn: () => api.get<DegreeUsage>(`/structure/degrees/${degree.id}/usage`), staleTime: 0 });
  const { m, err } = useStructureMutation(() => api.del(`/structure/degrees/${degree.id}`), `${degree.shortName} removed`, onRemoved);
  const [typed, setTyped] = useState('');
  const d = u.data;
  const people = d ? d.students + d.staff : 0;
  const blocked = !!d && people > 0;
  const rows = d
    ? [
        { label: t('label.department', { plural: true }), count: d.departments.length, detail: d.departments.join(', ') },
        { label: t('label.batch', { plural: true }), count: d.batches },
        { label: t('label.section', { plural: true }), count: d.sections },
        { label: t('label.course', { plural: true }), count: d.courses },
        { label: `${t('label.semester')} dates`, count: d.semesterDates },
      ].filter((r) => r.count > 0)
    : [];
  // Something real goes with it: ask for the name, so it isn't removed by a stray click.
  const askName = rows.length > 0;
  const confirmed = !askName || typed.trim().toLowerCase() === degree.shortName.trim().toLowerCase();
  return (
    <Dialog
      open
      onClose={onClose}
      width={500}
      title={`Remove ${degree.name}?`}
      description={`${degree.shortName} · ${degree.durationYears} years · ${degree.level}`}
      footer={
        <>
          <Button onClick={onClose}>{blocked ? 'Close' : 'Cancel'}</Button>
          {!blocked && (
            <Button variant="danger" icon="trash" disabled={!d || !confirmed} loading={m.isPending} onClick={() => m.mutate(undefined)}>
              Remove {degree.shortName}
            </Button>
          )}
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      {u.isError ? (
        <Notice tone="danger">{(u.error as Error).message}</Notice>
      ) : !d ? (
        <SkeletonLines rows={4} />
      ) : blocked ? (
        <>
          <Notice tone="warn">
            <b className="font-medium">
              {[d.students > 0 && `${fmt.int(d.students)} ${noun('label.student', d.students)}`, d.staff > 0 && `${fmt.int(d.staff)} staff`].filter(Boolean).join(' and ')} {people === 1 ? 'is' : 'are'} in {degree.shortName}.
            </b>{' '}
            A {deg} can be removed only when nobody is in it — move them to another {deg} in People first.
          </Notice>
          <div className="flex flex-wrap gap-2">
            {d.students > 0 && (
              <ButtonLink href={`/people?degree=${degree.id}`} size="sm" icon="person" iconRight="chevRight">
                See the {noun('label.student', d.students)}
              </ButtonLink>
            )}
            {d.staff > 0 && (
              <ButtonLink href={`/people?group=staff&degree=${degree.id}`} size="sm" icon="person" iconRight="chevRight">
                See the staff
              </ButtonLink>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="text-13 text-ink-2">
            Nobody is in {degree.shortName}.{' '}
            {rows.length ? 'Everything under it is removed with it:' : `Nothing is set up under it yet — no ${t('label.department', { plural: true, lower: true })} or ${t('label.batch', { plural: true, lower: true })}.`}
          </p>
          <RemovalRows rows={rows} />
          {d.curricula > 0 && (
            <p className="text-12 text-ink-3">
              Its {d.curricula === 1 ? 'curriculum stays' : `${d.curricula} curricula stay`} in Regulations, no longer linked to a {t('label.department', { lower: true })}.
            </p>
          )}
          {askName && (
            <Field label={`Type ${degree.shortName} to confirm`} required>
              {(id) => <Input id={id} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={degree.shortName} autoComplete="off" className="max-w-[240px]" />}
            </Field>
          )}
          <p className="text-12 font-medium text-danger">This can’t be undone.</p>
        </>
      )}
    </Dialog>
  );
}

function EditDepartmentDialog({ open, onClose, department, s }: { open: boolean; onClose: () => void; department: Dept; s: Structure }) {
  const t = useTerm();
  const dept = t('label.department', { lower: true });
  const degree = s.degrees.find((d) => d.id === department.degreeId);
  const taken = useMemo(
    () => new Map(s.departments.filter((d) => d.degreeId === department.degreeId && d.id !== department.id).map((d) => [d.name.trim().toLowerCase(), `Already in ${degree?.shortName ?? 'this degree'}`])),
    [s.departments, department, degree],
  );
  const start = { name: department.name, code: department.code, hodId: department.hod?.id ?? '' };
  const [v, setV] = useState(start);
  // The head is one of the department's own faculty (the current head stays listed even if they moved).
  const faculty = useQuery({
    queryKey: ['structure-faculty', department.id],
    queryFn: () => api.get<{ items: Array<{ id: string; name: string; designation: string | null }> }>('/structure/faculty', { departmentId: department.id }),
  });
  const heads = useMemo(() => {
    const list = faculty.data?.items ?? [];
    return department.hod && !list.some((f) => f.id === department.hod!.id) ? [{ id: department.hod.id, name: department.hod.name, designation: null }, ...list] : list;
  }, [faculty.data, department.hod]);
  const dirty = v.name.trim() !== start.name || v.code !== start.code || v.hodId !== start.hodId;
  const valid = v.name.trim().length >= 2 && v.code.length >= 2;
  const { m, err } = useStructureMutation(
    () => api.patch(`/structure/departments/${department.id}`, { name: v.name.trim(), code: v.code, hodId: v.hodId || null }),
    `${v.name.trim()} updated`,
    onClose,
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={480}
      title={`Edit ${dept}`}
      description={degree ? `${department.code} · ${degree.shortName}` : department.code}
      stamp={<CreatedStamp entity={{ type: 'department', id: department.id }} />}
      footer={
        <>
          {!valid && <span className="mr-auto text-12 text-ink-3">Fill the name and code</span>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!dirty || !valid} loading={m.isPending} onClick={() => m.mutate(undefined)} className={cx(dirty && valid && 'save-due')}>
            Save changes
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      <Field label={`${t('label.department')} name`} required error={err.name}>
        {(id) => <NamePicker id={id} kind="department_name" noun={dept} placeholder={`Select ${dept}`} value={v.name} onChange={(name) => setV((x) => ({ ...x, name }))} taken={taken} invalid={!!err.name} />}
      </Field>
      <Field label="Code" required error={err.code} help="2–10 letters or digits — shown on tiles and lists, e.g. CSE">
        {(id) => <Input id={id} value={v.code} maxLength={10} onChange={(e) => setV((x) => ({ ...x, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }))} className="max-w-[160px]" />}
      </Field>
      <Field
        label={t('label.hod')}
        optional
        error={err.hodId}
        help={faculty.data && !heads.length ? `No faculty in ${department.code} yet — add them in People first` : `One of ${department.code}'s faculty`}
      >
        {(id) => (
          <Select id={id} value={v.hodId} disabled={faculty.isLoading || (!heads.length && !v.hodId)} onChange={(e) => setV((x) => ({ ...x, hodId: e.target.value }))} className="max-w-[320px]">
            <option value="">{faculty.isLoading ? 'Loading…' : 'Not set'}</option>
            {heads.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
                {f.designation ? ` · ${f.designation}` : ''}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </Dialog>
  );
}

/** ⋯ on a department: edit it, or remove it (the dialog says first what goes with it). */
function DeptMenu({ code, onEdit, onRemove, small, up }: { code: string; onEdit?: () => void; onRemove?: () => void; small?: boolean; up?: boolean }) {
  const t = useTerm();
  return (
    <Menu
      align="right"
      placement={up ? 'top' : 'bottom'}
      trigger={({ open, toggle }) => (
        <Button size="icon" variant="ghost" aria-label={`${code} options`} aria-haspopup="menu" aria-expanded={open} onClick={toggle} className={small ? 'h-7! w-7!' : undefined}>
          <Icon name="dots" size={15} />
        </Button>
      )}
    >
      {(closeMenu) => (
        <>
          {onEdit && (
            <MenuItem
              icon="edit"
              onClick={() => {
                closeMenu();
                onEdit();
              }}
            >
              Edit {t('label.department', { lower: true })}
            </MenuItem>
          )}
          {onRemove && (
            <MenuItem
              icon="trash"
              danger
              onClick={() => {
                closeMenu();
                onRemove();
              }}
            >
              Remove {t('label.department', { lower: true })}
            </MenuItem>
          )}
        </>
      )}
    </Menu>
  );
}

type DeptUsage = {
  students: number;
  staff: number;
  batches: Array<{ id: string; label: string; onlyHere: boolean }>;
  sections: number;
  courses: number;
  semesterDates: number;
  curricula: Array<{ id: string; programme: string; regulation: string }>;
};

/** Remove a department: blocked while people are in it; otherwise says exactly what goes with it. */
function RemoveDepartmentDialog({ department, degree, onClose, onRemoved }: { department: Dept; degree?: Degree; onClose: () => void; onRemoved: () => void }) {
  const t = useTerm();
  const noun = (key: string, n: number) => (n === 1 ? t(key, { lower: true }) : t(key, { plural: true, lower: true }));
  const dept = t('label.department', { lower: true });
  const u = useQuery({ queryKey: ['department-usage', department.id], queryFn: () => api.get<DeptUsage>(`/structure/departments/${department.id}/usage`), staleTime: 0 });
  const { m, err } = useStructureMutation(() => api.del(`/structure/departments/${department.id}`), `${department.name} removed`, onRemoved);
  const d = u.data;
  const people = d ? d.students + d.staff : 0;
  const blocked = !!d && people > 0;
  const only = d?.batches.filter((b) => b.onlyHere) ?? [];
  const shared = d?.batches.filter((b) => !b.onlyHere) ?? [];
  const rows = d
    ? [
        {
          label: t('label.batch', { plural: true }),
          count: d.batches.length,
          detail: [
            only.length > 0 && `${only.map((b) => b.label).join(', ')} — only ${department.code} runs ${only.length === 1 ? 'it, so it goes' : 'them, so they go'} too`,
            shared.length > 0 && `${shared.map((b) => b.label).join(', ')} ${shared.length === 1 ? 'stays' : 'stay'} for the other ${t('label.department', { plural: true, lower: true })}`,
          ]
            .filter(Boolean)
            .join(' · '),
        },
        { label: t('label.section', { plural: true }), count: d.sections, detail: '' },
        { label: t('label.course', { plural: true }), count: d.courses, detail: '' },
        { label: `${t('label.semester')} dates set for ${department.code} only`, count: d.semesterDates, detail: '' },
      ].filter((r) => r.count > 0)
    : [];
  return (
    <Dialog
      open
      onClose={onClose}
      width={500}
      title={`Remove ${department.name}?`}
      description={degree ? `${department.code} · ${degree.shortName}` : department.code}
      footer={
        <>
          <Button onClick={onClose}>{blocked ? 'Close' : 'Cancel'}</Button>
          {!blocked && (
            <Button variant="danger" icon="trash" disabled={!d} loading={m.isPending} onClick={() => m.mutate(undefined)}>
              Remove {department.code}
            </Button>
          )}
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      {u.isError ? (
        <Notice tone="danger">{(u.error as Error).message}</Notice>
      ) : !d ? (
        <SkeletonLines rows={4} />
      ) : blocked ? (
        <>
          <Notice tone="warn">
            <b className="font-medium">
              {[d.students > 0 && `${fmt.int(d.students)} ${noun('label.student', d.students)}`, d.staff > 0 && `${fmt.int(d.staff)} staff`].filter(Boolean).join(' and ')} {people === 1 ? 'is' : 'are'} in {department.code}.
            </b>{' '}
            A {dept} can be removed only when nobody is in it — move them to another {dept} in People first.
          </Notice>
          <div className="flex flex-wrap gap-2">
            {d.students > 0 && (
              <ButtonLink href={`/people?department=${department.id}`} size="sm" icon="person" iconRight="chevRight">
                See the {noun('label.student', d.students)}
              </ButtonLink>
            )}
            {d.staff > 0 && (
              <ButtonLink href={`/people?group=staff&department=${department.id}`} size="sm" icon="person" iconRight="chevRight">
                See the staff
              </ButtonLink>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="text-13 text-ink-2">
            Nobody is in {department.code}.{' '}
            {rows.length ? 'These are removed with it:' : `Nothing is set up under it yet — no ${t('label.batch', { plural: true, lower: true })}, ${t('label.section', { plural: true, lower: true })} or ${t('label.course', { plural: true, lower: true })}.`}
          </p>
          <RemovalRows rows={rows} />
          {d.curricula.map((c) => (
            <p key={c.id} className="text-12 text-ink-3">
              The {c.programme} curriculum ({c.regulation}) stays in Regulations, no longer linked to a {dept}.
            </p>
          ))}
          <p className="text-12 font-medium text-danger">This can’t be undone.</p>
        </>
      )}
    </Dialog>
  );
}

function ConfirmRemove({ open, onClose, title, body, path, success }: { open: boolean; onClose: () => void; title: string; body: string; path: string; success: string }) {
  const { m, err } = useStructureMutation(() => api.del(path), success, onClose);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={m.isPending} onClick={() => m.mutate(undefined)}>
            Remove
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      <p className="text-13 text-ink-2">{body}</p>
    </Dialog>
  );
}

// ───────────── Dialogs ─────────────

function useStructureMutation<T>(fn: (v: T) => Promise<unknown>, success: string, onDone: (result?: unknown) => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: fn,
    onSuccess: (result) => {
      toast({ message: success });
      setErr({});
      void qc.invalidateQueries({ queryKey: ['structure'] });
      void qc.invalidateQueries({ queryKey: ['setup'] });
      onDone(result);
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) {
        const fe = e.fieldErrors;
        const field = (e.details as { field?: string } | null)?.field;
        setErr(Object.keys(fe).length ? fe : field ? { [field]: e.message } : { _: e.message });
      } else setErr({ _: e.message });
    },
  });
  return { m, err };
}

function DegreeDialog({ open, onClose, s, onCreated }: { open: boolean; onClose: () => void; s: Structure; onCreated?: (id: string) => void }) {
  const t = useTerm();
  // Nothing chosen for you — picking a known degree name fills the rest (all can be changed).
  const blank = { code: '', name: '', shortName: '', durationYears: '', level: '' };
  const [v, setV] = useState(blank);
  // Fields the user changed by hand keep their value when another degree name is picked.
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const edit = (k: keyof typeof blank, val: string) => (setV((x) => ({ ...x, [k]: val })), setTouched((x) => new Set(x).add(k)));
  const done = () => (setV(blank), setTouched(new Set()), onClose());
  const taken = useMemo(() => new Map(s.degrees.map((d) => [d.name.trim().toLowerCase(), `Already ${d.shortName}`])), [s.degrees]);
  // What Dynamic fields says of a degree comes first; then the usual for common degrees.
  type Known = { shortName: string; code: string; durationYears: number | null; level: string | null };
  const named = useQuery({ queryKey: ['fields', 'options', 'degree_name', 'details'], queryFn: () => api.get<{ details?: Record<string, Known> }>('/fields/options', { kind: 'degree_name' }), enabled: open, staleTime: 30_000 });
  const knownOf = (name: string): Known | undefined => named.data?.details?.[name.trim().toLowerCase()] ?? DEGREE_HINTS[name.trim().toLowerCase()];
  const pickName = (name: string) => {
    const h = knownOf(name);
    setV((x) => ({
      ...x,
      name,
      shortName: touched.has('shortName') ? x.shortName : (h?.shortName ?? x.shortName),
      code: touched.has('code') ? x.code : (h?.code ?? suggestCode(name)),
      durationYears: touched.has('durationYears') ? x.durationYears : h?.durationYears ? String(h.durationYears) : x.durationYears,
      level: touched.has('level') ? x.level : (h?.level ?? x.level),
    }));
  };
  // Picked before those details had loaded: they fill in as they arrive.
  useEffect(() => {
    if (v.name) pickName(v.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [named.data]);
  const { m, err } = useStructureMutation(
    () => api.post<{ id: string }>('/structure/degrees', { ...v, durationYears: Number(v.durationYears) }),
    `${v.shortName.trim() || v.name.trim()} added — next, add its ${t('label.department', { plural: true, lower: true })}`,
    (r) => {
      const id = (r as { id?: string } | undefined)?.id;
      done();
      if (id) onCreated?.(id);
    },
  );
  const ready = v.name.trim().length >= 3 && !!v.shortName.trim() && !!v.code.trim() && !!v.durationYears && !!v.level;
  const dur = Number(v.durationYears) || 0;
  return (
    <Dialog
      open={open}
      onClose={done}
      title={`Add a ${t('label.degree', { lower: true })}`}
      stamp={<CreatedStamp live />}
      description={`${t('label.semester', { plural: true })} are generated from the duration. ${t('label.batch', { plural: true })} are added per ${t('label.department', { lower: true })}.`}
      footer={
        <>
          <Button onClick={done}>Cancel</Button>
          <Button variant="primary" disabled={!ready} loading={m.isPending} onClick={() => m.mutate(undefined)}>
            Add {t('label.degree', { lower: true })}
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      <div className="grid grid-cols-2 gap-4">
        <Field label="Name" required error={err.name} className="col-span-2" help={knownOf(v.name) ? 'Short name, code, duration and level are filled in — change them if your college differs.' : undefined}>
          {(id) => <NamePicker id={id} kind="degree_name" noun="degree" placeholder={`Select ${t('label.degree', { lower: true })}`} value={v.name} onChange={pickName} taken={taken} invalid={!!err.name} />}
        </Field>
        <Field label="Short name" required error={err.shortName}>
          {(id) => <Input id={id} value={v.shortName} onChange={(e) => edit('shortName', e.target.value)} placeholder="B.E." />}
        </Field>
        <Field label="Code" required error={err.code}>
          {(id) => <Input id={id} value={v.code} onChange={(e) => edit('code', e.target.value.toUpperCase())} placeholder="BE" />}
        </Field>
        <Field label="Duration (years)" required error={err.durationYears}>
          {(id) => (
            <Select id={id} value={v.durationYears} onChange={(e) => edit('durationYears', e.target.value)}>
              <option value="" disabled>
                Choose
              </option>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Level" required error={err.level}>
          {(id) => (
            <Select id={id} value={v.level} onChange={(e) => edit('level', e.target.value)}>
              <option value="" disabled>
                Choose
              </option>
              {['UG', 'PG', 'Integrated', 'Diploma', 'Doctoral'].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {dur > 0 && (
        <p className="num text-12 text-ink-3">
          <b className="font-semibold text-ink">{dur * 2}</b> {t('label.semester', { plural: true, lower: true })} · a {t('label.batch', { lower: true })} admitted in 2026 becomes <b className="font-medium text-ink">{deriveBatch(2026, dur).label}</b>
        </p>
      )}
    </Dialog>
  );
}

/** Picking a common degree fills its usual short name, code, length and level (all can be changed). */
const DEGREE_HINTS: Record<string, { shortName: string; code: string; durationYears: number; level: string }> = {
  'bachelor of engineering': { shortName: 'B.E.', code: 'BE', durationYears: 4, level: 'UG' },
  'bachelor of technology': { shortName: 'B.Tech', code: 'BTECH', durationYears: 4, level: 'UG' },
  'master of engineering': { shortName: 'M.E.', code: 'ME', durationYears: 2, level: 'PG' },
  'master of technology': { shortName: 'M.Tech', code: 'MTECH', durationYears: 2, level: 'PG' },
  'integrated m.tech': { shortName: 'Integrated M.Tech', code: 'IMTECH', durationYears: 5, level: 'Integrated' },
  'bachelor of science': { shortName: 'B.Sc', code: 'BSC', durationYears: 3, level: 'UG' },
  'master of science': { shortName: 'M.Sc', code: 'MSC', durationYears: 2, level: 'PG' },
  'bachelor of computer applications': { shortName: 'BCA', code: 'BCA', durationYears: 3, level: 'UG' },
  'master of computer applications': { shortName: 'MCA', code: 'MCA', durationYears: 2, level: 'PG' },
  'bachelor of business administration': { shortName: 'BBA', code: 'BBA', durationYears: 3, level: 'UG' },
  'master of business administration': { shortName: 'MBA', code: 'MBA', durationYears: 2, level: 'PG' },
  'bachelor of commerce': { shortName: 'B.Com', code: 'BCOM', durationYears: 3, level: 'UG' },
  'master of commerce': { shortName: 'M.Com', code: 'MCOM', durationYears: 2, level: 'PG' },
  'bachelor of arts': { shortName: 'B.A.', code: 'BA', durationYears: 3, level: 'UG' },
  'master of arts': { shortName: 'M.A.', code: 'MA', durationYears: 2, level: 'PG' },
  'diploma in engineering': { shortName: 'Diploma', code: 'DIP', durationYears: 3, level: 'Diploma' },
  'doctor of philosophy': { shortName: 'Ph.D', code: 'PHD', durationYears: 3, level: 'Doctoral' },
};

/** Codes colleges usually use for common departments (anything else: the initials). */
const DEPT_CODES: Record<string, string> = {
  'mechanical engineering': 'MECH',
  'civil engineering': 'CIVIL',
  'artificial intelligence & data science': 'AIDS',
  'artificial intelligence & machine learning': 'AIML',
  'computer science & business systems': 'CSBS',
  'electronics & instrumentation engineering': 'EIE',
  'chemical engineering': 'CHEM',
  'aeronautical engineering': 'AERO',
  'automobile engineering': 'AUTO',
  'mechatronics engineering': 'MCT',
  'biomedical engineering': 'BME',
  'biotechnology': 'BT',
  'management studies': 'MBA',
  'computer applications': 'MCA',
  'science & humanities': 'SH',
};
const deptCode = (name: string) => DEPT_CODES[name.trim().toLowerCase()] ?? suggestCode(name);

const STOP = new Set(['and', 'of', 'the', 'in', 'for', '&', 'with']);
/** "Computer Science & Engineering" → "CSE". */
function suggestCode(name: string) {
  const words = name.split(/[\s/-]+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  if (words.length === 1) return words[0]!.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return words.map((w) => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

function DepartmentDialog({ open, onClose, onCreated, degree, s }: { open: boolean; onClose: () => void; onCreated: (d: { id: string; name: string }) => void; degree: Degree; s: Structure }) {
  const t = useTerm();
  const taken = useMemo(() => new Map(s.departments.filter((d) => d.degreeId === degree.id).map((d) => [d.name.trim().toLowerCase(), `Already in ${degree.shortName}`])), [s.departments, degree]);
  const [v, setV] = useState({ name: '', code: '' });
  const [codeTouched, setCodeTouched] = useState(false);
  const done = (result?: unknown) => {
    setV({ name: '', code: '' });
    setCodeTouched(false);
    onClose();
    const d = result as { id?: string; name?: string } | undefined;
    if (d?.id) onCreated({ id: d.id, name: d.name ?? '' });
  };
  const { m, err } = useStructureMutation(() => api.post('/structure/departments', { degreeId: degree.id, name: v.name, code: v.code }), `${t('label.department')} ${v.name} added`, done);
  return (
    <Dialog
      open={open}
      onClose={done}
      title={`Add a ${t('label.department', { lower: true })} to ${degree.shortName}`}
      stamp={<CreatedStamp live />}
      description={`You’ll add its ${t('label.batch', { plural: true, lower: true })} and ${t('label.section', { plural: true, lower: true })} next.`}
      footer={
        <>
          <Button onClick={done}>Cancel</Button>
          <Button variant="primary" disabled={v.name.trim().length < 2 || v.code.length < 2} loading={m.isPending} onClick={() => m.mutate(undefined)}>
            Add {t('label.department', { lower: true })}
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      <Field label={`${t('label.department')} name`} required error={err.name}>
        {(id) => (
          <NamePicker
            id={id}
            kind="department_name"
            noun={t('label.department', { lower: true })}
            placeholder={`Select ${t('label.department', { lower: true })}`}
            value={v.name}
            onChange={(name) => setV({ name, code: codeTouched ? v.code : deptCode(name) })}
            taken={taken}
            invalid={!!err.name}
          />
        )}
      </Field>
      <Field label="Code" required error={err.code} help={codeTouched ? 'Short code used in section names, e.g. CSE 3A' : 'Suggested from the name — edit if your college uses another code'}>
        {(id) => (
          <Input
            id={id}
            value={v.code}
            onChange={(e) => {
              setCodeTouched(true);
              setV({ ...v, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') });
            }}
            placeholder="CSE"
            className="max-w-[160px]"
          />
        )}
      </Field>
    </Dialog>
  );
}

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

/**
 * Sections as checkboxes in order — Section A, Section B … A letter opens once the one before it is ticked, so there
 * are no gaps; unticking one clears the ones after it. Sections already in the batch show first, ticked and greyed.
 */
function LetterPicker({ letters, taken = [], count, onChange, disabled, label, optional }: { letters: string[]; taken?: string[]; count: number; onChange: (n: number) => void; disabled?: boolean; label: string; optional?: boolean }) {
  const shown = letters.slice(0, Math.min(letters.length, Math.max(8, count + 4)));
  return (
    <div className="flex flex-col gap-2">
      <div className={cx('grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-1.5 transition-opacity', disabled && 'pointer-events-none opacity-40')} role="group" aria-label={`Pick ${label.toLowerCase()}s in order`}>
        {taken.map((n) => (
          <span key={`taken-${n}`} title="Already in this batch" className="flex h-9 items-center gap-2 rounded-8 border border-line bg-shell px-2.5 text-13 text-ink-3">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] bg-ink-5 text-white" aria-hidden="true">
              <Icon name="check" size={11} strokeWidth={3} />
            </span>
            <span className="truncate">
              {label} {n}
            </span>
          </span>
        ))}
        {shown.map((n, i) => {
          const on = i < count;
          const open = i <= count;
          return (
            <button
              key={n}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={!open || disabled}
              title={!open ? `Tick ${label} ${letters[i - 1]} first` : undefined}
              onClick={() => onChange(on ? i : i + 1)}
              className={cx(
                'flex h-9 items-center gap-2 rounded-8 border px-2.5 text-left text-13 transition-all duration-150',
                on ? 'border-accent bg-accent-wash font-medium text-accent-ink shadow-[0_1px_3px_rgba(29,93,82,.18)]' : open ? 'border-control bg-white text-ink hover:border-accent/60 hover:bg-accent-row' : 'cursor-not-allowed border-line bg-subtle text-ink-5',
              )}
            >
              <span className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors', on ? 'border-accent bg-accent text-white' : open ? 'border-check bg-white' : 'border-line bg-white')} aria-hidden="true">
                {on && <Icon name="check" size={11} strokeWidth={3} />}
              </span>
              <span className="truncate">
                {label} {n}
              </span>
            </button>
          );
        })}
      </div>
      <span className="num text-12 text-ink-3">
        {count > 0 ? (
          <>
            <b className="font-semibold text-accent-ink">{count} selected</b> — {count === 1 ? `${label} ${letters[0]}` : `${label} ${letters[0]} to ${letters[count - 1]}`}. Unticking one clears the ones after it.
          </>
        ) : (
          `${optional ? `Leave empty to add them later, or tick ${label} ${letters[0]}` : `Tick ${label} ${letters[0]} first`} — the next one opens after it.`
        )}
      </span>
    </div>
  );
}

/** Segmented choice chip (one of a few), as in Add batch. */
const segChip = (on: boolean) => cx('num h-8 rounded-7 border px-3 text-13 transition-all', on ? 'border-card bg-white font-medium text-ink shadow-[0_1px_2px_rgba(23,24,27,.08)]' : 'border-transparent text-ink-3 hover:bg-white/60 hover:text-ink');

/** Add sections: the next letters as checkboxes, in order — or one with a name you type. Nothing is ticked for you. */
function SectionDialog({ open, onClose, departmentId, batchId, semester, label, taken }: { open: boolean; onClose: () => void; departmentId: string; batchId: string; semester: number; label: string; code?: string; taken: string[] }) {
  const t = useTerm();
  const Sec = t('label.section');
  const secs = t('label.section', { plural: true, lower: true });
  const [count, setCount] = useState(0);
  const [byName, setByName] = useState(false);
  const [name, setName] = useState('');
  const free = LETTERS.filter((l) => !taken.includes(l));
  const sorted = [...taken].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  const ready = byName ? !!name.trim() : count > 0;
  const what = byName ? secTitle(Sec, name.trim()) : count === 1 ? secTitle(Sec, free[0]!) : `${count} ${secs}`;
  const { m, err } = useStructureMutation(() => api.post('/structure/sections', { departmentId, batchId, semester, ...(byName ? { name: name.trim() } : { count }) }), `${what} added`, onClose);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={600}
      title={`Add ${secs}`}
      stamp={<CreatedStamp live />}
      description={label}
      footer={
        <>
          <span className="mr-auto text-12 text-ink-3">{ready ? '' : byName ? 'Type the name' : `Tick ${Sec} ${free[0] ?? ''}`}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} loading={m.isPending} onClick={() => m.mutate(undefined)}>
            {ready ? `Add ${what}` : `Add ${secs}`}
          </Button>
        </>
      }
    >
      {(err._ || err.count) && <Notice tone="danger">{err._ ?? err.count}</Notice>}
      <div className="flex flex-col gap-3">
        <span className="text-125 font-medium text-[#2B2D31]">
          {t('label.section', { plural: true })} <span className="text-danger">*</span>
        </span>
        {free.length === 0 && !byName ? (
          <span className="text-12 text-ink-3">This {t('label.batch', { lower: true })} already uses every letter — add one with its own name.</span>
        ) : byName ? (
          <Field label={`${Sec} name`} required error={err.name} help="Any name your college uses — e.g. Alpha" className="animate-up">
            {(id) => <Input id={id} data-autofocus value={name} maxLength={20} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && m.mutate(undefined)} className="max-w-[240px]" />}
          </Field>
        ) : (
          <LetterPicker letters={free} taken={sorted} count={count} onChange={setCount} label={Sec} />
        )}
        <button
          type="button"
          onClick={() => {
            setByName((v) => !v);
            setCount(0);
            setName('');
          }}
          className="self-start text-12 font-medium text-link hover:underline underline-offset-2"
        >
          {byName ? `Pick letters instead (${Sec} A, B …)` : `Use a name instead (e.g. ${Sec} Alpha)`}
        </button>
      </div>
    </Dialog>
  );
}

function BatchDialog({ open, onClose, onCreated, s, degree, department }: { open: boolean; onClose: () => void; onCreated: (batchId: string, label: string, sections: number) => void; s: Structure; degree: Degree; department: Dept }) {
  const t = useTerm();
  const taken = new Set(s.batches.filter((b) => s.departmentBatches.some((x) => x.batchId === b.id && x.departmentId === department.id)).map((b) => b.admissionYear));
  // Up to three intakes ahead, this year's, and every year still running.
  const AHEAD = 3;
  const options = Array.from({ length: degree.durationYears + AHEAD }, (_, i) => s.now.ayStart + AHEAD - i).filter((y) => !taken.has(y));
  const upcoming = options.filter((o) => o > s.now.ayStart).sort((a, b) => a - b);
  const running = options.filter((o) => o <= s.now.ayStart);
  // Nothing is picked for you: the batch is chosen; its sections are optional (none ticked = add them later).
  const [year, setYear] = useState('');
  const [count, setCount] = useState(0);
  const y = Number(year);
  const total = degree.durationYears * 2;
  const derived = year ? deriveBatch(y, degree.durationYears) : null;
  const yearOfStudy = s.now.ayStart - y + 1;
  const sem = !year || yearOfStudy < 1 ? 0 : (yearOfStudy - 1) * 2 + (s.now.oddTerm ? 1 : 2);
  const Sec = t('label.section');
  const sec = t('label.section', { lower: true });
  const secs = t('label.section', { plural: true, lower: true });
  const n = count;
  const ready = !!derived;
  const { m, err } = useStructureMutation(
    () => api.post<{ id: string }>('/structure/batches', { degreeId: degree.id, departmentId: department.id, admissionYear: y, sections: n }),
    `${t('label.batch')} ${derived?.label ?? ''} added to ${department.code}${n ? ` with ${plural(n, sec, secs)}` : ''}`,
    (r) => {
      onClose();
      const id = (r as { id?: string } | undefined)?.id;
      if (id && derived) onCreated(id, derived.label, n);
    },
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={600}
      title={`Add a ${t('label.batch', { lower: true })} · ${department.name}`}
      stamp={<CreatedStamp live />}
      description={`${degree.shortName} runs ${degree.durationYears} years · ${total} ${t('label.semester', { plural: true, lower: true })}.`}
      footer={
        <>
          <span className="mr-auto text-12 text-ink-3">{!derived ? `Choose the ${t('label.batch', { lower: true })}` : !count ? `No ${secs} yet — add them later under the ${t('label.batch', { lower: true })}` : ''}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!options.length || !ready} loading={m.isPending} onClick={() => m.mutate(undefined)}>
            {derived ? `Add ${derived.label}` : `Add ${t('label.batch', { lower: true })}`}
          </Button>
        </>
      }
    >
      {(err._ || err.admissionYear) && <Notice tone="danger">{err._ ?? err.admissionYear}</Notice>}
      {options.length === 0 ? (
        <p className="text-13 text-ink-3">
          {department.code} already has every running {t('label.batch', { lower: true })}.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {/* ① The batch */}
          <Field label={t('label.batch')} required help={derived ? (sem === 0 ? `Starts ${t('label.semester')} 1 once it’s enabled in Semesters.` : `Currently in ${t('label.semester')} ${sem} (Year ${yearOfStudy}).`) : undefined}>
            {(id) => (
              <Select id={id} value={year} onChange={(e) => setYear(e.target.value)} className="max-w-[280px]">
                <option value="" disabled>
                  Choose the {t('label.batch', { lower: true })}
                </option>
                {upcoming.length > 0 && (
                  <optgroup label="Upcoming — not started yet">
                    {upcoming.map((o) => (
                      <option key={o} value={o}>
                        {deriveBatch(o, degree.durationYears).label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {running.length > 0 && (
                  <optgroup label="Running — already studying">
                    {running.map((o) => (
                      <option key={o} value={o}>
                        {deriveBatch(o, degree.durationYears).label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </Select>
            )}
          </Field>

          {/* ② Its sections — optional, ticked in order (none = add them later under the batch) */}
          <div className="flex flex-col gap-2.5 border-t border-line-soft pt-4">
            <span className="text-125 font-medium text-[#2B2D31]">
              {t('label.section', { plural: true })} <span className="font-normal text-ink-4">· optional</span>
            </span>
            <LetterPicker letters={LETTERS} count={count} onChange={setCount} label={Sec} optional />
          </div>

          <p className="flex items-center gap-2 border-t border-line-soft pt-3 text-12 text-ink-3">
            <Icon name="calendar" size={13} className="text-ink-4" />
            Next: enable its {t('label.semester', { plural: true, lower: true })} with their dates in Semesters.
          </p>
        </div>
      )}
    </Dialog>
  );
}

function EditSectionDialog({ open, onClose, section, title, semester }: { open: boolean; onClose: () => void; section: Structure['sections'][number]; departmentId: string; title: string; semester?: number }) {
  const t = useTerm();
  const [name, setName] = useState(section.name);
  const { m, err } = useStructureMutation(() => api.patch(`/structure/sections/${section.id}`, { name: name.trim(), ...(semester ? { semester } : {}) }), `${t('label.section')} renamed to ${name.trim()}`, onClose);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={420}
      title={`Rename ${title}`}
      stamp={<CreatedStamp entity={{ type: 'section', id: section.id }} />}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim() || name.trim() === section.name} loading={m.isPending} onClick={() => m.mutate(undefined)}>
            Save
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      <Field label={`${t('label.section')} name`} required error={err.name} help={semester ? `For ${t('label.semester')} ${semester} on — ${t('label.semester')} ${section.semester} keeps its name` : 'Students stay in this section — only the name changes'}>
        {(id) => <Input id={id} data-autofocus value={name} maxLength={20} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && m.mutate(undefined)} className="max-w-[220px]" />}
      </Field>
    </Dialog>
  );
}

type ImportPreview = { importId: string; rows: number; degrees: Array<{ code: string; name: string; durationYears: number }>; departments: Array<{ degreeCode: string; code: string; name: string; sections: number }>; skipped: Array<{ row: number; reason: string }> };

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const up = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return api.upload<ImportPreview>('/structure/import', fd);
    },
    onSuccess: setPreview,
    onError: (e: Error) => setError(e.message),
  });
  const apply = useMutation({
    mutationFn: () => api.post<{ degrees: number; departments: number }>(`/structure/import/${preview!.importId}/apply`),
    onSuccess: (r) => {
      toast({ message: `Imported ${r.degrees} degrees and ${r.departments} departments` });
      void qc.invalidateQueries({ queryKey: ['structure'] });
      setPreview(null);
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });
  const sample = 'degree_code,degree_name,duration_years,department_code,department_name\nBE,Bachelor of Engineering,4,CSE,Computer Science & Engineering\nBE,,,ECE,Electronics & Communication\n';
  return (
    <Dialog
      open={open}
      onClose={() => {
        setPreview(null);
        setError(null);
        onClose();
      }}
      title="Import structure from a sheet"
      stamp={<CreatedStamp live />}
      description="CSV with one row per department. New degrees need a name and duration. Batches and sections are added per department afterwards."
      width={620}
      footer={
        preview ? (
          <>
            <Button onClick={() => setPreview(null)}>Choose another file</Button>
            <Button variant="primary" disabled={!preview.degrees.length && !preview.departments.length} loading={apply.isPending} onClick={() => apply.mutate()}>
              Import {preview.departments.length} departments
            </Button>
          </>
        ) : (
          <a className="mr-auto text-13 font-medium text-link hover:underline underline-offset-2" href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`} download="structure-template.csv">
            Download template
          </a>
        )
      }
    >
      {error && <Notice tone="danger">{error}</Notice>}
      {!preview ? (
        <button
          type="button"
          onClick={() => file.current?.click()}
          className="flex flex-col items-center gap-2 rounded-10 border border-dashed border-control-hover bg-subtle px-6 py-10 text-13 text-ink-3 hover:border-ink-4"
        >
          <Icon name="upload" size={20} />
          {up.isPending ? 'Checking…' : 'Choose a .csv file'}
          <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && up.mutate(e.target.files[0])} />
        </button>
      ) : (
        <div className="flex flex-col gap-3 text-13">
          <div className="grid grid-cols-3 rounded-10 border border-hairline">
            <div className="flex flex-col px-3.5 py-2.5">
              <span className="lbl">New degrees</span>
              <b className="num text-20 font-semibold leading-tight">{preview.degrees.length}</b>
            </div>
            <div className="flex flex-col border-l border-hairline px-3.5 py-2.5">
              <span className="lbl">New departments</span>
              <b className="num text-20 font-semibold leading-tight">{preview.departments.length}</b>
            </div>
            <div className="flex flex-col border-l border-hairline px-3.5 py-2.5">
              <span className="lbl">Skipped</span>
              <b className="num text-20 font-semibold leading-tight">{preview.skipped.length}</b>
            </div>
          </div>
          {preview.departments.slice(0, 8).map((d) => (
            <div key={`${d.degreeCode}-${d.code}`} className="flex gap-2 border-b border-line-soft pb-1.5">
              <span className="w-14 text-ink-3">{d.degreeCode}</span>
              <span className="w-14 font-medium text-ink">{d.code}</span>
              <span className="flex-1">{d.name}</span>
            </div>
          ))}
          {preview.skipped.length > 0 && (
            <Notice tone="warn">
              <div className="flex flex-col gap-1">
                {preview.skipped.slice(0, 6).map((s) => (
                  <span key={s.row}>
                    Row {s.row}: {s.reason}
                  </span>
                ))}
              </div>
            </Notice>
          )}
        </div>
      )}
    </Dialog>
  );
}

function HistoryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['structure', 'history'], queryFn: () => api.get<{ items: Array<{ id: string; actorName: string | null; summary: string | null; createdAt: string; source: string }> }>('/structure/history'), enabled: open });
  return (
    <Drawer open={open} onClose={onClose} title="Structure history" subtitle="Every change, newest first" width={520}>
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {!q.data ? (
          <SkeletonLines rows={8} />
        ) : q.data.items.length === 0 ? (
          <EmptyState title="No changes yet" compact>
            Adds, edits and imports appear here with who made them.
          </EmptyState>
        ) : (
          <ul>
            {q.data.items.map((a) => (
              <li key={a.id} className="flex flex-col gap-0.5 border-b border-line-soft py-2.5 last:border-b-0">
                <span className="text-13 text-ink-2">
                  <b className="font-medium text-ink">{a.actorName ?? 'System'}</b> {a.summary}
                </span>
                <span className="num text-12 text-ink-3">
                  {me ? fmt.dayTime(a.createdAt) : ''}
                  {a.source === 'import' && ' · import'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Drawer>
  );
}
