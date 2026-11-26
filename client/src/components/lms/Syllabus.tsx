'use client';

/**
 * A course set up through the college's curriculum. The curriculum says which steps it is taken through, what each is
 * called and how many units or outcomes it asks for (LMS → Settings → Curriculum); this asks for exactly those, in that
 * order. A college that teaches a different way keeps different steps, and the form follows it without being changed.
 *
 * The steps the app knows how to ask for:
 *  - **details** — its category, its L–T–P–C and the regulation it is under;
 *  - **objectives** — what the course sets out to do, a line each;
 *  - **units** — the syllabus proper: a title, its topics and how many periods it takes;
 *  - **outcomes** — what a student can do at the end (CO1, CO2 …);
 *  - **books** — the text books and the references;
 *  - **mapping** — each outcome against the programme outcomes, 0 to 3.
 */
import { Button, Field, Input, Textarea } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { STEP, type Curriculum, type CurriculumStep, type StepKind, type Syllabus } from '@/lib/lms';

/** The long of it: what a step is for and what a course fills in. Shown on the course’s Curriculum page, and on hover in Settings. */
const STEP_HELP: Record<StepKind, string> = {
  details: 'The numbers at the head of a syllabus page: the course’s category (PCC, HSMC, ESC …), the regulation it is taught under (R2021 …), and its L–T–P–C — lecture, tutorial and practical periods a week, and the credits they come to.',
  objectives: 'What the course sets out to do, a line each. The number beside the step is how many the form asks for; whoever makes the course can add more.',
  units: 'The syllabus proper. Each unit asks for a title, its topics as they read in the syllabus, and how many periods it takes — and the form adds the periods up as they are typed.',
  outcomes: 'What a student can do once they have passed, a line each, numbered CO1, CO2 … The number beside the step is how many the form asks for.',
  books: 'Two lists on one step: the text books a course is taught from, then its references.',
  mapping: 'Each course outcome against the programme outcomes, as accreditation asks for it: 1 slight, 2 moderate, 3 substantial, blank for not mapped. The number beside the step is how many programme outcomes the matrix has; name them under the steps.',
};
/** A list of lines — objectives, outcomes, books — kept at the length the curriculum asks for, and addable beyond it. */
function Lines({ label, hint, value, onChange, least, placeholder }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void; least: number; placeholder: (i: number) => string }) {
  const rows = value.length >= least ? value : [...value, ...Array.from({ length: least - value.length }, () => '')];
  return (
    <Field label={label} optional help={hint}>
      {() => (
        <div className="flex flex-col gap-1.5">
          {rows.map((line, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <span className="num w-6 shrink-0 pt-2 text-right text-12 text-ink-4">{i + 1}</span>
              <Input aria-label={`${label} ${i + 1}`} value={line} placeholder={placeholder(i)} onChange={(e) => onChange(rows.map((x, j) => (j === i ? e.target.value : x)))} />
              {rows.length > least && (
                <Button size="icon" variant="ghost" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                  <Icon name="x" size={12} />
                </Button>
              )}
            </div>
          ))}
          <Button size="sm" icon="plus" className="self-start" onClick={() => onChange([...rows, ''])}>
            Add one
          </Button>
        </div>
      )}
    </Field>
  );
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];

/** One step of the curriculum, asked for. */
export function SyllabusStep({ step, c, v, onChange }: { step: CurriculumStep; c: Curriculum; v: Syllabus; onChange: (v: Syllabus) => void }) {
  const set = (patch: Partial<Syllabus>) => onChange({ ...v, ...patch });

  if (step.kind === 'details')
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
          <Field label="Category" optional help="What kind of course it is in the regulation.">
            {(id) => (
              <select id={id} value={v.category} onChange={(e) => set({ category: e.target.value })} className="h-9 rounded-8 border border-control bg-white px-2.5 text-13 text-ink">
                <option value="">Not set</option>
                {(c.categories ?? []).map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
                {v.category && !(c.categories ?? []).includes(v.category) && <option value={v.category}>{v.category}</option>}
              </select>
            )}
          </Field>
          <Field label="Regulation" optional help="The regulation it is taught under — R2021, R2017 …">
            {(id) => <Input id={id} value={v.regulation} placeholder="R2021" onChange={(e) => set({ regulation: e.target.value })} />}
          </Field>
        </div>
        <Field label="L – T – P – C" optional help="Lecture, tutorial and practical periods a week, and the credits they come to.">
          {() => (
            <div className="flex flex-wrap items-end gap-2">
              {(['l', 't', 'p', 'c'] as const).map((k) => (
                <label key={k} className="flex flex-col gap-1 text-12 text-ink-3">
                  <span className="uppercase">{k === 'c' ? 'Credits' : k}</span>
                  <Input aria-label={k === 'c' ? 'Credits' : `${k.toUpperCase()} periods a week`} type="number" min={0} max={40} step="0.5" value={String(v.ltpc[k])} onChange={(e) => set({ ltpc: { ...v.ltpc, [k]: Number(e.target.value) || 0 } })} className="h-9 w-[84px]! text-center" />
                </label>
              ))}
              <span className="pb-2 text-12 text-ink-3">
                = <b className="num font-semibold text-ink">{v.ltpc.l}–{v.ltpc.t}–{v.ltpc.p}–{v.ltpc.c}</b>
              </span>
            </div>
          )}
        </Field>
      </div>
    );

  if (step.kind === 'objectives')
    return <Lines label={step.label} hint="What the course sets out to do." value={v.objectives} least={step.count} onChange={(objectives) => set({ objectives })} placeholder={(i) => `Objective ${i + 1}`} />;

  if (step.kind === 'outcomes')
    return <Lines label={step.label} hint="What a student can do once they have passed it." value={v.outcomes} least={step.count} onChange={(outcomes) => set({ outcomes })} placeholder={(i) => `CO${i + 1} — on finishing, a student can …`} />;

  if (step.kind === 'books')
    return (
      <div className="flex flex-col gap-3">
        <Lines label="Text books" value={v.books.text} least={2} onChange={(text) => set({ books: { ...v.books, text } })} placeholder={(i) => `Text book ${i + 1} — author, title, publisher, year`} />
        <Lines label="References" value={v.books.refs} least={2} onChange={(refs) => set({ books: { ...v.books, refs } })} placeholder={(i) => `Reference ${i + 1}`} />
      </div>
    );

  if (step.kind === 'units') {
    const units = v.units.length >= step.count ? v.units : [...v.units, ...Array.from({ length: step.count - v.units.length }, () => ({ title: '', topics: '', periods: 0 }))];
    const total = units.reduce((n, u) => n + (Number(u.periods) || 0), 0);
    const setUnit = (i: number, patch: Partial<Syllabus['units'][number]>) => set({ units: units.map((u, j) => (j === i ? { ...u, ...patch } : u)) });
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-12 text-ink-3">Each unit: what it is called, what it covers, and how many periods it takes.</span>
          <span className="num text-12 text-ink-3">
            {total} period{total === 1 ? '' : 's'} in all
          </span>
        </div>
        {units.map((u, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-10 border border-line-soft p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-7 shrink-0 items-center rounded-full bg-shell px-2.5 text-12 font-semibold text-ink-2">UNIT {ROMAN[i] ?? i + 1}</span>
              <Input aria-label={`Unit ${i + 1} title`} value={u.title} placeholder="What this unit is called" onChange={(e) => setUnit(i, { title: e.target.value })} className="min-w-[180px] flex-1" />
              <label className="flex items-center gap-1.5 text-12 text-ink-3">
                <Input aria-label={`Unit ${i + 1} periods`} type="number" min={0} max={200} value={String(u.periods)} onChange={(e) => setUnit(i, { periods: Number(e.target.value) || 0 })} className="w-[80px]! text-center" />
                periods
              </label>
              {units.length > step.count && (
                <Button size="icon" variant="ghost" aria-label={`Remove unit ${i + 1}`} onClick={() => set({ units: units.filter((_, j) => j !== i) })}>
                  <Icon name="x" size={12} />
                </Button>
              )}
            </div>
            <Textarea aria-label={`Unit ${i + 1} topics`} value={u.topics} rows={3} placeholder="Its topics, as they read in the syllabus — separated by commas or full stops." onChange={(e) => setUnit(i, { topics: e.target.value })} />
          </div>
        ))}
        <Button size="sm" icon="plus" className="self-start" onClick={() => set({ units: [...units, { title: '', topics: '', periods: 0 }] })}>
          Add a unit
        </Button>
      </div>
    );
  }

  // mapping: each outcome against the programme outcomes, 0 (not mapped) to 3 (strongly).
  const outcomes = v.outcomes.length ? v.outcomes : Array.from({ length: step.count }, () => '');
  const pos = c.programOutcomes ?? [];
  const at = (co: number, po: number) => v.mapping[String(co)]?.[String(po)] ?? 0;
  const put = (co: number, po: number, n: number) => set({ mapping: { ...v.mapping, [String(co)]: { ...(v.mapping[String(co)] ?? {}), [String(po)]: n } } });
  if (!pos.length) return <p className="text-13 text-ink-3">No programme outcomes set yet — add them in LMS → Settings → Curriculum.</p>;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-12 text-ink-3">How strongly each outcome meets each programme outcome: 1 slight, 2 moderate, 3 substantial. Blank means not mapped.</span>
      <div className="overflow-x-auto rounded-10 border border-card">
        <table className="w-full border-collapse text-13">
          <thead>
            <tr className="bg-subtle text-12 text-ink-3">
              <th className="border-b border-r border-line px-3 py-2 text-left font-medium">Outcome</th>
              {pos.map((po) => (
                <th key={po} className="w-[58px] border-b border-r border-line px-2 py-2 text-center font-medium last:border-r-0">
                  {po}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {outcomes.map((co, i) => (
              <tr key={i} className="border-b border-line-soft last:border-0">
                <td className="max-w-[260px] border-r border-line px-3 py-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="font-medium text-ink">CO{i + 1}</span>
                    {co && <span className="truncate text-11 text-ink-4">{co}</span>}
                  </span>
                </td>
                {pos.map((po, j) => (
                  <td key={po} className="border-r border-line p-0 text-center last:border-r-0">
                    <select
                      aria-label={`CO${i + 1} against ${po}`}
                      value={String(at(i, j) || '')}
                      onChange={(e) => put(i, j, Number(e.target.value) || 0)}
                      className={cx('h-9 w-full bg-transparent text-center text-13 outline-none', at(i, j) ? 'font-semibold text-ink' : 'text-ink-4')}
                    >
                      <option value="">—</option>
                      <option value="1">1</option>
                      <option value="2">2</option>
                      <option value="3">3</option>
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** What a step says about itself in the form's section summary. */
export function stepSummary(step: CurriculumStep, v: Syllabus): string {
  if (step.kind === 'details') return [v.category, v.regulation, `${v.ltpc.l}–${v.ltpc.t}–${v.ltpc.p}–${v.ltpc.c}`].filter(Boolean).join(' · ');
  if (step.kind === 'objectives') return `${v.objectives.filter((x) => x.trim()).length} of ${step.count}`;
  if (step.kind === 'outcomes') return `${v.outcomes.filter((x) => x.trim()).length} of ${step.count}`;
  if (step.kind === 'books') return `${v.books.text.filter((x) => x.trim()).length} text books · ${v.books.refs.filter((x) => x.trim()).length} references`;
  if (step.kind === 'units') {
    const done = v.units.filter((u) => u.title.trim() || u.topics.trim()).length;
    const periods = v.units.reduce((n, u) => n + (Number(u.periods) || 0), 0);
    return `${done} of ${step.count}${periods ? ` · ${periods} periods` : ''}`;
  }
  const mapped = Object.values(v.mapping).reduce((n, row) => n + Object.values(row).filter(Boolean).length, 0);
  return mapped ? `${mapped} mapped` : 'Not mapped yet';
}

export { STEP, STEP_HELP };
