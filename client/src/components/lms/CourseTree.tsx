'use client';

/**
 * LMS → Courses, laid out like Academic Structure: a tab per degree, its departments down the side, and the department's
 * batches — each opens to its semesters, then its sections, and lists their courses, with Add course right there (the
 * course form then knows the degree, department, batch, semester and section and doesn't ask for them) and the
 * curriculum's subjects that have no course yet, one click from being one. A department's courses for no one batch sit under Any batch; courses for
 * no department at all have their own tab, College-wide — those for one batch (first-year courses, say) also show in that
 * batch under every department, marked All departments.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, Input, MenuItem, Popover } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { batchSemester, COURSE_LEVEL, runsLabel, type CourseCard, type LmsOptions } from '@/lib/lms';
import { sectionsInSemester } from '@/lib/structure';
import { CourseStatusPill, CourseThumb } from './Bits';

/** What the course form is opened with, from where Add course was pressed (those fields it doesn't ask again). */
export type CoursePreset = { degreeId?: string; departmentId?: string; degreeName?: string; departmentName?: string; batchId?: string; semester?: number; sectionId?: string; subjectId?: string; subjectName?: string; title?: string };

/** A course row's ⋮: Manage (its actions), Publish (a draft), Deactivate (archive it — students stop seeing it, it's
 * kept) / Activate (publish it again), Edit (its details), Duplicate (the same content for another group), Delete. */
export type CourseAct = 'manage' | 'publish' | 'deactivate' | 'activate' | 'edit' | 'duplicate' | 'delete';
/** A course's ⋮ — `noEdit`: Edit has its own button beside it (LMS → Courses); `canDuplicate`: they may make courses. */
export function CourseRowMenu({ c, onAct, noEdit, canDuplicate }: { c: CourseCard; onAct: (act: CourseAct) => void; noEdit?: boolean; canDuplicate?: boolean }) {
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="shrink-0">
      <Popover
        role="menu"
        label={`${c.code} · ${c.title}`}
        align="right"
        width={230}
        trigger={({ toggle, ref }) => (
          <Button ref={ref} size="icon" variant="ghost" aria-label={`More for ${c.title}`} onClick={toggle}>
            <Icon name="dots" size={15} />
          </Button>
        )}
      >
        {(close) => (
          <div className="flex flex-col p-1">
            <MenuItem icon="nav" onClick={() => (close(), onAct('manage'))}>
              Manage
            </MenuItem>
            {c.canEdit && c.status === 'DRAFT' && (
              <MenuItem icon="check" hint="students see it" onClick={() => (close(), onAct('publish'))}>
                Publish
              </MenuItem>
            )}
            {c.canEdit && c.status === 'PUBLISHED' && (
              <MenuItem icon="eye" hint="archive it" onClick={() => (close(), onAct('deactivate'))}>
                Deactivate
              </MenuItem>
            )}
            {c.canEdit && c.status === 'ARCHIVED' && (
              <MenuItem icon="check" hint="publish again" onClick={() => (close(), onAct('activate'))}>
                Activate
              </MenuItem>
            )}
            {c.canEdit && !noEdit && (
              <MenuItem icon="edit" onClick={() => (close(), onAct('edit'))}>
                Edit
              </MenuItem>
            )}
            {canDuplicate && (
              <MenuItem icon="copy" hint="same content" onClick={() => (close(), onAct('duplicate'))}>
                Duplicate
              </MenuItem>
            )}
            {c.canDelete && (
              <MenuItem icon="trash" danger onClick={() => (close(), onAct('delete'))}>
                Delete
              </MenuItem>
            )}
          </div>
        )}
      </Popover>
    </span>
  );
}

const KEY = 'kalvi.lms.courseTree';
const COLLEGE = 'college';
const ANY = 'any';

/** A department's code on a soft tile — the same colours for the same code as in Academic Structure. */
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
function DeptTile({ code, large }: { code: string; large?: boolean }) {
  const tone = DEPT_TONES[Array.from(code).reduce((a, ch) => a + ch.charCodeAt(0), 0) % DEPT_TONES.length]!;
  return (
    <span
      aria-hidden="true"
      className={cx('num inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold leading-none shadow-[inset_0_0_0_1px_rgba(23,24,27,.05)]', large ? 'h-[42px] min-w-[48px] rounded-10 px-1 text-13' : 'h-[34px] min-w-[40px] rounded-8 px-[3px] text-11')}
      style={{ background: tone.bg, color: tone.fg }}
    >
      {code}
    </span>
  );
}

/** "+ Add course": dashed, the plus turns on hover (as in Academic Structure). */
function DashedAdd({ children, onClick, small }: { children: ReactNode; onClick: () => void; small?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cx('group inline-flex shrink-0 items-center gap-1.5 rounded-8 border border-dashed border-control-hover bg-white font-medium text-ink-2 transition-colors hover:border-ink-4 hover:text-ink', small ? 'h-7 px-2.5 text-125' : 'h-8 px-3 text-13')}>
      <Icon name="plus" size={small ? 12 : 13} className="text-ink-4 transition-transform duration-300 group-hover:rotate-90 group-hover:text-ink" />
      {children}
    </button>
  );
}

const remembered = (): { tab?: string; dept?: string } => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as { tab?: string; dept?: string };
  } catch {
    return {};
  }
};

/** A degree tab — Dynamic fields' degrees (each with its departments) matched to Academic Structure by name; a degree or
 * department that isn't in Academic Structure yet still shows, saying so. Academic Structure's own degrees that Dynamic
 * fields don't name show too. */
type Place = { key: string; name: string; code: string; dept?: Dept };
type DegreeTab = { key: string; label: string; title: string; degree?: Degree; places: Place[]; /** How many semesters: Dynamic fields', else Academic Structure's duration, else 8. */ semesters: number };
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** A department's tile code from its name: "Civil Engineering" → "CE", "MCA" → "MCA". */
const codeOf = (name: string) => {
  const w = name.split(/[^A-Za-z0-9]+/).filter((x) => x && !/^(and|of|the|in)$/i.test(x));
  if (!w.length) return '?';
  return (w.length === 1 ? w[0]!.slice(0, 5) : w.map((x) => x[0]).join('')).toUpperCase().slice(0, 5);
};
function degreeTabs(opts: LmsOptions): DegreeTab[] {
  const tabs: DegreeTab[] = [];
  const placesOf = (degree: Degree | undefined, names: string[], fieldId: string) => {
    // Academic Structure's departments first (in its order), then the names it doesn't have yet.
    const own = degree ? opts.departments.filter((x) => x.degreeId === degree.id) : [];
    const places: Place[] = own.map((d) => ({ key: d.id, name: d.name, code: d.code, dept: d }));
    for (const name of names) if (!own.some((x) => same(x.name, name) || same(x.code, name))) places.push({ key: `name:${fieldId}:${name}`, name, code: codeOf(name) });
    return places;
  };
  for (const fd of opts.fieldDegrees ?? []) {
    const degree = opts.degrees.find((d) => same(d.name, fd.name) || same(d.shortName, fd.name));
    const places = placesOf(degree, fd.departments, fd.id);
    const there = degree && tabs.find((x) => x.key === degree.id);
    if (there) for (const p of places) !there.places.some((q) => q.key === p.key || same(q.name, p.name)) && there.places.push(p);
    else tabs.push({ key: degree?.id ?? `field:${fd.id}`, label: degree?.shortName ?? fd.name, title: degree?.name ?? fd.name, degree, places, semesters: fd.semesters ?? (degree ? degree.durationYears * 2 : 8) });
  }
  for (const degree of opts.degrees) {
    if (tabs.some((x) => x.key === degree.id)) continue;
    tabs.push({ key: degree.id, label: degree.shortName, title: degree.name, degree, places: placesOf(degree, [], degree.id), semesters: degree.durationYears * 2 });
  }
  return tabs;
}

export function CourseTree({ courses, opts, canCreate, onOpen, onMenu, onAdd }: { courses: CourseCard[]; opts: LmsOptions; canCreate: boolean; onOpen: (c: CourseCard) => void; onMenu: (c: CourseCard, act: CourseAct) => void; onAdd: (p: CoursePreset) => void }) {
  const tabs = useMemo(() => degreeTabs(opts), [opts]);
  const [tab, setTab] = useState<string>(() => remembered().tab ?? '');
  const [deptId, setDeptId] = useState<string>(() => remembered().dept ?? '');
  const [filter, setFilter] = useState('');
  const current = tabs.find((x) => x.key === tab) ?? (tab === COLLEGE ? undefined : tabs[0]);
  const onCollege = !current;
  const places = current?.places ?? [];
  const place = places.find((p) => p.key === deptId) ?? places[0];
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ tab: current?.key ?? COLLEGE, dept: place?.key }));
    } catch {
      /* not kept — fine */
    }
  }, [current?.key, place?.key]);
  const coursesOf = (departmentId: string) => courses.filter((c) => c.department?.id === departmentId);
  // Kept by a Dynamic-fields department's name: shown under it if that's listed, else College-wide.
  const listedByName = (c: CourseCard) => tabs.some((x) => x.places.some((p) => !p.dept && same(c.departmentName, p.name)));
  const collegeWide = courses.filter((c) => !c.department && !listedByName(c));
  const namedOf = (x: DegreeTab, p: Place) =>
    courses.filter((c) => !c.department && same(c.departmentName, p.name) && (x.degree ? c.degree?.id === x.degree.id || same(c.degreeName, x.title) || (!c.degree && !c.degreeName) : same(c.degreeName, x.title) || (!c.degree && !c.degreeName)));
  const shared = collegeWide.filter((c) => c.batch);
  const t = filter.trim().toLowerCase();
  const shown = places.filter((p) => !t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t));
  const batchesOf = (departmentId: string) => {
    const ids = new Set(opts.departmentBatches.filter((l) => l.departmentId === departmentId).map((l) => l.batchId));
    for (const c of coursesOf(departmentId)) if (c.batch) ids.add(c.batch.id);
    return opts.batches.filter((b) => ids.has(b.id));
  };
  const countOf = (x: DegreeTab) => x.places.reduce((n, p) => n + (p.dept ? coursesOf(p.dept.id) : namedOf(x, p)).length, 0);

  return (
    <div className="flex flex-col overflow-hidden rounded-10 border border-card bg-white">
      <div className="flex items-end gap-1 overflow-x-auto overflow-y-hidden border-b border-line px-4" role="tablist" aria-label="Degrees">
        {[...tabs.map((x) => ({ id: x.key, label: x.label, title: x.title, count: countOf(x), missing: !x.degree })), { id: COLLEGE, label: 'College-wide', title: 'Courses for no department', count: collegeWide.length, missing: false }].map((d) => {
          const on = d.id === COLLEGE ? onCollege : d.id === current?.key;
          return (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={on}
              title={d.title}
              onClick={() => (setTab(d.id), setDeptId(''), setFilter(''))}
              className={cx('relative -mb-px inline-flex h-11 shrink-0 items-center gap-1.5 px-3 text-13', on ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink')}
            >
              {d.label}
              <span className="num text-115 font-normal text-ink-4" title={fmt.plural(d.count, 'course')}>
                {d.count}
              </span>
              <span aria-hidden="true" className={cx('absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-ink transition-transform duration-300', on ? 'scale-x-100' : 'scale-x-0')} />
            </button>
          );
        })}
      </div>

      {onCollege ? (
        <div className="flex flex-col gap-4 px-6 pb-8 pt-5 max-[900px]:px-4">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">College-wide courses</h2>
              <p className="text-12 text-ink-3">Not tied to a department — bridge, aptitude, value-added and other courses of their own. Those for one batch also show in that batch under every department.</p>
            </div>
            {canCreate && (
              <Button variant="primary" icon="plus" onClick={() => onAdd({})}>
                Add course
              </Button>
            )}
          </header>
          <CourseList items={collegeWide} onOpen={onOpen} onMenu={onMenu} empty="No college-wide courses yet." showFor />
          {!tabs.length && (
            <p className="text-12 text-ink-3">
              No degrees yet — add them in{' '}
              <Link href="/structure" className="font-medium text-link hover:underline">
                Academic Structure
              </Link>{' '}
              to list courses by degree, department and semester.
            </p>
          )}
        </div>
      ) : (
        <div className="flex min-h-[520px] max-[1000px]:flex-col">
          <aside className="flex w-[268px] shrink-0 flex-col border-r border-line max-[1000px]:w-full max-[1000px]:border-b max-[1000px]:border-r-0">
            <div className="flex items-baseline gap-1.5 px-5 pb-2.5 pt-4 text-12 font-medium text-ink-3">
              Departments <span className="num font-normal text-ink-4">{places.length}</span>
            </div>
            {places.length > 4 && (
              <div className="relative px-4 pb-2">
                <Icon name="search" size={14} className="pointer-events-none absolute left-7 top-1/2 -translate-y-[calc(50%+4px)] text-ink-4" />
                <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter departments" aria-label="Filter departments" className="h-9! pl-8!" />
              </div>
            )}
            <ul className="flex flex-col gap-1 overflow-y-auto px-4 pb-4 max-[1000px]:max-h-[300px]">
              {shown.map((p) => {
                const on = p.key === place?.key;
                return (
                  <li key={p.key}>
                    <button
                      type="button"
                      aria-current={on ? 'true' : undefined}
                      onClick={() => setDeptId(p.key)}
                      className={cx('relative flex w-full items-center gap-3 rounded-10 border px-2.5 py-2 text-left transition-all duration-150 outline-none focus-visible:shadow-focus', on ? 'border-card bg-white shadow-[0_1px_2px_rgba(23,24,27,.06),0_8px_20px_-16px_rgba(23,24,27,.35)]' : 'border-transparent hover:bg-hover')}
                    >
                      {on && <span aria-hidden="true" className="absolute bottom-2.5 left-0 top-2.5 w-[2px] rounded-full bg-accent" />}
                      <DeptTile code={p.code} />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="line-clamp-2 text-13 font-medium leading-snug text-ink" title={p.name}>
                          {p.name}
                        </span>
                        {p.dept ? (
                          <span className="num truncate text-12 text-ink-3">
                            {fmt.plural(batchesOf(p.dept.id).filter((b) => b.status !== 'GRADUATED').length, 'batch', 'batches')} · {fmt.plural(coursesOf(p.dept.id).length, 'course')}
                          </span>
                        ) : (
                          <span className="truncate text-12 text-ink-3">
                            {fmt.plural(namedOf(current!, p).length, 'course')} · <span className="text-warn-text">by semester</span>
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
              {places.length > 0 && shown.length === 0 && <li className="px-3 py-2 text-12 text-ink-3">No match for “{filter}”.</li>}
              {!places.length && <li className="px-3 py-2 text-12 text-ink-3">No departments in {current?.title} yet.</li>}
            </ul>
          </aside>
          <section className="min-w-0 flex-1">
            {current && place?.dept && current.degree ? (
              <DepartmentCourses
                key={place.key}
                degree={current.degree}
                semesters={current.semesters}
                dept={place.dept}
                batches={batchesOf(place.dept.id)}
                courses={coursesOf(place.dept.id)}
                shared={shared}
                opts={opts}
                canCreate={canCreate}
                onOpen={onOpen}
                onMenu={onMenu}
                onAdd={onAdd}
              />
            ) : current ? (
              place ? (
                <NamedDepartmentCourses key={place.key} tab={current} place={place} courses={namedOf(current, place)} canCreate={canCreate} onOpen={onOpen} onMenu={onMenu} onAdd={onAdd} />
              ) : (
                <div className="px-7 py-8 text-13 text-ink-3">
                  No departments in {current.title} yet — add them in{' '}
                  <Link href="/structure" className="font-medium text-link hover:underline">
                    Academic Structure
                  </Link>
                  .
                </div>
              )
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}

/** A department (or degree) only Dynamic fields names — Academic Structure doesn't have it, so no batches: its courses
 * by semester, with Add course (the course keeps the degree / department by name). */
function NamedDepartmentCourses({ tab, place, courses, canCreate, onOpen, onMenu, onAdd }: { tab: DegreeTab; place: Place; courses: CourseCard[]; canCreate: boolean; onOpen: (c: CourseCard) => void; onMenu: (c: CourseCard, act: CourseAct) => void; onAdd: (p: CoursePreset) => void }) {
  const preset: CoursePreset = tab.degree ? { degreeId: tab.degree.id, departmentName: place.name } : { degreeName: tab.title, departmentName: place.name };
  return (
    <div className="flex animate-up flex-col gap-5 px-7 pb-10 pt-6 max-[900px]:px-4">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <DeptTile code={place.code} large />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">{place.name}</h2>
            <p className="text-12 text-ink-3">
              {tab.title} · Dynamic fields → Degrees &amp; departments · {fmt.plural(courses.length, 'course')}
            </p>
          </div>
        </div>
        {canCreate && (
          <Button variant="primary" icon="plus" onClick={() => onAdd(preset)}>
            Add course
          </Button>
        )}
      </header>
      <p className="flex flex-wrap items-center gap-1.5 rounded-8 bg-[#FFF8EE] px-3 py-2 text-12 text-[#8A5A14]">
        <Icon name="info" size={13} />
        Courses here go by semester — batches show once students are added in People.
      </p>
      <div className="overflow-hidden rounded-10 border border-card">
        <Semesters count={tab.semesters} courses={courses} subjects={[]} preset={preset} where={place.name} canCreate={canCreate} onOpen={onOpen} onMenu={onMenu} onAdd={onAdd} />
      </div>
    </div>
  );
}

type Degree = LmsOptions['degrees'][number];
type Dept = LmsOptions['departments'][number];
type Batch = LmsOptions['batches'][number];

/** One department: its batches (each opening to its semesters' courses), Any batch, and the graduated ones on request. */
function DepartmentCourses({ degree, semesters, dept, batches, courses, shared, opts, canCreate, onOpen, onMenu, onAdd }: { degree: Degree; semesters: number; dept: Dept; batches: Batch[]; courses: CourseCard[]; shared: CourseCard[]; opts: LmsOptions; canCreate: boolean; onOpen: (c: CourseCard) => void; onMenu: (c: CourseCard, act: CourseAct) => void; onAdd: (p: CoursePreset) => void }) {
  const live = batches.filter((b) => b.status !== 'GRADUATED');
  const done = batches.filter((b) => b.status === 'GRADUATED');
  const anyBatch = courses.filter((c) => !c.batch);
  const [showDone, setShowDone] = useState(false);
  // The newest batch with courses opens on its own.
  const [open, setOpen] = useState<Set<string>>(() => new Set(live.filter((b) => courses.some((c) => c.batch?.id === b.id)).slice(0, 1).map((b) => b.id)));
  const rows = [...live, ...(showDone ? done : [])];
  const allIds = [...rows.map((b) => b.id), ...(anyBatch.length ? [ANY] : [])];
  const allOpen = allIds.length > 0 && allIds.every((id) => open.has(id));
  const toggle = (id: string) => setOpen((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)));
  const years = degree.durationYears;
  const sectionsOf = (b: Batch) => opts.sections.filter((s) => s.departmentId === dept.id && s.batchId === b.id).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));

  return (
    <div className="flex animate-up flex-col gap-5 px-7 pb-10 pt-6 max-[900px]:px-4">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <DeptTile code={dept.code} large />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">{dept.name}</h2>
            <p className="text-12 text-ink-3">
              {degree.shortName} · Regulation {degree.regulation}
              {dept.hod && ` · HOD ${dept.hod.name}`} · {fmt.plural(courses.length, 'course')}
            </p>
          </div>
        </div>
        {canCreate && (
          <Button variant="primary" icon="plus" onClick={() => onAdd({ degreeId: degree.id, departmentId: dept.id })}>
            Add course
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-2.5">
        <h3 className="flex items-baseline gap-1.5 text-135 font-semibold text-ink">
          Batches <span className="num text-12 font-normal text-ink-4">{live.length}</span>
        </h3>
        <span className="text-12 text-ink-3">Open a batch, pick a semester — its courses, and Add course right there</span>
      </div>

      {allIds.length > 0 && (
        <div className="-mb-2 -mt-1 flex justify-end">
          <button type="button" onClick={() => setOpen(allOpen ? new Set() : new Set(allIds))} className="inline-flex items-center gap-1 text-12 text-ink-3 hover:text-ink">
            <Icon name="chevDown" size={12} className={cx('transition-transform', allOpen && 'rotate-180')} />
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-10 border border-card">
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_90px] items-center gap-3 bg-subtle px-5 py-2.5 text-12 font-medium text-ink-3 max-[700px]:grid-cols-[minmax(0,1fr)_80px]">
          <span>Batch</span>
          <span className="max-[700px]:hidden">Status</span>
          <span className="max-[700px]:hidden">Now in</span>
          <span className="text-right">Courses</span>
        </div>
        {rows.map((b) => {
          const now = batchSemester(b, years);
          // Its own courses for this batch, then the ones every department running it shares.
          const mine = [...courses, ...shared].filter((c) => c.batch?.id === b.id);
          const ns = new Set(sectionsOf(b).map((x) => x.name)).size;
          const status = b.status === 'UPCOMING' ? { label: 'Upcoming', dot: 'bg-[#2a78d6]' } : b.status === 'GRADUATED' ? { label: 'Completed', dot: 'bg-ink-4' } : now >= years * 2 - 1 ? { label: 'Final year', dot: 'bg-ok' } : { label: 'Running', dot: 'bg-ok' };
          const isOpen = open.has(b.id);
          return (
            <div key={b.id} className="border-t border-line-soft">
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(b.id)} className="grid w-full grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_90px] items-center gap-3 px-5 py-3 text-left hover:bg-subtle max-[700px]:grid-cols-[minmax(0,1fr)_80px]">
                <span className="flex min-w-0 items-center gap-3">
                  <Icon name="chevRight" size={14} className={cx('shrink-0 text-ink-4 transition-transform', isOpen && 'rotate-90')} />
                  <span className="flex min-w-0 flex-col">
                    <span className="num text-135 font-semibold text-ink">{b.label}</span>
                    <span className="text-12 text-ink-3">{ns ? fmt.plural(ns, 'section') : 'No sections yet'}</span>
                  </span>
                </span>
                <span className="flex items-center gap-1.5 text-13 text-ink-2 max-[700px]:hidden">
                  <span className={cx('h-1.5 w-1.5 rounded-full', status.dot)} aria-hidden="true" />
                  {status.label}
                </span>
                <span className="text-13 text-ink-2 max-[700px]:hidden">{b.status === 'ACTIVE' ? `Semester ${now}` : <span className="text-ink-4">—</span>}</span>
                <span className="num text-right text-135 font-semibold text-ink">{mine.length}</span>
              </button>
              {isOpen && (
                <Semesters
                  count={semesters}
                  now={b.status === 'ACTIVE' ? now : undefined}
                  courses={mine}
                  subjects={opts.subjects.filter((s) => s.departmentId === dept.id)}
                  sections={sectionsOf(b)}
                  preset={{ degreeId: degree.id, departmentId: dept.id, batchId: b.id }}
                  where={`${b.label}`}
                  canCreate={canCreate}
                  onOpen={onOpen}
                  onMenu={onMenu}
                  onAdd={onAdd}
                />
              )}
            </div>
          );
        })}
        {anyBatch.length > 0 && (
          <div className="border-t border-line-soft">
            <button type="button" aria-expanded={open.has(ANY)} onClick={() => toggle(ANY)} className="grid w-full grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_90px] items-center gap-3 px-5 py-3 text-left hover:bg-subtle max-[700px]:grid-cols-[minmax(0,1fr)_80px]">
              <span className="flex min-w-0 items-center gap-3">
                <Icon name="chevRight" size={14} className={cx('shrink-0 text-ink-4 transition-transform', open.has(ANY) && 'rotate-90')} />
                <span className="flex min-w-0 flex-col">
                  <span className="text-135 font-semibold text-ink">Any batch</span>
                  <span className="text-12 text-ink-3">For the department, not one batch</span>
                </span>
              </span>
              <span className="max-[700px]:hidden" />
              <span className="max-[700px]:hidden" />
              <span className="num text-right text-135 font-semibold text-ink">{anyBatch.length}</span>
            </button>
            {open.has(ANY) && (
              <Semesters count={semesters} courses={anyBatch} subjects={opts.subjects.filter((s) => s.departmentId === dept.id)} preset={{ degreeId: degree.id, departmentId: dept.id }} where="any batch" canCreate={canCreate} onOpen={onOpen} onMenu={onMenu} onAdd={onAdd} />
            )}
          </div>
        )}
        {!rows.length && !anyBatch.length && (
          <div className="border-t border-line-soft px-5 py-6 text-13 text-ink-3">
            No batches in {dept.code} yet — add them in{' '}
            <Link href="/structure" className="font-medium text-link hover:underline">
              Academic Structure
            </Link>
            {canCreate && (
              <>
                , or{' '}
                <button type="button" onClick={() => onAdd({ degreeId: degree.id, departmentId: dept.id })} className="font-medium text-link hover:underline">
                  add a course for the whole department
                </button>
              </>
            )}
            .
          </div>
        )}
        {done.length > 0 && (
          <button type="button" onClick={() => setShowDone((x) => !x)} className="flex w-full items-center gap-2 border-t border-line-soft px-5 py-3 text-13 text-ink-2 hover:bg-subtle">
            <Icon name="chevDown" size={13} className={cx('text-ink-4 transition-transform', showDone && 'rotate-180')} />
            {showDone ? 'Hide' : 'Show'} {fmt.plural(done.length, 'completed batch', 'completed batches')}
          </button>
        )}
      </div>
    </div>
  );
}

/** A batch opened: a tab per semester (with its course count; now marked), the semester's courses, the curriculum's
 * subjects for it without a course yet, and Add course. */
function Semesters({ count, now, courses, subjects, sections = [], preset, where, canCreate, onOpen, onMenu, onAdd }: { count: number; now?: number; courses: CourseCard[]; subjects: LmsOptions['subjects']; sections?: Array<{ id: string; name: string; semester: number }>; preset: CoursePreset; where: string; canCreate: boolean; onOpen: (c: CourseCard) => void; onMenu: (c: CourseCard, act: CourseAct) => void; onAdd: (p: CoursePreset) => void }) {
  // Its semesters, and any a course here has beyond them.
  const total = Math.max(1, count, ...courses.map((c) => c.semester ?? 0));
  const unsorted = courses.filter((c) => !c.semester);
  const first = courses.find((c) => c.semester)?.semester;
  const [sem, setSem] = useState<number | 0>(now ?? first ?? (unsorted.length ? 0 : 1));
  // The semester's courses, then one of its sections' (each semester has its own; a course for all shows under All sections).
  const [secId, setSecId] = useState('');
  const semSections = sectionsInSemester(sections, sem);
  const picked = semSections.find((x) => x.id === secId);
  const inSem = sem === 0 ? unsorted : courses.filter((c) => c.semester === sem);
  const list = picked ? inSem.filter((c) => c.section?.id === picked.id) : inSem;
  const here = { ...preset, ...(picked ? { sectionId: picked.id } : {}) };
  const linked = new Set(courses.map((c) => c.subject?.id).filter(Boolean));
  const fromCurriculum = sem === 0 ? [] : subjects.filter((s) => s.semesterNumber === sem && !linked.has(s.id));
  const tabs = useMemo(() => [...Array.from({ length: total }, (_, i) => i + 1), ...(unsorted.length ? [0] : [])], [total, unsorted.length]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const at = tabs.indexOf(sem);
    setSem(tabs[(at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]!);
  };
  return (
    <div className="flex flex-col gap-3 border-t border-line-soft bg-[#FCFBF9] px-5 pb-4 pt-3">
      <div role="tablist" aria-label={`Semesters of ${where}`} onKeyDown={onKey} className="flex flex-wrap gap-1.5">
        {tabs.map((n) => {
          const count = n === 0 ? unsorted.length : courses.filter((c) => c.semester === n).length;
          const on = n === sem;
          return (
            <button
              key={n}
              type="button"
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => setSem(n)}
              className={cx('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-12 font-medium transition-colors', on ? 'border-ink bg-ink text-white' : 'border-control bg-white text-ink-2 hover:border-control-hover')}
            >
              {n === 0 ? 'No semester' : `Sem ${n}`}
              {count > 0 && <span className={cx('num rounded-full px-1.5 text-[11px]', on ? 'bg-white/20 text-white' : 'bg-shell text-ink-3')}>{count}</span>}
              {n === now && <span className={cx('h-1.5 w-1.5 rounded-full', on ? 'bg-[#7ee2a8]' : 'bg-ok')} title="This semester now" aria-label="now" />}
            </button>
          );
        })}
      </div>
      {semSections.length > 0 && (
        <div role="group" aria-label="Sections" className="flex flex-wrap items-center gap-1.5">
          {[{ id: '', name: 'All sections', n: inSem.length }, ...semSections.map((x) => ({ id: x.id, name: `Section ${x.name}`, n: inSem.filter((c) => c.section?.id === x.id).length }))].map((x) => {
            const on = x.id === (picked?.id ?? '');
            return (
              <button key={x.id} type="button" aria-pressed={on} onClick={() => setSecId(x.id)} className={cx('inline-flex h-7 items-center gap-1.5 rounded-7 border px-2.5 text-12 font-medium transition-colors', on ? 'border-ink-3 bg-shell text-ink' : 'border-control bg-white text-ink-3 hover:border-control-hover hover:text-ink')}>
                {x.name}
                {x.n > 0 && <span className="num text-[11px] text-ink-4">{x.n}</span>}
              </button>
            );
          })}
        </div>
      )}
      <CourseList items={list} onOpen={onOpen} onMenu={onMenu} empty={sem === 0 ? 'Every course here has a semester.' : `No courses in Semester ${sem}${picked ? ` for Section ${picked.name}` : ''} yet.`} />
      {canCreate && sem !== 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <DashedAdd small onClick={() => onAdd({ ...here, semester: sem })}>
            Add course to Semester {sem}
            {picked ? ` · Section ${picked.name}` : ''}
          </DashedAdd>
          {fromCurriculum.length > 0 && (
            <>
              <span className="text-12 text-ink-3">From the curriculum:</span>
              {fromCurriculum.slice(0, 8).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onAdd({ ...here, semester: sem, subjectId: s.id, subjectName: `${s.code} — ${s.name}`, title: s.name })}
                  title={`Make a course for ${s.code} — ${s.name}`}
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-[#F7C9A1] bg-[#FFF8F2] px-2.5 text-12 text-[#9A4A0C] hover:border-[#E8742A]"
                >
                  <Icon name="plus" size={11} />
                  <span className="num font-semibold">{s.code}</span> {s.name}
                </button>
              ))}
              {fromCurriculum.length > 8 && <span className="text-12 text-ink-4">+{fromCurriculum.length - 8} more</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Courses as rows: picture, name and code, teachers, students, status, Enrol. A click opens its actions. */
function CourseList({ items, onOpen, onMenu, empty, showFor }: { items: CourseCard[]; onOpen: (c: CourseCard) => void; onMenu: (c: CourseCard, act: CourseAct) => void; empty: string; showFor?: boolean }) {
  if (!items.length) return <p className="rounded-8 border border-dashed border-line px-3 py-3 text-12 text-ink-3">{empty}</p>;
  return (
    <ul className="flex flex-col overflow-hidden rounded-8 border border-card bg-white">
      {items.map((c) => (
        <li key={c.id} className="border-b border-line-soft last:border-0">
          <div
            role="button"
            tabIndex={0}
            onClick={() => onOpen(c)}
            onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(c))}
            className="flex cursor-pointer items-center gap-3 px-3 py-2 outline-none hover:bg-subtle focus-visible:bg-[#F1F5FF]"
          >
            <CourseThumb course={c} className="h-8 w-11 rounded-6 max-[560px]:hidden" />
            <span className="flex min-w-[120px] flex-1 flex-col">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-13 font-medium text-ink">{c.title}</span>
                {!showFor && !c.department && !c.departmentName && <span className="shrink-0 rounded-full bg-shell px-1.5 py-px text-[11px] font-medium text-ink-3">All departments</span>}
                {!showFor && c.section && <span className="shrink-0 rounded-full bg-shell px-1.5 py-px text-[11px] font-medium text-ink-3">Section {c.section.name}</span>}
              </span>
              <span className="truncate text-12 text-ink-3">
                <span className="num">{[c.code, c.level ? COURSE_LEVEL[c.level] : null, showFor ? c.group || null : null, runsLabel(c.startsOn, c.endsOn)].filter(Boolean).join(' · ')}</span>
                {' · '}
                {c.teachers.length ? <span className="text-ink-2">{c.teachers.join(', ')}</span> : 'No teacher yet'}
              </span>
            </span>
            <span className="num shrink-0 text-right text-12 text-ink-3 max-[1100px]:hidden">{fmt.plural(c.students, 'student')}</span>
            <span className="shrink-0 max-[560px]:hidden">
              <CourseStatusPill status={c.status} />
            </span>
            <CourseRowMenu c={c} onAct={(act) => onMenu(c, act)} />
          </div>
        </li>
      ))}
    </ul>
  );
}
