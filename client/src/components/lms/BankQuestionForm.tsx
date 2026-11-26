'use client';

/**
 * LMS → Question bank — the form for one bank question: a new one, or one being changed.
 *
 * Its first section is where the question applies: General (the whole college), a Degree, or one Department — the
 * degrees and departments being Academic Structure's, with Dynamic fields → Degrees & departments' own names offered
 * alongside for the ones Academic Structure doesn't have yet. Nothing here is tied to a course, a subject or an
 * exercise; a bank question is written once and picked up by any exercise later.
 *
 * Then the question itself. Which fields show follows its type, exactly as an exercise question's form does: choices
 * with the right ones ticked, a dropdown, true / false, accepted short answers, an essay's model answer, a number ± a
 * tolerance, pairs to match, items in order — or, for a programming question, the problem's constraints, hints and
 * link, its language, starter code and the teacher's solution, and its test cases. The rules are the server's
 * (lms/bank.ts, which runs the exercise question's own checks).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Button, ComboSelect, Dialog, Field, Input, Notice, Segmented, Select, Textarea, Toggle, useToast } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { starterFor, fnNameError } from '@/lib/codefn';
import { DIFFICULTY, QTYPE, type CodeConfig, type Difficulty, type Option, type QuestionType } from '@/lib/lms';
import { BANK_TYPES, GROUP, namedPlaces, SCOPE, useSaveBankQuestion, type BankBody, type BankGroup, type BankOptions, type BankQuestion, type BankScope } from '@/lib/lmsBank';
import { isBlankHtml } from '@/lib/richText';
import { TickRow } from './Bits';
import { CodeSetup } from './Code';
import { LabelBox } from './FormBits';
import { RichTextEditor } from './RichText';

const newId = () => Math.random().toString(36).slice(2, 8);
const blankOptions = (n: number): Option[] => Array.from({ length: n }, () => ({ id: newId(), text: '' }));
const NEW_CODE: CodeConfig = { language: 'python', starter: '', tests: [{ input: '', output: '', sample: true }], title: '', constraints: [], hints: [], solution: '', link: '' };
/** The choice types — their options are typed and one or more ticked. */
const CHOICE: QuestionType[] = ['SINGLE', 'MULTIPLE', 'DROPDOWN'];
const DIFFS: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];

/** One section of the form. */
function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-12 border border-card bg-white p-4">
      <div className="flex flex-col">
        <h2 className="text-14 font-semibold text-ink">{title}</h2>
        {hint && <span className="text-12 text-ink-3">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

// ───────────── Step one: which kind ─────────────

/**
 * Create question, step one: MCQ or Programming. Those are the only two kinds the bank keeps — the type within the kind
 * (one right choice, matching, a number …) is picked in the form itself.
 */
export function BankTypeChooser({ onPick, onClose }: { onPick: (g: BankGroup) => void; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title="Create question"
      description="Which kind of question to add to the bank."
      confirmDiscard={false}
      footer={<Button onClick={onClose}>Cancel</Button>}
    >
      <div className="flex flex-col gap-2.5">
        {(Object.keys(GROUP) as BankGroup[]).map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => onPick(g)}
            className="group flex w-full items-center gap-3 rounded-12 border border-card bg-white p-4 text-left hover:border-control-hover hover:bg-subtle"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-9 bg-accent-wash text-accent">
              <Icon name={GROUP[g].icon as IconName} size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-13 font-semibold text-ink">{GROUP[g].long}</span>
              <span className="block text-12 text-ink-3">{GROUP[g].hint}</span>
            </span>
            <Icon name="chevRight" size={15} className="shrink-0 text-ink-4" />
          </button>
        ))}
      </div>
    </Dialog>
  );
}

// ───────────── The form ─────────────

export function BankQuestionDialog({
  group,
  question,
  options: opts,
  onClose,
  onSaved,
}: {
  /** Which kind is being written — a new question's, or the one it already is. */
  group: BankGroup;
  question: BankQuestion | null;
  options: BankOptions | undefined;
  onClose: () => void;
  /** Saved: the list refreshes itself; `again` keeps the form open, blank, for the next question. */
  onSaved?: (again: boolean) => void;
}) {
  const toast = useToast();
  const q = question;
  const types = BANK_TYPES[group];
  const [type, setType] = useState<QuestionType>(q?.type ?? (group === 'PROGRAM' ? 'CODE' : 'SINGLE'));

  // Where it applies.
  const [scope, setScope] = useState<BankScope>(q?.scope ?? 'GENERAL');
  const [degreeId, setDegreeId] = useState(q?.degree?.id ?? '');
  const [degreeName, setDegreeName] = useState(q?.degreeName ?? '');
  const [departmentId, setDepartmentId] = useState(q?.department?.id ?? '');
  const [departmentName, setDepartmentName] = useState(q?.departmentName ?? '');

  // The question.
  const [category, setCategory] = useState(q?.category ?? '');
  const [prompt, setPrompt] = useState(q?.prompt ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty | ''>(q?.difficulty ?? 'MEDIUM');
  const [marks, setMarks] = useState(String(q?.marks ?? 1));
  const [isActive, setIsActive] = useState(q?.isActive ?? true);
  const [options, setOptions] = useState<Option[]>(q?.options.length && q.type !== 'TRUE_FALSE' ? q.options : blankOptions(4));
  const [answer, setAnswer] = useState<string[]>(Array.isArray(q?.answer) ? q.answer : q?.answer ? [q.answer] : []);
  const [accepted, setAccepted] = useState(q?.type === 'SHORT' && Array.isArray(q.answer) ? q.answer.join('\n') : '');
  const [number, setNumber] = useState(q?.type === 'NUMERIC' && typeof q.answer === 'string' ? q.answer : '');
  const [tolerance, setTolerance] = useState(q?.tolerance ? String(q.tolerance) : '0');
  const [modelAnswer, setModelAnswer] = useState(q?.modelAnswer ?? '');
  const [pairs, setPairs] = useState(q?.pairs?.length ? q.pairs : [0, 1, 2].map(() => ({ id: newId(), left: '', right: '' })));
  const [code, setCode] = useState<CodeConfig>(q?.config ? { ...NEW_CODE, ...q.config } : NEW_CODE);
  const [explaining, setExplaining] = useState(!!q?.explanation);
  const [explanation, setExplanation] = useState(q?.explanation ?? '');

  // How it's classified.
  const [problemType, setProblemType] = useState(q?.problemType ?? '');
  // Not typed on the form any more; a question that already has topics keeps them when it's changed.
  const [topics] = useState<string[]>(q?.topics ?? []);
  const [tags, setTags] = useState<string[]>(q?.tags ?? []);
  const [timeComplexity, setTimeComplexity] = useState(q?.timeComplexity ?? '');
  const [spaceComplexity, setSpaceComplexity] = useState(q?.spaceComplexity ?? '');

  const [err, setErr] = useState<Record<string, string>>({});
  const save = useSaveBankQuestion(q?.id ?? null);

  // Academic Structure's degrees and departments, with Dynamic fields' own names offered alongside.
  const degrees = opts?.degrees ?? [];
  const depts = (opts?.departments ?? []).filter((d) => !degreeId || d.degreeId === degreeId);
  const named = useMemo(() => namedPlaces(opts, { degreeId: degreeId || undefined, degreeName: degreeName || undefined }), [opts, degreeId, degreeName]);

  const pickDegree = (v: string) => {
    // A value starting "name:" is one of Dynamic fields' — kept by name, as a course keeps it.
    const isName = v.startsWith('name:');
    setDegreeId(isName ? '' : v);
    setDegreeName(isName ? v.slice(5) : '');
    setDepartmentId('');
    setDepartmentName('');
  };
  const pickDepartment = (v: string) => {
    const isName = v.startsWith('name:');
    setDepartmentId(isName ? '' : v);
    setDepartmentName(isName ? v.slice(5) : '');
  };

  const changeType = (t: QuestionType) => {
    setType(t);
    if (t === 'TRUE_FALSE') setAnswer((x) => (x[0] === 'T' || x[0] === 'F' ? x : ['T']));
    else if (t === 'SINGLE' || t === 'DROPDOWN') setAnswer((x) => x.slice(0, 1));
    if (t === 'ORDERING' && options.length < 2) setOptions(blankOptions(3));
  };

  const setOption = (id: string, text: string) => setOptions((xs) => xs.map((o) => (o.id === id ? { ...o, text } : o)));
  const addOption = () => setOptions((xs) => (xs.length < 12 ? [...xs, { id: newId(), text: '' }] : xs));
  const removeOption = (id: string) => {
    setOptions((xs) => (xs.length > 2 ? xs.filter((o) => o.id !== id) : xs));
    setAnswer((a) => a.filter((x) => x !== id));
  };
  const tick = (id: string) => setAnswer((a) => (type === 'MULTIPLE' ? (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]) : [id]));

  const filled = options.filter((o) => o.text.trim());

  const check = () => {
    const e: Record<string, string> = {};
    if (scope === 'DEGREE' && !degreeId && !degreeName) e.degreeId = 'Pick the degree';
    if (scope === 'DEPARTMENT') {
      if (!degreeId && !degreeName) e.degreeId = 'Pick the degree';
      if (!departmentId && !departmentName) e.departmentId = 'Pick the department';
    }
    if (isBlankHtml(prompt)) e.prompt = type === 'CODE' ? 'Describe the problem' : 'Write the question';
    if (type === 'CODE' && !code.title?.trim()) e.title = 'Give the problem a title';
    if (CHOICE.includes(type)) {
      if (filled.length < 2) e.options = 'Give at least two choices';
      else if (!answer.some((x) => filled.some((o) => o.id === x))) e.answer = type === 'MULTIPLE' ? 'Tick the right answers' : 'Tick the right answer';
    }
    if (type === 'ORDERING' && filled.length < 2) e.options = 'Give at least two items';
    if (type === 'NUMERIC' && !(number.trim() !== '' && Number.isFinite(Number(number)))) e.answer = 'Give the right number';
    if (type === 'MATCHING' && pairs.filter((x) => x.left.trim() && x.right.trim()).length < 2) e.pairs = 'Give at least two pairs — both sides filled';
    if (type === 'CODE' && code.mode === 'function') {
      const bad = fnNameError(code.fn?.name ?? '');
      if (bad) e.code = bad;
      else if ((code.fn?.params ?? []).some((x) => fnNameError(x.name))) e.code = 'Give every parameter a plain name — letters, numbers and _';
    }
    if (explaining && !explanation.trim()) e.explanation = 'Write the explanation, or untick it';
    return e;
  };

  const body = (): BankBody => {
    const opts2 = CHOICE.includes(type) || type === 'ORDERING' ? filled : [];
    const config =
      type === 'CODE'
        ? {
            ...code,
            // Function based: the starter is the contract's, written down here as any other starter would be.
            starter: code.mode === 'function' ? starterFor(code.language, code.fn) : code.starter,
            tests: code.tests.filter((t) => t.input.trim() || t.output.trim()),
            constraints: (code.constraints ?? []).map((x) => x.trim()).filter(Boolean),
            hints: (code.hints ?? []).filter((h) => h.text.trim()),
          }
        : type === 'MATCHING'
          ? { pairs: pairs.filter((x) => x.left.trim() || x.right.trim()) }
          : type === 'NUMERIC'
            ? { tolerance: Number(tolerance) || 0 }
            : type === 'LONG'
              ? { modelAnswer }
              : null;
    return {
      type,
      prompt,
      options: opts2,
      answer:
        type === 'MULTIPLE'
          ? answer.filter((x) => opts2.some((o) => o.id === x))
          : type === 'SHORT'
            ? accepted.split('\n').map((x) => x.trim()).filter(Boolean)
            : type === 'NUMERIC'
              ? number.trim()
              : type === 'SINGLE' || type === 'DROPDOWN' || type === 'TRUE_FALSE'
                ? (answer[0] ?? null)
                : null,
      marks: marks.trim() === '' ? 1 : Number(marks) || 0,
      difficulty: difficulty || null,
      explanation: explaining ? explanation.trim() || null : null,
      config: config as Record<string, unknown> | null,
      // Not asked on the form: whether an answer is compulsory is the exercise's call, set there once it picks the question up.
      required: false,
      scope,
      degreeId: scope === 'GENERAL' ? null : degreeId || null,
      departmentId: scope === 'DEPARTMENT' ? departmentId || null : null,
      degreeName: scope === 'GENERAL' || degreeId ? null : degreeName || null,
      departmentName: scope === 'DEPARTMENT' && !departmentId ? departmentName || null : null,
      category: category.trim() || null,
      problemType: problemType || null,
      topics,
      tags,
      timeComplexity: timeComplexity.trim() || null,
      spaceComplexity: spaceComplexity.trim() || null,
      isActive,
    };
  };

  const blank = () => {
    setPrompt('');
    setOptions(blankOptions(4));
    setAnswer([]);
    setAccepted('');
    setNumber('');
    setTolerance('0');
    setModelAnswer('');
    setPairs([0, 1, 2].map(() => ({ id: newId(), left: '', right: '' })));
    setCode({ ...NEW_CODE, language: code.language });
    setExplaining(false);
    setExplanation('');
    setErr({});
  };

  const submit = async (again: boolean) => {
    const e = check();
    setErr(e);
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync(body());
      toast({ message: q ? 'Question saved' : 'Question added to the bank' });
      if (again && !q) blank();
      else onClose();
      onSaved?.(again && !q);
    } catch (ex) {
      // The server's own field messages (its checks are the exercise question's) go on the fields they name.
      const fields = ex instanceof ApiError ? ex.fieldErrors : {};
      const keys = Object.keys(fields);
      if (keys.length) setErr(Object.fromEntries(keys.map((k) => [k.replace(/^config\./, ''), fields[k]!])));
      else toast({ message: ex instanceof Error ? ex.message : 'Could not save the question', tone: 'error' });
    }
  };

  const busy = save.isPending;

  return (
    <Dialog
      open
      onClose={onClose}
      width={880}
      title={q ? `Edit ${GROUP[group].long.toLowerCase()}` : `New ${GROUP[group].long.toLowerCase()}`}
      description="It belongs to no course — any exercise can pick it up later."
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {!q && (
            <Button onClick={() => void submit(true)} disabled={busy}>
              Save &amp; add another
            </Button>
          )}
          <Button variant="primary" onClick={() => void submit(false)} loading={busy}>
            {q ? 'Save question' : 'Add to bank'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        {/* ── Where it applies ── */}
        <Panel title="Where it applies" hint="Not a course — a degree and a department, or General for the whole college.">
          <Segmented
            label="Where it applies"
            value={scope}
            onChange={(v) => {
              setScope(v);
              if (v === 'GENERAL') {
                setDegreeId('');
                setDegreeName('');
              }
              if (v !== 'DEPARTMENT') {
                setDepartmentId('');
                setDepartmentName('');
              }
            }}
            options={(Object.keys(SCOPE) as BankScope[]).map((s) => ({ value: s, label: SCOPE[s].label }))}
          />
          <p className="text-12 text-ink-3">{SCOPE[scope].hint}</p>
          {scope !== 'GENERAL' && (
            <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
              <Field label="Degree" required error={err.degreeId}>
                {(id, _m, invalid) => (
                  <Select id={id} invalid={invalid} value={degreeId || (degreeName ? `name:${degreeName}` : '')} onChange={(e) => pickDegree(e.target.value)}>
                    <option value="">Pick the degree</option>
                    {degrees.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.shortName} — {d.name}
                      </option>
                    ))}
                    {named.degrees.length > 0 && (
                      <optgroup label="Dynamic fields — not in Academic Structure yet">
                        {named.degrees.map((n) => (
                          <option key={n} value={`name:${n}`}>
                            {n}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </Select>
                )}
              </Field>
              {scope === 'DEPARTMENT' && (
                <Field label="Department" required error={err.departmentId}>
                  {(id, _m, invalid) => (
                    <Select id={id} invalid={invalid} value={departmentId || (departmentName ? `name:${departmentName}` : '')} onChange={(e) => pickDepartment(e.target.value)}>
                      <option value="">Pick the department</option>
                      {depts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                      {named.departments.length > 0 && (
                        <optgroup label="Dynamic fields — not in Academic Structure yet">
                          {named.departments.map((n) => (
                            <option key={n.name} value={`name:${n.name}`}>
                              {n.name} ({n.degree})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </Select>
                  )}
                </Field>
              )}
            </div>
          )}
        </Panel>

        {/* ── The question ── */}
        <Panel title="Question details">
          <div className="grid grid-cols-[minmax(0,1.4fr)_150px_110px] items-start gap-3 max-[820px]:grid-cols-1">
            <Field label="Type" required>
              {(id) => (
                <Select id={id} value={type} onChange={(e) => changeType(e.target.value as QuestionType)} disabled={types.length < 2}>
                  {types.map((t) => (
                    <option key={t} value={t}>
                      {QTYPE[t].label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Difficulty">
              {(id) => (
                <Select id={id} value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty | '')}>
                  <option value="">Not set</option>
                  {DIFFS.map((d) => (
                    <option key={d} value={d}>
                      {DIFFICULTY[d]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Marks" optional help="A default. The exercise that picks it up sets what it really counts for.">
              {(id) => <Input id={id} type="number" min={0} max={100} step="0.5" value={marks} onChange={(e) => setMarks(e.target.value)} placeholder="1" />}
            </Field>
          </div>
          <p className="text-12 text-ink-3">{QTYPE[type].hint}</p>
          <Field label="Category" optional help="What it's about — “Arrays”, “DBMS”. Typed once, then offered to the next question.">
            {(id) => <ComboSelect id={id} options={opts?.categories ?? []} value={category ? [category] : []} onChange={(v) => setCategory(v[0] ?? '')} placeholder="Pick or type a category" noun="category" />}
          </Field>
          {type === 'CODE' && (
            <Field label="Problem title" required error={err.title}>
              {(id, _m, invalid) => <Input id={id} invalid={invalid} value={code.title ?? ''} onChange={(e) => setCode({ ...code, title: e.target.value })} placeholder="Two Sum" />}
            </Field>
          )}
          <LabelBox label={type === 'CODE' ? 'Problem statement' : 'Question'} required>
            <RichTextEditor value={prompt} onChange={setPrompt} invalid={!!err.prompt} placeholder={type === 'CODE' ? 'What the program must do…' : 'The question as students read it…'} minHeight={140} />
            {err.prompt && <span className="text-12 text-danger">{err.prompt}</span>}
          </LabelBox>
        </Panel>

        {/* ── Its answer, by type ── */}
        {type !== 'CODE' && (
          <Panel title="Answer">
            {(CHOICE.includes(type) || type === 'ORDERING') && (
              <div className="flex flex-col gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">
                  {type === 'ORDERING' ? 'Items, in the right order' : 'Choices'}
                  <span className="text-danger"> *</span>
                </span>
                {options.map((o, i) => (
                  <div key={o.id} className="flex items-center gap-2">
                    {type !== 'ORDERING' ? (
                      <button
                        type="button"
                        aria-label={`Mark choice ${i + 1} right`}
                        aria-pressed={answer.includes(o.id)}
                        onClick={() => tick(o.id)}
                        className={cx(
                          'flex h-7 w-7 shrink-0 items-center justify-center border text-ink-4',
                          type === 'MULTIPLE' ? 'rounded-6' : 'rounded-full',
                          answer.includes(o.id) ? 'border-ink bg-ink text-white' : 'border-control hover:border-control-hover',
                        )}
                      >
                        {answer.includes(o.id) ? <Icon name="check" size={13} strokeWidth={3} /> : <span className="num text-11">{i + 1}</span>}
                      </button>
                    ) : (
                      <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-6 bg-shell text-11 text-ink-3">{i + 1}</span>
                    )}
                    <Input value={o.text} onChange={(e) => setOption(o.id, e.target.value)} placeholder={type === 'ORDERING' ? `Item ${i + 1}` : `Choice ${i + 1}`} className="flex-1" />
                    <Button size="icon" variant="ghost" aria-label={`Remove ${i + 1}`} disabled={options.length <= 2} onClick={() => removeOption(o.id)}>
                      <Icon name="x" size={13} />
                    </Button>
                  </div>
                ))}
                {options.length < 12 && (
                  <Button size="sm" variant="ghost" icon="plus" className="self-start" onClick={addOption}>
                    {type === 'ORDERING' ? 'Add item' : 'Add choice'}
                  </Button>
                )}
                <p className="text-12 text-ink-3">
                  {type === 'ORDERING' ? 'Students see them shuffled — this is the right order.' : type === 'MULTIPLE' ? 'Tick every right choice.' : 'Tick the one right choice.'}
                </p>
                {(err.options || err.answer) && <span className="text-12 text-danger">{err.options || err.answer}</span>}
              </div>
            )}
            {type === 'TRUE_FALSE' && (
              <Field label="Right answer" required error={err.answer}>
                {() => <Segmented label="Right answer" value={answer[0] === 'F' ? 'F' : 'T'} onChange={(v) => setAnswer([v])} options={[{ value: 'T', label: 'True' }, { value: 'F', label: 'False' }]} />}
              </Field>
            )}
            {type === 'SHORT' && (
              <Field label="Accepted answers" optional help="One a line, any case. Leave it empty and whoever uses it marks the answers by hand." error={err.answer}>
                {(id, _m, invalid) => <Textarea id={id} invalid={invalid} rows={4} value={accepted} onChange={(e) => setAccepted(e.target.value)} placeholder={'42\nforty two'} />}
              </Field>
            )}
            {type === 'LONG' && (
              <Field label="Model answer" optional help="Shown to whoever marks it, never to students.">
                {(id) => <Textarea id={id} rows={5} value={modelAnswer} onChange={(e) => setModelAnswer(e.target.value)} />}
              </Field>
            )}
            {type === 'NUMERIC' && (
              <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
                <Field label="Right number" required error={err.answer}>
                  {(id, _m, invalid) => <Input id={id} invalid={invalid} value={number} onChange={(e) => setNumber(e.target.value)} placeholder="3.14" />}
                </Field>
                <Field label="Tolerance" help="± this much still counts as right.">
                  {(id) => <Input id={id} type="number" min={0} step="any" value={tolerance} onChange={(e) => setTolerance(e.target.value)} />}
                </Field>
              </div>
            )}
            {type === 'MATCHING' && (
              <div className="flex flex-col gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">
                  Pairs<span className="text-danger"> *</span>
                </span>
                {pairs.map((p, i) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <Input value={p.left} onChange={(e) => setPairs((xs) => xs.map((x) => (x.id === p.id ? { ...x, left: e.target.value } : x)))} placeholder={`Left ${i + 1}`} className="flex-1" />
                    <Icon name="chevRight" size={14} className="shrink-0 text-ink-4" />
                    <Input value={p.right} onChange={(e) => setPairs((xs) => xs.map((x) => (x.id === p.id ? { ...x, right: e.target.value } : x)))} placeholder={`Right ${i + 1}`} className="flex-1" />
                    <Button size="icon" variant="ghost" aria-label={`Remove pair ${i + 1}`} disabled={pairs.length <= 2} onClick={() => setPairs((xs) => xs.filter((x) => x.id !== p.id))}>
                      <Icon name="x" size={13} />
                    </Button>
                  </div>
                ))}
                {pairs.length < 12 && (
                  <Button size="sm" variant="ghost" icon="plus" className="self-start" onClick={() => setPairs((xs) => [...xs, { id: newId(), left: '', right: '' }])}>
                    Add pair
                  </Button>
                )}
                <p className="text-12 text-ink-3">Students see the right-hand sides shuffled.</p>
                {err.pairs && <span className="text-12 text-danger">{err.pairs}</span>}
              </div>
            )}
          </Panel>
        )}

        {/* ── A programming question's own sections ── */}
        {type === 'CODE' && (
          <>
            <Panel title="Problem details" hint="Constraints and hints students read, and the problem elsewhere if it has one.">
              <div className="flex flex-col gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">
                  Constraints<span className="font-normal text-ink-3"> · optional</span>
                </span>
                {(code.constraints ?? []).map((c, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input value={c} onChange={(e) => setCode({ ...code, constraints: (code.constraints ?? []).map((x, j) => (j === i ? e.target.value : x)) })} placeholder="1 ≤ n ≤ 10^5" className="flex-1" />
                    <Button size="icon" variant="ghost" aria-label={`Remove constraint ${i + 1}`} onClick={() => setCode({ ...code, constraints: (code.constraints ?? []).filter((_, j) => j !== i) })}>
                      <Icon name="x" size={13} />
                    </Button>
                  </div>
                ))}
                <Button size="sm" variant="ghost" icon="plus" className="self-start" onClick={() => setCode({ ...code, constraints: [...(code.constraints ?? []), ''] })}>
                  Add constraint
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">
                  Hints<span className="font-normal text-ink-3"> · optional</span>
                </span>
                {(code.hints ?? []).map((h, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input value={h.text} onChange={(e) => setCode({ ...code, hints: (code.hints ?? []).map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} placeholder="Think about a hash map" className="flex-1" />
                    <label className="flex shrink-0 items-center gap-1.5 text-12 text-ink-3">
                      <input type="checkbox" className="h-4 w-4 accent-[#17181B]" checked={h.show} onChange={(e) => setCode({ ...code, hints: (code.hints ?? []).map((x, j) => (j === i ? { ...x, show: e.target.checked } : x)) })} />
                      Students see it
                    </label>
                    <Button size="icon" variant="ghost" aria-label={`Remove hint ${i + 1}`} onClick={() => setCode({ ...code, hints: (code.hints ?? []).filter((_, j) => j !== i) })}>
                      <Icon name="x" size={13} />
                    </Button>
                  </div>
                ))}
                <Button size="sm" variant="ghost" icon="plus" className="self-start" onClick={() => setCode({ ...code, hints: [...(code.hints ?? []), { text: '', show: true }] })}>
                  Add hint
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
                <Field label="Sample input" optional help="An example students read — never run or marked.">
                  {(id) => <Textarea id={id} rows={3} value={code.sampleInput ?? ''} onChange={(e) => setCode({ ...code, sampleInput: e.target.value })} />}
                </Field>
                <Field label="Sample output" optional>
                  {(id) => <Textarea id={id} rows={3} value={code.sampleOutput ?? ''} onChange={(e) => setCode({ ...code, sampleOutput: e.target.value })} />}
                </Field>
              </div>
              <Field label="Link to the problem" optional help="Opened from the question — the problem on another site.">
                {(id) => <Input id={id} value={code.link ?? ''} onChange={(e) => setCode({ ...code, link: e.target.value })} placeholder="https://…" />}
              </Field>
            </Panel>
            <Panel title="Execution setup" hint="Its language, the starter students open, and your own solution (never shown to them).">
              {/* No activity behind a bank question — Run goes to the bank's own runner route (lib/coderun.ts). */}
              <CodeSetup show="setup" activityId={null} value={code} onChange={setCode} error={err.code} />
            </Panel>
            <Panel title="Test cases" hint="Sample cases are shown as examples; hidden ones run but aren't shown.">
              <CodeSetup show="tests" activityId={null} value={code} onChange={setCode} error={err.code} />
            </Panel>
          </>
        )}

        {/* ── How it's found again ── */}
        <Panel title="Classification" hint="How the question is found again when an exercise looks for one.">
          <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
            <Field label="Problem type" optional>
              {(id) => (
                <Select id={id} value={problemType} onChange={(e) => setProblemType(e.target.value)}>
                  <option value="">Not set</option>
                  {(opts?.problemTypes ?? []).map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Tags" optional help="Up to 12.">
              {(id) => <ComboSelect id={id} multiple options={opts?.tags ?? []} value={tags} onChange={setTags} placeholder="Pick or type tags" noun="tag" />}
            </Field>
            {type === 'CODE' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Time complexity" optional>
                  {(id) => <Input id={id} value={timeComplexity} onChange={(e) => setTimeComplexity(e.target.value)} placeholder="O(n log n)" />}
                </Field>
                <Field label="Space complexity" optional>
                  {(id) => <Input id={id} value={spaceComplexity} onChange={(e) => setSpaceComplexity(e.target.value)} placeholder="O(n)" />}
                </Field>
              </div>
            )}
          </div>
        </Panel>

        {/* ── Explanation and whether it's offered ── */}
        <Panel title="Explanation & status">
          <TickRow checked={explaining} onChange={setExplaining} label="Add an explanation" hint="Shown with the right answer once results are open." />
          {explaining && (
            <Field label="Explanation" required error={err.explanation}>
              {(id, _m, invalid) => <Textarea id={id} invalid={invalid} rows={4} value={explanation} onChange={(e) => setExplanation(e.target.value)} />}
            </Field>
          )}
          <Toggle checked={isActive} onChange={setIsActive} label={isActive ? 'Active' : 'Deactive'} />
          {!isActive && <Notice tone="info">Deactive: it stays in the bank, but no exercise is offered it — Add Questions won’t list it. Activate it to put it back.</Notice>}
        </Panel>
      </div>
    </Dialog>
  );
}
