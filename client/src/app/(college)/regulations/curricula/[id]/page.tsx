'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Button, CreatedStamp, Dialog, ErrorState, Field, Input, Menu, MenuItem, Select, SkeletonLines, Spinner, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { CurriculumEditor } from '@/components/regulations/CurriculumEditor';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useCan } from '@/lib/session';
import { creditCheck, fmtCredits, roman, rowProblems, sumOf, semesterCredits, SOURCE_LABEL, typeLabel, type Course, type CourseChange, type Curriculum, type RegulationsData } from '@/lib/regulations';

export default function CurriculumPage() {
  return (
    <Suspense>
      <CurriculumView />
    </Suspense>
  );
}

/**
 * One department's curriculum under a regulation: its semesters and elective lists, edits, the university's updates,
 * and each course's syllabus (click a course).
 */
function CurriculumView() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const can = useCan();
  const canEdit = can('core.regulations.edit');
  const canDelete = can('core.regulations.delete');
  const q = useQuery({ queryKey: ['curriculum', id], queryFn: () => api.get<Curriculum>(`/curricula/${id}`) });
  const [draft, setDraft] = useState<Course[] | null>(null);
  const [dialog, setDialog] = useState<null | 'changes' | 'details' | 'remove'>(null);
  const c = q.data;
  const editing = draft != null;
  const courses = draft ?? c?.courses ?? [];
  const totals = useMemo(() => semesterCredits(courses), [courses]);
  const credits = Object.values(totals).reduce((a, b) => a + b, 0);
  const toFix = useMemo(() => rowProblems(courses).filter((p) => p.some((x) => x.tone === 'error')).length, [courses]);
  const dirty = editing && JSON.stringify(draft) !== JSON.stringify(c?.courses);

  useEffect(() => {
    if (params.get('changes') === '1' && c?.pending) setDialog('changes');
  }, [params, c?.pending]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['curriculum', id] });
    void qc.invalidateQueries({ queryKey: ['regulations'] });
  };
  const save = useMutation({
    mutationFn: () => api.put<Curriculum>(`/curricula/${id}`, { courses: draft }),
    onSuccess: (r) => {
      qc.setQueryData(['curriculum', id], r);
      setDraft(null);
      refresh();
      toast({ message: 'Curriculum saved' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  // The syllabus: read again from Anna University's PDF, or from an uploaded one.
  const file = useRef<HTMLInputElement>(null);
  const readSyllabus = useMutation({
    mutationFn: (pdf?: File) => {
      if (!pdf) return api.post<{ found: number; total: number }>(`/curricula/${id}/syllabus`);
      const fd = new FormData();
      fd.append('file', pdf);
      return api.upload<{ found: number; total: number }>(`/curricula/${id}/syllabus`, fd);
    },
    onSuccess: (r) => {
      refresh();
      toast({ message: `Syllabus read for ${r.found} of ${r.total} courses` });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const check = useMutation({
    mutationFn: () => api.post<{ state: string; note: string | null }>(`/curricula/${id}/check`, { force: true }),
    onSuccess: (r) => {
      refresh();
      toast({ message: r.state === 'CHANGED' ? 'Anna University changed it — review what changed' : r.state === 'FAILED' ? (r.note ?? 'Couldn’t check now') : 'No changes — it matches Anna University’s list', tone: r.state === 'FAILED' ? 'error' : undefined });
      if (r.state === 'CHANGED') setDialog('changes');
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  if (q.isError) return <div className="p-6"><ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} /></div>;
  if (!c) return <div className="p-6"><SkeletonLines rows={12} /></div>;
  const official = c.source === 'OFFICIAL';
  const creditNote = creditCheck(credits, c.statedCredits, sumOf(c.statedTotals));
  const title = c.department ? `${c.department.code} · ${c.department.name}` : c.programme;
  const withSyllabus = courses.filter((x) => x.syllabus).length;
  const getSyllabus = () => (official ? readSyllabus.mutate(undefined) : file.current?.click());

  return (
    <>
      <PageBar
        crumbs={['Institution', { label: 'Regulations', href: '/regulations' }, { label: c.regulation.code, href: `/regulations?r=${c.regulation.id}` }, c.department?.code ?? 'Curriculum']}
        actions={
          official && canEdit && !editing ? (
            <Button size="sm" icon="history" loading={check.isPending} onClick={() => check.mutate()}>
              Check for updates
            </Button>
          ) : undefined
        }
      />
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-7 pb-12 pt-6 max-[900px]:px-4">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">{title}</h1>
            <CreatedStamp entity={{ type: 'curriculum', id: c.id }} at={c.createdAt} className="order-last mt-0.5" />
            <p className="num flex flex-wrap items-center gap-x-2 text-12 text-ink-3">
              <span>{c.programme}</span>
              <span className="text-ink-5">·</span>
              <span>
                {c.regulation.code} · {c.regulation.authority}
              </span>
              <span className="text-ink-5">·</span>
              <span>
                {SOURCE_LABEL[c.source]}
                {c.fileName && c.source !== 'OFFICIAL' ? ` · ${c.fileName}` : ''}
              </span>
              {c.sourceUrl && (
                <>
                  <span className="text-ink-5">·</span>
                  <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-link hover:underline underline-offset-2">
                    Official PDF <Icon name="external" size={11} />
                  </a>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {editing ? (
              <>
                <Button onClick={() => setDraft(null)}>Discard</Button>
                <Button variant="primary" disabled={!dirty || toFix > 0} loading={save.isPending} onClick={() => save.mutate()} className={cx(dirty && !toFix && 'save-due')}>
                  Save changes
                </Button>
              </>
            ) : (
              <>
                {(canEdit || canDelete) && (
                  <Menu
                    align="right"
                    trigger={({ toggle }) => (
                      <Button size="icon" variant="ghost" aria-label="Curriculum options" onClick={toggle} className="h-8! w-8!">
                        <Icon name="dots" size={15} />
                      </Button>
                    )}
                  >
                    {(close) => (
                      <>
                        {canEdit && (
                          <MenuItem icon="edit" onClick={() => (close(), setDialog('details'))}>
                            Department & programme name
                          </MenuItem>
                        )}
                        {canEdit && (
                          <MenuItem icon="upload" onClick={() => (close(), file.current?.click())}>
                            Add the syllabus from a PDF
                          </MenuItem>
                        )}
                        {canDelete && (
                          <MenuItem icon="trash" danger onClick={() => (close(), setDialog('remove'))}>
                            Remove curriculum
                          </MenuItem>
                        )}
                      </>
                    )}
                  </Menu>
                )}
                {canEdit && (
                  <Button variant="primary" icon="edit" onClick={() => setDraft(c.courses)}>
                    Edit courses
                  </Button>
                )}
              </>
            )}
          </div>
        </header>

        {/* The university changed it: one line, with the way to see and decide. */}
        {official && !!c.pending && !editing && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-10 border border-[#efd9b0] bg-warn-wash px-4 py-3 shadow-[inset_3px_0_0_#B26B00]">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-13 font-medium text-warn-text">Anna University updated this curriculum</span>
              <span className="text-12 text-warn-text/80">{c.checkNote ?? 'The official list changed'} — nothing changes here until you apply it.</span>
            </span>
            <Button variant="primary" onClick={() => setDialog('changes')}>
              Review what changed
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-x-10 gap-y-3 border-b border-line pb-4">
          <Figure label="Semesters" value={String(Object.keys(totals).length)} />
          <Figure label="Courses" value={String(courses.filter((x) => x.semester != null).length)} />
          <Figure label="In elective lists" value={String(courses.filter((x) => x.semester == null).length)} />
          <Figure label="Credits" value={fmtCredits(credits)} note={creditNote?.text} tone={creditNote?.tone} />
          <div className="flex flex-col gap-0.5">
            <span className="text-12 text-ink-3">With syllabus</span>
            <span className="num text-22 font-semibold leading-tight text-ink">
              {withSyllabus}
              <span className="text-14 font-medium text-ink-4"> of {courses.length}</span>
            </span>
            {canEdit && !editing && (
              <button type="button" disabled={readSyllabus.isPending} onClick={getSyllabus} className="inline-flex items-center gap-1.5 self-start text-12 font-medium text-link underline-offset-2 hover:underline disabled:text-ink-3 disabled:no-underline">
                {readSyllabus.isPending ? (
                  <>
                    <Spinner size={12} /> Reading the syllabus…
                  </>
                ) : official ? (
                  withSyllabus ? 'Read again from Anna University' : 'Read it from Anna University'
                ) : withSyllabus ? (
                  'Read again from a PDF'
                ) : (
                  'Add it from a PDF'
                )}
              </button>
            )}
          </div>
          {official && (
            <div className="ml-auto flex flex-col items-end gap-0.5 text-right max-[700px]:ml-0 max-[700px]:items-start max-[700px]:text-left">
              <span className="text-12 text-ink-3">Anna University check</span>
              <span className={cx('text-12 font-medium', c.checkState === 'FAILED' ? 'text-danger' : c.pending ? 'text-warn-text' : 'text-ink-2')}>
                {c.checkState === 'FAILED' ? 'Couldn’t check — try Check for updates' : c.pending ? 'Changes waiting for you' : 'No changes'}
              </span>
              <span className="text-12 text-ink-4">{c.checkedAt ? `Last checked ${fmt.dayTime(c.checkedAt)} · every night` : 'Checked every night'}</span>
            </div>
          )}
        </div>

        {!editing && (
          <p className="-mb-1 text-12 text-ink-3">
            Click a course to see everything about it{withSyllabus ? ' — objectives, units, assessment, outcomes and books' : ''}.
          </p>
        )}
        {editing && (
          <p className="-mb-1 text-12 text-ink-3">
            Click a row to change it, “Add a course” under a semester, or ⋯ to move or remove one.{official ? ' Rows you change are marked, and Anna University’s later updates show them to you before replacing them.' : ''}
          </p>
        )}
        <CurriculumEditor
          courses={courses}
          onChange={editing ? setDraft : undefined}
          semesterCount={c.semesterCount}
          statedTotals={c.statedTotals}
          markEdits={official}
          syllabusAction={
            canEdit && !editing ? (
              <Button size="sm" icon={official ? 'download' : 'upload'} loading={readSyllabus.isPending} onClick={getSyllabus} className="mt-1">
                {official ? 'Read the syllabus from Anna University' : 'Add the syllabus from a PDF'}
              </Button>
            ) : undefined
          }
        />
        <input ref={file} type="file" accept=".pdf,application/pdf" className="hidden" onChange={(e) => (e.target.files?.[0] && readSyllabus.mutate(e.target.files[0]), (e.target.value = ''))} />
      </div>

      {dialog === 'changes' && <ChangesDialog c={c} onClose={() => (setDialog(null), params.get('changes') && router.replace(`/regulations/curricula/${id}`, { scroll: false }))} onDone={(r) => (r && qc.setQueryData(['curriculum', id], r), refresh(), setDialog(null))} />}
      {dialog === 'details' && <DetailsDialog c={c} onClose={() => setDialog(null)} onSaved={(r) => (qc.setQueryData(['curriculum', id], r), refresh(), setDialog(null))} />}
      {dialog === 'remove' && <RemoveDialog c={c} onClose={() => setDialog(null)} onDone={() => (refresh(), router.push(`/regulations?r=${c.regulation.id}`))} />}
    </>
  );
}

function Figure({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'ok' | 'off' | 'pdf' }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-12 text-ink-3">{label}</span>
      <span className="num text-22 font-semibold leading-tight text-ink">{value}</span>
      {note && <span className={cx('max-w-[300px] text-12', tone === 'off' ? 'font-medium text-danger' : tone === 'pdf' ? 'text-ink-3' : 'text-accent-ink')}>{note}</span>}
    </div>
  );
}

const FIELD: Record<string, string> = { semester: 'Semester', groupName: 'List', title: 'Title', credits: 'Credits', lectures: 'L', tutorials: 'T', practicals: 'P', category: 'Category', type: 'Type', syllabus: 'Syllabus' };
const show = (field: string, v: unknown) => (v == null || v === '' ? '—' : field === 'semester' ? `Sem ${roman(Number(v))}` : field === 'type' ? typeLabel(String(v)) : String(v));
const where = (x: Pick<CourseChange, 'semester' | 'groupName'>) => (x.semester != null ? `Sem ${roman(x.semester)}${x.groupName ? ` · ${x.groupName}` : ''}` : (x.groupName ?? 'Elective list'));

/** What Anna University changed — added, removed, changed (old → new) — then Apply or Keep my list. */
function ChangesDialog({ c, onClose, onDone }: { c: Curriculum; onClose: () => void; onDone: (r?: Curriculum) => void }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['curriculum', c.id, 'changes'], queryFn: () => api.get<{ pending: null | { foundAt: string; statedCredits: number | null; changes: CourseChange[]; courses: number; editedByYou: number } }>(`/curricula/${c.id}/changes`) });
  const apply = useMutation({ mutationFn: () => api.post<Curriculum>(`/curricula/${c.id}/apply`), onSuccess: (r) => (toast({ message: 'Updated to Anna University’s latest list' }), onDone(r)), onError: (e: Error) => toast({ message: e.message, tone: 'error' }) });
  const keep = useMutation({ mutationFn: () => api.post(`/curricula/${c.id}/keep`), onSuccess: () => (toast({ message: 'Kept your list' }), onDone()), onError: (e: Error) => toast({ message: e.message, tone: 'error' }) });
  const p = q.data?.pending;
  const groups = p ? (['added', 'removed', 'changed'] as const).map((k) => ({ k, items: p.changes.filter((x) => x.kind === k) })).filter((g) => g.items.length) : [];
  return (
    <Dialog
      open
      onClose={onClose}
      width={680}
      title="What Anna University changed"
      description={p ? `Found ${fmt.dayTime(p.foundAt)} in the official PDF · ${p.courses} courses in the new list` : undefined}
      footer={
        p ? (
          <>
            <Button onClick={() => keep.mutate()} loading={keep.isPending} disabled={apply.isPending}>
              Keep my list
            </Button>
            <Button variant="primary" onClick={() => apply.mutate()} loading={apply.isPending} disabled={keep.isPending}>
              Apply the update
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      {!q.data ? (
        <SkeletonLines rows={6} />
      ) : !p ? (
        <p className="text-13 text-ink-3">Nothing is waiting — it may have been applied already.</p>
      ) : (
        <div className="flex max-h-[calc(52*var(--vh))] flex-col gap-4 overflow-y-auto">
          {p.editedByYou > 0 && (
            <p className="flex items-start gap-1.5 text-12 font-medium text-warn-text">
              <Icon name="warn" size={13} className="mt-px" />
              Applying replaces the {p.editedByYou} {p.editedByYou === 1 ? 'row you changed' : 'rows you changed'} with the official ones.
            </p>
          )}
          {groups.map((g) => (
            <section key={g.k} className="flex flex-col gap-1.5">
              <h3 className="flex items-baseline gap-1.5 text-13 font-semibold text-ink">
                {g.k === 'added' ? 'Added' : g.k === 'removed' ? 'Removed' : 'Changed'}
                <span className="num text-12 font-normal text-ink-4">{g.items.length}</span>
              </h3>
              <ul className="overflow-hidden rounded-10 border border-hairline">
                {g.items.map((x, i) => (
                  <li key={i} className={cx('flex flex-col gap-0.5 border-t border-line-soft px-3 py-2 first:border-t-0', g.k === 'added' ? 'shadow-[inset_2px_0_0_#1D5D52]' : g.k === 'removed' ? 'shadow-[inset_2px_0_0_#B42318]' : 'shadow-[inset_2px_0_0_#B26B00]')}>
                    <span className="flex min-w-0 items-baseline gap-2 text-13">
                      <span className="num shrink-0 text-ink-3">{x.code || '—'}</span>
                      <span className={cx('min-w-0 truncate font-medium', g.k === 'removed' ? 'text-ink-3 line-through decoration-ink-5' : 'text-ink')}>{x.title}</span>
                      <span className="ml-auto shrink-0 text-12 text-ink-4">{where(x)}</span>
                    </span>
                    {x.fields?.map((f) =>
                      f.field === 'syllabus' ? (
                        <span key={f.field} className="text-12 text-ink-3">
                          Its syllabus changed in the PDF
                        </span>
                      ) : (
                        <span key={f.field} className="num text-12 text-ink-3">
                          {FIELD[f.field] ?? f.field}: <span className="text-ink-4 line-through">{show(f.field, f.before)}</span> → <span className="font-medium text-ink">{show(f.field, f.after)}</span>
                        </span>
                      ),
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}

function DetailsDialog({ c, onClose, onSaved }: { c: Curriculum; onClose: () => void; onSaved: (r: Curriculum) => void }) {
  const regs = useQuery({ queryKey: ['regulations'], queryFn: () => api.get<RegulationsData>('/regulations') });
  const [v, setV] = useState({ departmentId: c.departmentId ?? '', programme: c.programme });
  const [err, setErr] = useState<Record<string, string>>({});
  const taken = new Set(regs.data?.items.find((r) => r.id === c.regulation.id)?.curricula.filter((x) => x.id !== c.id).map((x) => x.departmentId));
  const m = useMutation({
    mutationFn: () => api.put<Curriculum>(`/curricula/${c.id}`, { departmentId: v.departmentId || null, programme: v.programme.trim() }),
    onSuccess: onSaved,
    onError: (e: Error) => setErr(e instanceof ApiError && Object.keys(e.fieldErrors).length ? e.fieldErrors : { _: e.message }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Department & programme name"
      stamp={<CreatedStamp entity={{ type: 'curriculum', id: c.id }} at={c.createdAt} />}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={v.programme.trim().length < 2} loading={m.isPending} onClick={() => m.mutate()}>
            Save
          </Button>
        </>
      }
    >
      {err._ && <p className="text-12 text-danger">{err._}</p>}
      <Field label="Department" error={err.departmentId}>
        {(id) => (
          <Select id={id} value={v.departmentId} onChange={(e) => setV({ ...v, departmentId: e.target.value })}>
            <option value="">No department</option>
            {regs.data?.departments.map((d) => (
              <option key={d.id} value={d.id} disabled={taken.has(d.id)}>
                {`${d.degree.shortName} · ${d.code} · ${d.name}${taken.has(d.id) ? ` · has its ${c.regulation.code}` : ''}`}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Programme name" required error={err.programme}>
        {(id) => <Input id={id} value={v.programme} onChange={(e) => setV({ ...v, programme: e.target.value })} />}
      </Field>
    </Dialog>
  );
}

function RemoveDialog({ c, onClose, onDone }: { c: Curriculum; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const m = useMutation({ mutationFn: () => api.del(`/curricula/${c.id}`), onSuccess: () => (toast({ message: 'Curriculum removed' }), onDone()), onError: (e: Error) => toast({ message: e.message, tone: 'error' }) });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Remove ${c.department?.code ?? 'this'} · ${c.regulation.code} curriculum?`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={m.isPending} onClick={() => m.mutate()}>
            Remove
          </Button>
        </>
      }
    >
      <p className="text-13 text-ink-2">Its {c.courses.length} courses go too. You can add it again from Anna University’s site, a PDF or Excel.</p>
    </Dialog>
  );
}
