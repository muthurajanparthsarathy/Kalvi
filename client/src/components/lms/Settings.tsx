'use client';

/**
 * LMS → Settings: what each staff course role (Teacher, Editor, Assistant) may do inside the courses it's enrolled in,
 * whether students are told about new work and marks, and the pedagogy catalogue — the teaching elements (Learn,
 * Practical, Practice, Test your skills …) courses pick from (course form → Pedagogy). Who may do what across courses (make courses, enrol, mark …
 * in their department or the whole college) is set on roles, in Roles & access → LMS — and Who has LMS lists those
 * roles here, with the people in them, since a person holding two of them gets both.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Dialog, ErrorState, Input, Notice, SkeletonLines, Toggle, useToast } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { api } from '@/lib/api';
import { CAP, COURSE_LAYOUT, elementNames, flatPedagogy, ROLE, STEP, STEP_KINDS, useLmsMe, type Cap, type Curriculum, type CurriculumStep, type Pedagogy, type StepKind } from '@/lib/lms';
import { STEP_HELP } from './Syllabus';
import { LmsFrame, SectionHead } from './Bits';

/** Who LMS is open for: the roles holding an LMS permission, and the people in them (server: home.ts → lmsAccess). */
type Access = {
  roles: Array<{ id: string; name: string; scope: string; people: number; permissions: number; opens: string[] }>;
  /** Staff only — students hold an LMS role too, and there is nothing to read in a list of all of them. */
  people: Array<{ id: string; name: string; designation: string | null; department: string | null; roles: string[] }>;
};
const SCOPE: Record<string, string> = { COLLEGE: 'Whole college', DEGREE: 'Their degrees', DEPARTMENT: 'Their departments', SECTION: 'Their sections', OWN: 'Their own' };

/**
 * Who has LMS — every role with an LMS permission, what it opens and how many people hold it, then those people with
 * all the LMS roles each of them has. A person's access is everything their roles allow together, so this is where an
 * access that isn't in the role you were just looking at shows itself.
 */
function AccessSection() {
  const q = useQuery({ queryKey: ['lms', 'settings', 'access'], queryFn: () => api.get<Access>('/lms/settings/access'), retry: false });
  const [find, setFind] = useState('');
  if (q.isError) return null;
  if (!q.data) return <SkeletonLines rows={5} />;
  const { roles, people } = q.data;
  if (!roles.length) return null;
  const t = find.trim().toLowerCase();
  const shown = people.filter((p) => !t || [p.name, p.designation ?? '', p.department ?? '', ...p.roles].join(' ').toLowerCase().includes(t));
  const many = people.filter((p) => p.roles.length > 1).length;
  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Who has LMS" hint="The roles holding an LMS permission, and the people in them. Change the ticks in Settings → Roles & access." />
      {many > 0 && (
        <Notice tone="info">
          {many === 1 ? 'One person holds' : `${many} people hold`} more than one of these roles — they get everything those roles allow together. Unticking a page on one role leaves it open if another of their
          roles still has it.
        </Notice>
      )}
      <div className="overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[720px] text-13">
          <thead>
            <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
              <th className="w-[200px] px-4 py-2.5 font-medium">Role</th>
              <th className="w-[150px] px-3 py-2.5 font-medium">Reaches</th>
              <th className="px-3 py-2.5 font-medium">Opens</th>
              <th className="w-[90px] px-3 py-2.5 text-right font-medium">People</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.id} className="border-b border-line-soft align-top last:border-0 hover:bg-subtle">
                <td className="px-4 py-3">
                  <Link href={`/roles/${r.id}`} className="font-medium text-ink hover:underline hover:underline-offset-2">
                    {r.name}
                  </Link>
                  <span className="num block text-12 text-ink-3">{r.permissions} permissions</span>
                </td>
                <td className="px-3 py-3 text-ink-2">{SCOPE[r.scope] ?? r.scope}</td>
                <td className="px-3 py-3">
                  {r.opens.length ? (
                    <span className="flex flex-wrap gap-1">
                      {r.opens.map((o) => (
                        <span key={o} className="rounded-full bg-shell px-2 py-px text-12 text-ink-2">
                          {o}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-12 text-ink-4">Nothing — it can only act, not see</span>
                  )}
                </td>
                <td className="num px-3 py-3 text-right text-ink-2">{r.people}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {people.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-13 font-medium text-ink">
              Staff with LMS <span className="num font-normal text-ink-3">{people.length}</span>
            </span>
            <Input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a person" placeholder="Find by name, department or role" className="h-9 w-[280px] max-[560px]:w-full" />
          </div>
          <div className="overflow-x-auto rounded-10 border border-card bg-white">
            <table className="w-full min-w-[640px] text-13">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                  <th className="px-4 py-2.5 font-medium">Person</th>
                  <th className="w-[140px] px-3 py-2.5 font-medium">Department</th>
                  <th className="px-3 py-2.5 font-medium">Their LMS roles</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 60).map((p) => (
                  <tr key={p.id} className="border-b border-line-soft align-top last:border-0 hover:bg-subtle">
                    <td className="px-4 py-3">
                      <span className="block font-medium text-ink">{p.name}</span>
                      {p.designation && <span className="block text-12 text-ink-3">{p.designation}</span>}
                    </td>
                    <td className="px-3 py-3 text-ink-2">{p.department ?? <span className="text-ink-4">—</span>}</td>
                    <td className="px-3 py-3">
                      <span className="flex flex-wrap gap-1">
                        {p.roles.map((r) => (
                          <span key={r} className={cx('rounded-full px-2 py-px text-12', p.roles.length > 1 ? 'bg-[#FFF1E2] text-[#B4610F]' : 'bg-shell text-ink-2')}>
                            {r}
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-13 text-ink-3">
                      Nobody matches that.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {shown.length > 60 && <p className="text-12 text-ink-3">Showing the first 60 of {shown.length} — narrow it with the search.</p>}
        </>
      )}
    </section>
  );
}

type Settings = { courseRoles: Record<'TEACHER' | 'EDITOR' | 'ASSISTANT', Cap[]>; notifyStudents: boolean; pedagogy: Pedagogy; curriculum: Curriculum };
const ROLES = ['TEACHER', 'EDITOR', 'ASSISTANT'] as const;
const CAPS = Object.keys(CAP) as Cap[];

export function LmsSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const me = useLmsMe();
  const q = useQuery({ queryKey: ['lms', 'settings'], queryFn: () => api.get<Settings>('/lms/settings') });
  const [s, setS] = useState<Settings | null>(null);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    if (q.data) setS(q.data);
  }, [q.data]);
  const edit = !!me.data?.editSettings;
  const dirty = !!s && !!q.data && JSON.stringify(s) !== JSON.stringify(q.data);
  const save = useMutation({
    mutationFn: () => api.put<Settings & { followers?: number }>('/lms/settings', s),
    onSuccess: (r) => {
      toast({ message: r.followers ? `Saved — ${r.followers} course${r.followers === 1 ? '' : 's'} on the curriculum changed with it` : 'LMS settings saved — they apply to every course now' });
      void qc.invalidateQueries({ queryKey: ['lms'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const toggle = (role: (typeof ROLES)[number], cap: Cap, on: boolean) =>
    setS((x) => (x ? { ...x, courseRoles: { ...x.courseRoles, [role]: on ? CAPS.filter((c) => c === cap || x.courseRoles[role].includes(c)) : x.courseRoles[role].filter((c) => c !== cap) } } : x));
  return (
    <LmsFrame
      crumbs={['Settings']}
      title="LMS settings"
      intro="What each course role may do inside the courses it’s enrolled in. Which pages they see at all is their role’s (Settings → Roles & access); this adds what they may do on those pages. Students always see their published courses and hand in their work."
      actions={
        edit ? (
          <Button size="sm" variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        ) : undefined
      }
    >
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !s ? (
        <SkeletonLines rows={6} />
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <SectionHead title="Course roles" hint="Ticked = people enrolled with that role can do it in their own courses — as far as their role’s LMS permissions let them in." />
            <div className="overflow-x-auto rounded-10 border border-card bg-white">
              <table className="w-full min-w-[640px] text-13">
                <thead>
                  <tr className="border-b border-line text-left text-12 text-ink-3">
                    <th className="px-4 py-2.5 font-medium">In their courses, they may</th>
                    {ROLES.map((r) => (
                      <th key={r} className="w-[120px] px-3 py-2.5 text-center font-medium">
                        <span className="block text-13 text-ink">{ROLE[r].label}</span>
                        <span className="font-normal">{ROLE[r].hint}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {CAPS.map((c) => (
                    <tr key={c} className="border-b border-line-soft last:border-0">
                      <td className="px-4 py-3">
                        <span className="block font-medium text-ink">{CAP[c].label}</span>
                        <span className="text-12 text-ink-3">{CAP[c].hint}</span>
                      </td>
                      {ROLES.map((r) => (
                        <td key={r} className="px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${ROLE[r].label}: ${CAP[c].label}`}
                            className="h-4 w-4 accent-[#17181B]"
                            checked={s.courseRoles[r].includes(c)}
                            disabled={!edit}
                            onChange={(e) => toggle(r, c, e.target.checked)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <AccessSection />
          <section className="flex items-center justify-between gap-4 rounded-10 border border-card bg-white px-4 py-3">
            <span className="flex flex-col">
              <span className="text-13 font-medium text-ink">Tell students about new work and marks</span>
              <span className="text-12 text-ink-3">In their inbox: an exercise is published in their course; their work is marked or sent back.</span>
            </span>
            <Toggle label="Tell students" checked={s.notifyStudents} disabled={!edit} onChange={(v) => setS({ ...s, notifyStudents: v })} />
          </section>
          <section id="lms-curriculum" className="flex flex-col gap-3 scroll-mt-24">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <SectionHead
                title="Curriculum"
                hint="The college’s own way of running a course: how it is laid out, what its outline’s levels are called, the teaching elements it gets, and the steps it is set up through. A course that picks Curriculum takes all of it from here."
              />
              <Button size="sm" icon="help" onClick={() => setHelp(true)}>
                How this works
              </Button>
            </div>
            <div className="flex flex-col gap-3 rounded-10 border border-card bg-white p-4">
              <div role="radiogroup" aria-label="How a course on the curriculum runs" className="grid grid-cols-2 gap-2 max-[640px]:grid-cols-1">
                {(['GRID', 'TABS'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    role="radio"
                    aria-checked={s.curriculum.layout === l}
                    disabled={!edit}
                    onClick={() => setS({ ...s, curriculum: { ...s.curriculum, layout: l } })}
                    className={cx('flex flex-col items-start rounded-10 border p-3 text-left', s.curriculum.layout === l ? 'border-ink bg-subtle shadow-[0_0_0_1px_var(--color-ink)]' : 'border-card hover:bg-subtle')}
                  >
                    <span className="text-13 font-semibold text-ink">{COURSE_LAYOUT[l].label}</span>
                    <span className="text-12 text-ink-3">{COURSE_LAYOUT[l].hint}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-12 text-ink-3">How many hierarchy levels an outline has, and what each is called.</span>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={s.curriculum.levelNames.length === n}
                      disabled={!edit}
                      onClick={() => setS({ ...s, curriculum: { ...s.curriculum, levelNames: Array.from({ length: n }, (_, i) => s.curriculum.levelNames[i] ?? '') } })}
                      className={cx('inline-flex h-8 items-center rounded-8 border px-2.5 text-12 font-medium', s.curriculum.levelNames.length === n ? 'border-ink bg-ink text-white' : 'border-control text-ink-2 hover:border-control-hover')}
                    >
                      {n} level{n === 1 ? '' : 's'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${s.curriculum.levelNames.length}, minmax(0, 1fr))` }}>
                {s.curriculum.levelNames.map((n, i) => (
                  <Input key={i} aria-label={`Hierarchy level ${i + 1}`} value={n} disabled={!edit} placeholder={['Module', 'Topic', 'Subtopic', 'Item'][i]} onChange={(e) => setS({ ...s, curriculum: { ...s.curriculum, levelNames: s.curriculum.levelNames.map((x, j) => (j === i ? e.target.value : x)) } })} />
                ))}
              </div>
              <span className="flex flex-col">
                <span className="text-125 font-medium text-[#2B2D31]">{s.curriculum.layout === 'TABS' ? 'Tabs' : 'Teaching elements'}</span>
                <span className="text-12 text-ink-3">Every course on the curriculum gets these, in this order.</span>
              </span>
              <ElementList items={s.curriculum.elements} edit={edit} onChange={(items) => setS({ ...s, curriculum: { ...s.curriculum, elements: items } })} />
            </div>
            <StepBuilder c={s.curriculum} edit={edit} onChange={(curriculum) => setS({ ...s, curriculum })} />
          </section>
          <section className="flex flex-col gap-3">
            <SectionHead title="Teaching elements" hint="The elements a course can use — Learn, Practical, Practice, Test your skills, Assignment, Certification … Each course picks its own in its details, plans hours for them on its outline, and keeps its resources and exercises under them." />
            <div className="max-w-[560px]">
              <ElementList items={elementNames(s.pedagogy)} edit={edit} onChange={(items) => setS({ ...s, pedagogy: flatPedagogy(items) })} />
            </div>
          </section>
          {help && <CurriculumHelp onClose={() => setHelp(false)} />}
          <Notice tone="info">
            Across courses — who makes courses, enrols people, adds content or marks work in their department or the whole college — is set on roles: <Link href="/roles" className="font-medium underline">Roles &amp; access → LMS</Link> (templates: LMS Manager, LMS Coordinator).
          </Notice>
        </>
      )}
    </LmsFrame>
  );
}



/**
 * What the curriculum is, end to end — for the person setting it up, who sees only short hints next to each field.
 * It is the explanation the Manage link on a course's form promises, so it says what is decided here, what a course
 * takes from it, what each step asks for, and what happens to the courses already on it when it changes.
 */
function CurriculumHelp({ onClose }: { onClose: () => void }) {
  const Step = ({ name, what, asks }: { name: string; what: string; asks: string }) => (
    <li className="flex flex-col gap-0.5 border-b border-line-soft pb-2 last:border-0">
      <span className="text-13 font-semibold text-ink">{name}</span>
      <span className="text-12 text-ink-2">{what}</span>
      <span className="text-12 text-ink-3">
        <b className="font-medium">A course fills in:</b> {asks}
      </span>
    </li>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={720}
      title="How the curriculum works"
      description="What is decided here, what a course takes from it, and what changes when you change it."
      footer={
        <Button variant="primary" onClick={onClose}>
          Got it
        </Button>
      }
    >
      <div className="flex flex-col gap-5 text-13 text-ink-2">
        <section className="flex flex-col gap-1.5">
          <h3 className="text-14 font-semibold text-ink">What it is</h3>
          <p>
            Most colleges run every course the same way — the same kind of outline, the same teaching elements, the same syllabus form to fill in. The curriculum is that way, written down once. A course then
            picks <b className="font-medium text-ink">Curriculum</b> in its details instead of being shaped one field at a time.
          </p>
          <p>A course that doesn’t pick it is unaffected and keeps whatever shape it was given.</p>
        </section>

        <section className="flex flex-col gap-1.5">
          <h3 className="text-14 font-semibold text-ink">What a course takes from it</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>
              <b className="font-medium text-ink">How it runs</b> — the structure grid (a column per teaching element, planned item by item) or learning tabs (each topic opening on its own tabs).
            </li>
            <li>
              <b className="font-medium text-ink">Its hierarchy levels</b> — how deep its outline goes and what each level is called: Module → Topic, or Unit → Lesson → Section, or whatever the college says.
            </li>
            <li>
              <b className="font-medium text-ink">Its teaching elements</b> — Learn, Practical, Practice … Every course gets the same set, so its grid, its Resources page and its reports all read alike.
            </li>
            <li>
              <b className="font-medium text-ink">The steps it is set up through</b> — below.
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-1.5">
          <h3 className="text-14 font-semibold text-ink">The steps</h3>
          <p>
            Each step is one section of the course’s form. Keep the ones the college uses, call them what it calls them, and put them in the order it writes them in. A step switched off is never asked for.
            The set starts as an Anna University syllabus; it is yours to change.
          </p>
          <ul className="flex flex-col gap-2 rounded-10 border border-line-soft p-3">
            <Step name="Course details" what="The numbers that sit at the head of a syllabus page." asks="its category (PCC, HSMC …), the regulation it is taught under, and its L–T–P–C — lecture, tutorial and practical periods a week, and the credits they come to." />
            <Step name="Course objectives" what="What the course sets out to do, before anyone has taken it." asks="a line each. How many it asks for is the number you set beside the step." />
            <Step name="Units" what="The syllabus proper — what is taught, unit by unit." asks="each unit’s title, its topics as they read in the syllabus, and how many periods it takes. The form adds up the periods as they are typed." />
            <Step name="Course outcomes" what="What a student can do once they have passed — CO1, CO2 …" asks="a line each, numbered for you." />
            <Step name="Text books and references" what="What it is taught and read from." asks="two lists — text books, then references." />
            <Step name="CO–PO mapping" what="Each outcome against the programme outcomes, as the accreditation asks for." asks="a matrix: 1 slight, 2 moderate, 3 substantial, blank for not mapped. The programme outcomes it maps against are the ones you list under the steps." />
          </ul>
        </section>

        <section className="flex flex-col gap-1.5">
          <h3 className="text-14 font-semibold text-ink">When you change it</h3>
          <p>
            Saving writes the new shape over <b className="font-medium text-ink">every course that follows the curriculum</b> — its layout, its hierarchy levels and its teaching elements. The toast says how many
            moved with it, and the audit log records it.
          </p>
          <p>
            What a course has already filled in is <b className="font-medium text-ink">kept</b>: its units, objectives and outcomes stay as they are. Switching a step off hides it from the form; switching it back
            on brings what was there back.
          </p>
          <p className="text-ink-3">A course’s own outline, its resources and its exercises are never touched by a change here.</p>
        </section>

        <section className="flex flex-col gap-1.5">
          <h3 className="text-14 font-semibold text-ink">Setting a course up on it</h3>
          <p>
            In the course’s details, <b className="font-medium text-ink">Course hierarchy → Curriculum</b>. The hierarchy and element fields give way to a summary of what the college decided, and the steps
            you kept appear below as numbered sections, in your order, for whoever is making the course to fill in.
          </p>
        </section>
      </div>
    </Dialog>
  );
}

/**
 * The steps a course on the curriculum is set up through. Keep the ones the college uses, call them what it calls them,
 * put them in its own order and say how many units or outcomes they ask for. A step switched off is not asked for at
 * all. The set starts as an Anna University syllabus — details, objectives, units, outcomes, books, CO–PO mapping —
 * and is the college's to change from there.
 */

function StepBuilder({ c, edit, onChange }: { c: Curriculum; edit: boolean; onChange: (c: Curriculum) => void }) {
  const steps = c.steps ?? [];
  const set = (i: number, patch: Partial<CurriculumStep>) => onChange({ ...c, steps: steps.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const move = (i: number, by: number) => {
    const to = i + by;
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    [next[i], next[to]] = [next[to]!, next[i]!];
    onChange({ ...c, steps: next });
  };
  const add = (kind: StepKind) => onChange({ ...c, steps: [...steps, { key: `${kind}${Date.now().toString(36)}`, kind, label: STEP[kind].label, on: true, count: kind === 'mapping' ? 12 : 5 }] });
  const spare = STEP_KINDS.filter((k) => !steps.some((x) => x.kind === k));
  return (
    <div className="flex flex-col gap-3 rounded-10 border border-card bg-white p-4">
      <span className="flex flex-col">
        <span className="text-125 font-medium text-[#2B2D31]">Setting a course up</span>
        <span className="text-12 text-ink-3">The steps a course on the curriculum is taken through, in this order. Switch off what the college doesn’t use.</span>
      </span>
      <ul className="flex flex-col gap-2">
        {steps.map((step, i) => (
          <li key={step.key} className={cx('flex flex-wrap items-center gap-2 rounded-10 border p-2.5', step.on ? 'border-line-soft' : 'border-dashed border-line-soft opacity-60')}>
            <span className="num w-5 text-right text-12 text-ink-4">{i + 1}</span>
            <Toggle label={`Use ${step.label}`} checked={step.on} disabled={!edit} onChange={(v) => set(i, { on: v })} />
            <span className="flex min-w-[180px] flex-1 flex-col">
              <Input aria-label={`Step ${i + 1} name`} value={step.label} disabled={!edit} onChange={(e) => set(i, { label: e.target.value })} className="h-8" />
              <span className="pt-0.5 text-11 text-ink-4" title={STEP_HELP[step.kind]}>
                {STEP[step.kind].hint}
              </span>
            </span>
            {STEP[step.kind].counts && (
              <label className="flex items-center gap-1.5 text-12 text-ink-3">
                <Input aria-label={`How many ${STEP[step.kind].counts}`} type="number" min={1} max={20} value={String(step.count)} disabled={!edit} onChange={(e) => set(i, { count: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} className="h-8 w-[72px]! text-center" />
                {STEP[step.kind].counts}
              </label>
            )}
            {edit && (
              <span className="flex items-center">
                <Button size="icon" variant="ghost" aria-label={`Move ${step.label} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <Icon d="m6 15 6-6 6 6" size={12} />
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Move ${step.label} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}>
                  <Icon d="m6 9 6 6 6-6" size={12} />
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Remove ${step.label}`} onClick={() => onChange({ ...c, steps: steps.filter((_, j) => j !== i) })}>
                  <Icon name="x" size={12} />
                </Button>
              </span>
            )}
          </li>
        ))}
        {!steps.length && <li className="text-12 text-ink-4">No steps yet — a course on the curriculum is set up like any other.</li>}
      </ul>
      {edit && spare.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-12 text-ink-3">Add a step:</span>
          {spare.map((k) => (
            <Button key={k} size="sm" icon="plus" onClick={() => add(k)}>
              {STEP[k].label}
            </Button>
          ))}
        </div>
      )}
      {steps.some((x) => x.on && x.kind === 'mapping') && (
        <LabelBoxLite label="Programme outcomes" hint="What a CO–PO mapping maps against, in order.">
          <Input aria-label="Programme outcomes" value={(c.programOutcomes ?? []).join(', ')} disabled={!edit} onChange={(e) => onChange({ ...c, programOutcomes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
        </LabelBoxLite>
      )}
      {steps.some((x) => x.on && x.kind === 'details') && (
        <LabelBoxLite label="Course categories" hint="What a course’s category may be — PCC, HSMC, ESC …">
          <Input aria-label="Course categories" value={(c.categories ?? []).join(', ')} disabled={!edit} onChange={(e) => onChange({ ...c, categories: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
        </LabelBoxLite>
      )}
    </div>
  );
}

/** A label and a hint over one field. */
function LabelBoxLite({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-125 font-medium text-[#2B2D31]">{label}</span>
      <span className="text-12 text-ink-3">{hint}</span>
      {children}
    </label>
  );
}

/** The college's teaching elements, in order: add, rename in place, remove, move. */
function ElementList({ items, edit, onChange }: { items: string[]; edit: boolean; onChange: (items: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const name = draft.trim();
    if (!name || items.some((x) => x.toLowerCase() === name.toLowerCase()) || items.length >= 20) return;
    onChange([...items, name]);
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-2 rounded-10 border border-card bg-white p-3.5">
      <span className="flex flex-col">
        <span className="self-start rounded-full bg-shell px-2 text-115 font-medium text-ink-2">Elements</span>
        <span className="pt-1 text-12 text-ink-3">In the order a course's grid shows them.</span>
      </span>
      <ul className="flex flex-col gap-1">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <span className="num w-4 text-right text-12 text-ink-4">{i + 1}</span>
            <Input aria-label={`Element ${i + 1}`} value={it} disabled={!edit} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} className="h-8" />
            {edit && (
              <>
                <Button size="icon" variant="ghost" aria-label={`Move ${it} up`} disabled={i === 0} onClick={() => onChange(items.map((x, j) => (j === i - 1 ? items[i]! : j === i ? items[i - 1]! : x)))}>
                  <Icon d="m6 15 6-6 6 6" size={12} />
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Remove ${it}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
                  <Icon name="x" size={12} />
                </Button>
              </>
            )}
          </li>
        ))}
        {!items.length && <li className="text-12 text-ink-4">None yet.</li>}
      </ul>
      {edit && (
        <div className="flex items-center gap-1.5">
          <Input aria-label="New element" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder="Add an element…" className="h-8" />
          <Button size="sm" icon="plus" onClick={add} disabled={!draft.trim()}>
            Add
          </Button>
        </div>
      )}
    </div>
  );
}
