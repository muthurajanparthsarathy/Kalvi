'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Button, CreatedStamp, Dialog, Field, Input, Menu, MenuItem, Select, Toggle } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { CourseDetail } from './CourseDetail';
import { fmtCredits, roman, rowProblems, semesterCredits, TYPE_LABEL, typeLabel, type Course, type RowProblem } from '@/lib/regulations';

/**
 * A curriculum as the university prints it: one table per semester (with its credits checked against the PDF's TOTAL
 * line), Honours / Minor groups under their semester, then the elective lists. Read-only, or editable when `onChange`
 * is given: click a row to change it, "+ Add course" under a table, ⋯ to move or remove. Rows that must be fixed are red.
 * Read-only, a row opens the course's details and syllabus (⋯ → Course details while editing).
 */
export function CurriculumEditor({
  courses,
  onChange,
  semesterCount,
  statedTotals,
  markEdits,
  highlight,
  syllabusAction,
}: {
  courses: Course[];
  onChange?: (next: Course[]) => void;
  semesterCount: number;
  statedTotals?: Record<string, number> | null;
  /** Rows read from the official list are marked "Changed" once edited. */
  markEdits?: boolean;
  /** Indexes to flash (just added / moved). */
  highlight?: Set<number>;
  /** On a course without its syllabus: how to get it (e.g. "Read the syllabus"). */
  syllabusAction?: ReactNode;
}) {
  const editable = !!onChange;
  const [q, setQ] = useState('');
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ index: number | null; draft: Course } | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const problems = useMemo(() => rowProblems(courses), [courses]);
  const totals = useMemo(() => semesterCredits(courses), [courses]);
  const needle = q.trim().toLowerCase();
  const match = (c: Course) => !needle || `${c.code} ${c.title} ${c.category ?? ''}`.toLowerCase().includes(needle);

  const indexed = courses.map((c, i) => ({ c, i }));
  const maxSem = Math.max(semesterCount, ...courses.map((c) => c.semester ?? 0));
  const lists = [...new Set(courses.filter((c) => c.semester == null).map((c) => c.groupName ?? ''))];
  const sections: Array<{ key: string; title: string; semester: number | null; list: string | null }> = [
    ...Array.from({ length: maxSem }, (_, k) => ({ key: `s${k + 1}`, title: `Semester ${roman(k + 1)}`, semester: k + 1, list: null })),
    ...lists.map((l) => ({ key: `l:${l}`, title: l || 'Elective list', semester: null, list: l })),
  ];
  const allKeys = sections.map((s) => s.key);
  // Rows in the order they're shown — the details panel walks through them.
  const order = sections.flatMap((s) => {
    const mine = indexed.filter(({ c }) => (s.semester != null ? c.semester === s.semester : c.semester == null && (c.groupName ?? '') === s.list));
    const groups = s.semester != null ? [...new Set(mine.filter(({ c }) => c.groupName).map(({ c }) => c.groupName!))] : [];
    return [...mine.filter(({ c }) => s.semester == null || !c.groupName), ...groups.flatMap((g) => mine.filter(({ c }) => c.groupName === g))].map(({ i }) => i);
  });
  const flip = (k: string) => setShut((cur) => (cur.has(k) ? new Set([...cur].filter((x) => x !== k)) : new Set([...cur, k])));

  const save = (index: number | null, c: Course) => {
    if (!onChange) return;
    const next = [...courses];
    if (index == null) next.push({ ...c, edited: false });
    else next[index] = { ...c, edited: markEdits ? next[index]!.edited || changed(next[index]!, c) : false };
    onChange(next);
  };
  const remove = (index: number) => onChange?.(courses.filter((_, i) => i !== index));
  const blank = (semester: number | null, list: string | null): Course => ({ semester, groupName: list, code: '', title: '', type: 'T', category: null, lectures: 3, tutorials: 0, practicals: 0, periods: 3, credits: 3, optional: false, edited: false });

  const errorCount = problems.filter((p) => p.some((x) => x.tone === 'error')).length;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-[280px] max-w-full">
          <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a course by code or title" aria-label="Find a course" className="h-8! pl-8! text-13!" />
        </div>
        {errorCount > 0 && (
          <span className="inline-flex items-center gap-1.5 text-12 font-medium text-danger">
            <Icon name="warn" size={13} />
            {errorCount} {errorCount === 1 ? 'row needs' : 'rows need'} a fix
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => setShut(new Set())} className="h-7 rounded-7 px-2 text-12 font-medium text-ink-3 hover:bg-hover hover:text-ink">
            Expand all
          </button>
          <button type="button" onClick={() => setShut(new Set(allKeys))} className="h-7 rounded-7 px-2 text-12 font-medium text-ink-3 hover:bg-hover hover:text-ink">
            Collapse all
          </button>
        </span>
      </div>

      {sections.map((s, si) => {
        const mine = indexed.filter(({ c }) => (s.semester != null ? c.semester === s.semester : c.semester == null && (c.groupName ?? '') === s.list));
        const main = mine.filter(({ c }) => s.semester == null || !c.groupName);
        const groups = s.semester != null ? [...new Set(mine.filter(({ c }) => c.groupName).map(({ c }) => c.groupName!))] : [];
        const shown = main.filter(({ c }) => match(c));
        if (needle && !shown.length && !mine.some(({ c }) => match(c))) return null;
        const open = !shut.has(s.key) || !!needle;
        const total = s.semester != null ? (totals[s.semester] ?? 0) : mine.reduce((a, { c }) => a + (c.credits ?? 0), 0);
        const stated = s.semester != null ? statedTotals?.[String(s.semester)] : undefined;
        const off = stated != null && Math.abs(stated - total) > 0.01;
        const bad = mine.filter(({ i }) => problems[i]!.some((p) => p.tone === 'error')).length;
        if (s.semester != null && !mine.length && !editable) return null;
        return (
          <section key={s.key} className={cx('min-w-0 overflow-hidden rounded-10 border bg-white', off || bad ? 'border-[#f0c9c4]' : 'border-card')} style={{ animationDelay: `${Math.min(si, 8) * 25}ms` }}>
            <button type="button" onClick={() => flip(s.key)} aria-expanded={open} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-hover">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-135 font-semibold text-ink">{s.title}</span>
                  <span className="num text-12 text-ink-3">
                    {mine.length} {mine.length === 1 ? 'course' : 'courses'}
                    {s.semester != null || total > 0 ? ` · ${fmtCredits(total)} credits` : ''}
                  </span>
                </span>
              </span>
              {s.semester != null && stated != null && (
                <span className={cx('inline-flex shrink-0 items-center gap-1.5 text-12 font-medium', off ? 'text-danger' : 'text-accent-ink')}>
                  <Icon name={off ? 'warn' : 'check'} size={12} strokeWidth={off ? 2 : 2.6} />
                  {off ? `The PDF says ${fmtCredits(stated)}` : 'Matches the PDF'}
                </span>
              )}
              {bad > 0 && <span className="shrink-0 text-12 font-medium text-danger">{bad} to fix</span>}
              <Icon name="chevDown" size={15} className={cx('shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-180')} />
            </button>
            {open && (
              <div className="animate-up border-t border-line">
                <CourseTable rows={shown} problems={problems} editable={editable} markEdits={markEdits} highlight={highlight} viewing={viewing} onView={setViewing} onOpen={(i) => setEditing({ index: i, draft: courses[i]! })} onRemove={remove} onMove={(i, sem, list) => save(i, { ...courses[i]!, semester: sem, groupName: list })} maxSem={maxSem} lists={lists} />
                {groups.map((g) => {
                  const rows = mine.filter(({ c }) => c.groupName === g && match(c));
                  if (!rows.length) return null;
                  return (
                    <div key={g} className="border-t border-line">
                      <div className="flex items-baseline gap-2 bg-subtle px-3.5 py-2">
                        <span className="text-12 font-medium text-ink-2">{g}</span>
                        <span className="text-12 text-ink-4">· optional · not counted in the semester’s credits</span>
                      </div>
                      <CourseTable rows={rows} problems={problems} editable={editable} markEdits={markEdits} highlight={highlight} viewing={viewing} onView={setViewing} onOpen={(i) => setEditing({ index: i, draft: courses[i]! })} onRemove={remove} onMove={(i, sem, list) => save(i, { ...courses[i]!, semester: sem, groupName: list })} maxSem={maxSem} lists={lists} />
                    </div>
                  );
                })}
                {editable && (
                  <div className="border-t border-line-soft px-3.5 py-2">
                    <button type="button" onClick={() => setEditing({ index: null, draft: blank(s.semester, s.list) })} className="group inline-flex h-7 items-center gap-1.5 rounded-7 px-2 text-125 font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink">
                      <Icon name="plus" size={13} className="transition-transform duration-300 group-hover:rotate-90" />
                      Add a course{s.semester != null ? ` to semester ${roman(s.semester)}` : ''}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon="plus" onClick={() => setEditing({ index: null, draft: blank(null, 'Elective list') })}>
            Add an elective list
          </Button>
        </div>
      )}
      {needle && !courses.some(match) && <p className="text-12 text-ink-3">No course matches “{q}”.</p>}

      {viewing != null && courses[viewing] && <CourseDetail courses={courses} order={order} at={viewing} onAt={setViewing} onClose={() => setViewing(null)} empty={syllabusAction} />}

      {editing && (
        <CourseDialog
          key={editing.index ?? 'new'}
          initial={editing.draft}
          isNew={editing.index == null}
          maxSem={maxSem}
          lists={lists}
          onClose={() => setEditing(null)}
          onSave={(c) => {
            save(editing.index, c);
            setEditing(null);
          }}
          onRemove={
            editing.index != null
              ? () => {
                  remove(editing.index!);
                  setEditing(null);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

const changed = (a: Course, b: Course) => (['semester', 'groupName', 'code', 'title', 'type', 'category', 'lectures', 'tutorials', 'practicals', 'periods', 'credits', 'optional'] as const).some((k) => (a[k] ?? null) !== (b[k] ?? null));

const COLS = 'grid grid-cols-[34px_84px_minmax(200px,1fr)_96px_76px_64px_52px_28px] items-center gap-x-2.5 max-[760px]:grid-cols-[30px_76px_minmax(140px,1fr)_70px_50px_28px]';
const hideNarrow = 'max-[760px]:hidden';

function CourseTable({
  rows,
  problems,
  editable,
  markEdits,
  highlight,
  viewing,
  onView,
  onOpen,
  onRemove,
  onMove,
  maxSem,
  lists,
}: {
  rows: Array<{ c: Course; i: number }>;
  problems: RowProblem[][];
  editable: boolean;
  markEdits?: boolean;
  highlight?: Set<number>;
  viewing?: number | null;
  onView: (i: number) => void;
  onOpen: (i: number) => void;
  onRemove: (i: number) => void;
  onMove: (i: number, sem: number | null, list: string | null) => void;
  maxSem: number;
  lists: string[];
}) {
  if (!rows.length) return <p className="px-3.5 py-3 text-12 text-ink-3">No courses here yet.</p>;
  return (
    <div role="table" className="min-w-0">
      <div role="row" className={cx(COLS, 'h-[34px] border-b border-line bg-subtle px-3.5 text-115 font-medium text-group')}>
        <span role="columnheader">S.No</span>
        <span role="columnheader">Code</span>
        <span role="columnheader">Course title</span>
        <span role="columnheader" className={hideNarrow}>
          Type
        </span>
        <span role="columnheader">Category</span>
        <span role="columnheader" className={hideNarrow}>
          L · T · P
        </span>
        <span role="columnheader" className="text-right">
          Credits
        </span>
        <span />
      </div>
      {rows.map(({ c, i }, k) => {
        const p = problems[i] ?? [];
        const error = p.find((x) => x.tone === 'error');
        const note = p.find((x) => x.tone === 'note');
        // Editing: a row opens its form. Reading: its details and syllabus.
        const open = () => (editable ? onOpen(i) : onView(i));
        return (
          <div
            key={i}
            role="row"
            tabIndex={0}
            onClick={open}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open())}
            aria-label={editable ? undefined : `${c.code ? `${c.code} ` : ''}${c.title} — open details`}
            className={cx(
              COLS,
              'group/row min-h-[38px] cursor-pointer border-b border-line-soft px-3.5 py-1.5 text-13 outline-none transition-colors last:border-b-0 hover:bg-hover hover:shadow-[inset_2px_0_0_#1D5D52] focus-visible:bg-hover',
              error && 'bg-danger-wash/60 shadow-[inset_2px_0_0_#B42318] hover:bg-danger-wash',
              (highlight?.has(i) || viewing === i) && 'bg-accent-row',
              viewing === i && 'shadow-[inset_2px_0_0_#1D5D52]',
            )}
          >
            <span className="num text-12 text-ink-4">{k + 1}</span>
            <span className={cx('num truncate', c.code ? 'text-ink-2' : 'text-ink-5')}>{c.code || '—'}</span>
            <span className="flex min-w-0 flex-col py-0.5">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="line-clamp-2 min-w-0 font-medium leading-snug text-ink" title={c.title}>
                  {c.title || <span className="text-danger">No title</span>}
                </span>
                {c.syllabus && (
                  <span className="shrink-0 self-center text-accent/70" title="Its syllabus is here">
                    <Icon name="file" size={12} />
                    <span className="sr-only">Has its syllabus</span>
                  </span>
                )}
                {c.optional && <span className="shrink-0 text-115 text-ink-4">optional</span>}
                {markEdits && c.edited && <span className="shrink-0 text-115 font-medium text-accent-ink">changed by you</span>}
              </span>
              {(error || note) && (
                <span className={cx('flex items-center gap-1 text-12', error ? 'text-danger' : 'text-ink-3')}>
                  {error && <Icon name="warn" size={12} />}
                  {(error ?? note)!.text}
                </span>
              )}
            </span>
            <span className={cx('truncate text-ink-3', hideNarrow)} title={c.type ? typeLabel(c.type) : undefined}>
              {typeLabel(c.type)}
            </span>
            <span className="truncate text-ink-3">{c.category ?? '—'}</span>
            <span className={cx('num text-ink-3', hideNarrow)}>{c.lectures == null && c.tutorials == null && c.practicals == null ? '—' : `${c.lectures ?? 0} · ${c.tutorials ?? 0} · ${c.practicals ?? 0}`}</span>
            <span className={cx('num text-right font-semibold', c.credits ? 'text-ink' : 'text-ink-4')}>{fmtCredits(c.credits)}</span>
            <span className="flex justify-end" onClick={editable ? (e) => e.stopPropagation() : undefined}>
              {!editable && <Icon name="chevRight" size={14} className="text-ink-5 transition-colors group-hover/row:text-ink-3" />}
              {editable && (
                <Menu
                  align="right"
                  trigger={({ toggle }) => (
                    <Button size="icon" variant="ghost" aria-label={`${c.title || 'Course'} options`} onClick={toggle} className="opacity-50 group-hover/row:opacity-100">
                      <Icon name="dots" size={14} />
                    </Button>
                  )}
                >
                  {(close) => (
                    <>
                      <MenuItem icon="edit" onClick={() => (close(), onOpen(i))}>
                        Edit
                      </MenuItem>
                      <MenuItem icon="file" onClick={() => (close(), onView(i))}>
                        Course details{c.syllabus ? ' & syllabus' : ''}
                      </MenuItem>
                      {Array.from({ length: maxSem }, (_, n) => n + 1)
                        .filter((n) => n !== c.semester)
                        .slice(0, 12)
                        .map((n) => (
                          <MenuItem key={n} icon="chevRight" onClick={() => (close(), onMove(i, n, null))}>
                            Move to semester {roman(n)}
                          </MenuItem>
                        ))}
                      {lists
                        .filter((l) => !(c.semester == null && c.groupName === l))
                        .map((l) => (
                          <MenuItem key={l} icon="chevRight" onClick={() => (close(), onMove(i, null, l))}>
                            Move to {l}
                          </MenuItem>
                        ))}
                      <MenuItem icon="trash" danger onClick={() => (close(), onRemove(i))}>
                        Remove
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
  );
}

/** One course: where it sits, what it is, its hours and credits. */
function CourseDialog({ initial, isNew, maxSem, lists, onClose, onSave, onRemove }: { initial: Course; isNew: boolean; maxSem: number; lists: string[]; onClose: () => void; onSave: (c: Course) => void; onRemove?: () => void }) {
  const [c, setC] = useState<Course>(initial);
  const [err, setErr] = useState<Record<string, string>>({});
  const inList = c.semester == null;
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  const set = <K extends keyof Course>(k: K, v: Course[K]) => setC((x) => ({ ...x, [k]: v }));
  const submit = () => {
    const e: Record<string, string> = {};
    if (!c.title.trim()) e.title = 'Add the course title';
    if (inList && !c.groupName?.trim()) e.groupName = 'Name the list';
    for (const k of ['lectures', 'tutorials', 'practicals', 'periods', 'credits'] as const) if (c[k] != null && (Number.isNaN(c[k]) || c[k]! < 0 || c[k]! > 60)) e[k] = 'A number from 0 to 60';
    setErr(e);
    if (Object.keys(e).length) return;
    onSave({ ...c, title: c.title.trim(), code: c.code.replace(/\s+/g, '').toUpperCase(), groupName: c.groupName?.trim() || null });
  };
  const types = [...new Set([...Object.keys(TYPE_LABEL), ...(c.type ? [c.type] : [])])];
  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      title={isNew ? 'Add a course' : 'Edit course'}
      stamp={isNew ? <CreatedStamp live /> : undefined}
      footer={
        <>
          {onRemove && (
            <Button variant="ghost" icon="trash" className="mr-auto text-danger!" onClick={onRemove}>
              Remove
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit}>
            {isNew ? 'Add course' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <Field label="Where it sits">
          {(id) => (
            <Select id={id} value={inList ? 'list' : String(c.semester)} onChange={(e) => (e.target.value === 'list' ? setC((x) => ({ ...x, semester: null, groupName: x.groupName || lists[0] || 'Elective list' })) : setC((x) => ({ ...x, semester: Number(e.target.value), groupName: x.semester == null ? null : x.groupName })))}>
              {Array.from({ length: maxSem }, (_, n) => (
                <option key={n} value={n + 1}>
                  Semester {roman(n + 1)}
                </option>
              ))}
              <option value="list">An elective list</option>
            </Select>
          )}
        </Field>
        {inList ? (
          <Field label="Elective list" required error={err.groupName}>
            {(id) => (
              <>
                <Input id={id} list={`${id}-lists`} value={c.groupName ?? ''} onChange={(e) => set('groupName', e.target.value)} placeholder="Vertical 1: Data Science" invalid={!!err.groupName} />
                <datalist id={`${id}-lists`}>
                  {lists.map((l) => (
                    <option key={l} value={l} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
        ) : (
          <Field label="Group in the semester" optional help="Only for Honours / Minor degree courses">
            {(id) => <Input id={id} value={c.groupName ?? ''} onChange={(e) => set('groupName', e.target.value || null)} placeholder="For Honours degree" />}
          </Field>
        )}
        <Field label="Course code" optional>
          {(id) => <Input id={id} value={c.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="CS3351" />}
        </Field>
        <Field label="Category" optional>
          {(id) => <Input id={id} value={c.category ?? ''} onChange={(e) => set('category', e.target.value || null)} placeholder="PCC" />}
        </Field>
        <Field label="Course title" required error={err.title} className="col-span-2">
          {(id) => <Input id={id} data-autofocus value={c.title} onChange={(e) => set('title', e.target.value)} placeholder="Digital Principles and Computer Organization" invalid={!!err.title} />}
        </Field>
        <Field label="Type">
          {(id) => (
            <Select id={id} value={c.type ?? ''} onChange={(e) => set('type', e.target.value || null)}>
              <option value="">Not given</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t] ? `${TYPE_LABEL[t]} (${t})` : t}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Credits" error={err.credits}>
          {(id) => <Input id={id} inputMode="decimal" value={c.credits ?? ''} onChange={(e) => set('credits', num(e.target.value.replace(/[^\d.]/g, '')))} invalid={!!err.credits} />}
        </Field>
        <div className="col-span-2 grid grid-cols-4 gap-3">
          {(
            [
              ['lectures', 'L · lecture'],
              ['tutorials', 'T · tutorial'],
              ['practicals', 'P · practical'],
              ['periods', 'Periods a week'],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label} error={err[k]}>
              {(id) => <Input id={id} inputMode="numeric" value={c[k] ?? ''} onChange={(e) => set(k, num(e.target.value.replace(/\D/g, '')))} invalid={!!err[k]} />}
            </Field>
          ))}
        </div>
        {!inList && (
          <label className="col-span-2 flex items-center gap-3">
            <Toggle checked={c.optional} onChange={(v) => set('optional', v)} label="Optional course" />
            <span className="text-13 text-ink-2">Optional — offered to some students only, not counted in the semester’s credits</span>
          </label>
        )}
      </div>
    </Dialog>
  );
}

export function SectionCard({ n, title, hint, state, tone, open, onToggle, children }: { n: number; title: string; hint?: ReactNode; state?: string; tone?: 'done' | 'todo' | 'bad' | 'wait'; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="min-w-0 animate-up rounded-14 border border-card bg-white shadow-[0_1px_2px_rgba(23,24,27,.03)]">
      <div className={cx('flex items-center px-3 py-2.5', open && 'border-b border-line')}>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full min-w-0 items-center gap-3 rounded-9 p-1 text-left transition-colors hover:bg-hover">
          <span className={cx('inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-8 text-12 font-semibold', tone === 'done' ? 'bg-accent text-white' : tone === 'bad' ? 'bg-danger text-white' : tone === 'wait' ? 'bg-shell text-ink-3' : 'bg-ink text-white')}>
            {tone === 'done' ? <Icon name="check" size={13} strokeWidth={2.6} /> : n}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span className={cx('text-15 font-semibold leading-tight tracking-[-.01em]', tone === 'wait' ? 'text-ink-3' : 'text-ink')}>{title}</span>
            {hint && <span className="truncate text-12 text-ink-4">{hint}</span>}
          </span>
          {state && <span className={cx('shrink-0 text-12 font-medium', tone === 'done' ? 'text-accent' : tone === 'bad' ? 'text-danger' : tone === 'todo' ? 'text-warn-ink' : 'text-ink-4')}>{state}</span>}
          <Icon name="chevDown" size={15} className={cx('shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-180')} />
        </button>
      </div>
      {open && <div className="min-w-0 animate-up">{children}</div>}
    </section>
  );
}
