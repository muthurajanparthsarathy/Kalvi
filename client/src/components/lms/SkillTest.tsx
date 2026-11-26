'use client';

/**
 * Test your skill — LMS 10-5-2026's "Test Your Skills", on an outline item's Test your skill tab (server: skills.ts).
 *   Staff: the item's own questions, straight on the tab — no exercise around them, no settings — as LMS lists them:
 *     search, Delete (n), Preview (N) and Add question (write one, or choose from the course's question bank); a table of
 *     Question · Type · Difficulty · Created, each with Edit and Delete. Adding and changing them takes Edit mode.
 *   Students: a card — its questions and Start test, which opens the whole test over the page (SkillPlayer), marked by
 *     the server, with their score and every answer explained; after that their result there, and Try again any time.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { Button, Checkbox, Dialog, EmptyState, Input, MenuItem, Popover, SearchInput, Select, Textarea, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DIFFICULTY, type Difficulty, type Option, type Question, type QuestionType } from '@/lib/lms';
import { RowsSkeleton } from './Bits';
import { RichTextEditor } from './RichText';

// The player is loaded when a test starts: it brings the answering widgets (and what they need) with it.
const SkillPlayer = dynamic(() => import('./SkillPlayer').then((m) => m.SkillPlayer), { ssr: false });

/** The tab Test your skill is on (a course's own tab of that name). */
export const isSkillTab = (tab: string) => /^test your skills?$/i.test(tab.trim());

export type SkillQuestion = Question & { createdAt?: string; updatedAt?: string };
export type SkillTry = { score: number; total: number; correct: number; questions: number; pct: number; passed: boolean; at: string };
export type SkillData = { staff: boolean; pass: number; questions: SkillQuestion[]; tried: number | null; mine: { tries: number; best: SkillTry | null; last: SkillTry | null } | null };

export const skillKey = (courseId: string, nodeId: string) => ['lms', 'skills', courseId, nodeId] as const;
export const useSkillTest = (courseId: string, nodeId: string) => useQuery({ queryKey: skillKey(courseId, nodeId), queryFn: () => api.get<SkillData>(`/lms/courses/${courseId}/skills/${nodeId}`) });

/** The kinds a skill test takes, grouped as LMS's editor groups them. */
const KINDS: Array<{ group: string; items: Array<{ type: QuestionType; label: string }> }> = [
  {
    group: 'Choice',
    items: [
      { type: 'SINGLE', label: 'Multiple choice' },
      { type: 'MULTIPLE', label: 'Multiple select' },
      { type: 'TRUE_FALSE', label: 'True / false' },
      { type: 'DROPDOWN', label: 'Dropdown' },
    ],
  },
  { group: 'Text', items: [{ type: 'SHORT', label: 'Short answer' }] },
  {
    group: 'Complex',
    items: [
      { type: 'MATCHING', label: 'Matching' },
      { type: 'ORDERING', label: 'Ordering' },
      { type: 'NUMERIC', label: 'Number' },
    ],
  },
];
export const SKILL_WORD: Partial<Record<QuestionType, string>> = Object.fromEntries(KINDS.flatMap((g) => g.items.map((i) => [i.type, i.label])));
export const LEVEL_TONE: Record<Difficulty, string> = { EASY: 'bg-[#E7F6EE] text-[#047857]', MEDIUM: 'bg-[#FFF4E0] text-[#B45309]', HARD: 'bg-danger-wash text-danger' };

/** A question's words without its markup — the table and the review list show them. */
export const plainText = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** An outline item's Test your skill tab: staff its questions; a student the test. */
export function SkillTab({ courseId, nodeId, title, staff, editing, can }: { courseId: string; nodeId: string; title: string; staff: boolean; editing: boolean; can: { add: boolean; edit: boolean; remove: boolean } }) {
  const q = useSkillTest(courseId, nodeId);
  const qc = useQueryClient();
  const [playing, setPlaying] = useState(false);
  if (q.isLoading) return <RowsSkeleton rows={2} />;
  if (q.isError || !q.data) return <p className="text-13 text-danger">{(q.error as Error | null)?.message ?? 'Couldn’t load Test your skill'}</p>;
  const d = q.data;
  return (
    <>
      {staff ? <Questions d={d} courseId={courseId} nodeId={nodeId} editing={editing} can={can} onPreview={() => setPlaying(true)} /> : <StudentCard d={d} onStart={() => setPlaying(true)} />}
      {playing && d.questions.length > 0 && (
        <SkillPlayer
          courseId={courseId}
          nodeId={nodeId}
          title={title}
          questions={d.questions}
          preview={staff}
          onClose={() => {
            setPlaying(false);
            void qc.invalidateQueries({ queryKey: skillKey(courseId, nodeId) });
          }}
        />
      )}
    </>
  );
}

/** "3 questions", "1 attempt". */
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The card under the tabs: full width, edge to edge with them. */
const CARD = 'rounded-12 border border-card bg-white p-5';
/** Its one action — Start test, Try again — in the course player's deep green (the picked tab's); full width on a phone. */
const GO =
  'inline-flex h-10 min-w-[160px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-8 bg-[#063314] px-5 text-14 font-semibold text-white transition-colors hover:bg-[#0B4A21] focus-visible:shadow-focus max-[640px]:w-full';

/**
 * A student's Test your skill. Until they've tried it: its questions and Start test. After: their result — the questions
 * and their attempts, their best score with a bar for it, passed or not yet — and Try again.
 */
function StudentCard({ d, onStart }: { d: SkillData; onStart: () => void }) {
  const n = d.questions.length;
  if (!n)
    return (
      <EmptyState compact title="No questions here yet">
        The teacher hasn’t added questions to Test your skill yet.
      </EmptyState>
    );
  const best = d.mine?.best ?? null;
  if (!best)
    return (
      // Start test right beside its name, not off at the far end (under it, full width, on a phone).
      <section aria-label="Test your skill" className={cx(CARD, 'flex items-center gap-24 max-[640px]:flex-col max-[640px]:items-stretch max-[640px]:gap-4')}>
        <div className="flex min-w-0 items-center gap-3.5">
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-10 bg-accent-row text-accent">
            <Icon name="trophy" size={20} />
          </span>
          <div className="min-w-0">
            <h3 className="text-18 font-semibold leading-tight text-ink">Test your skill</h3>
            <p className="num pt-1 text-14 text-ink-3">{count(n, 'question')}</p>
          </div>
        </div>
        <button type="button" onClick={onStart} className={GO}>
          <Icon name="play" size={16} />
          Start test
        </button>
      </section>
    );
  const tries = d.mine?.tries ?? 1;
  // The bar shows the score itself (not the rounded percentage).
  const filled = best.total > 0 ? Math.min(100, Math.max(0, (best.score / best.total) * 100)) : 0;
  return (
    <section aria-labelledby="skill-result" className={cx(CARD, 'flex flex-col gap-5')}>
      <div>
        <h3 id="skill-result" className="text-20 font-semibold leading-tight text-ink">
          Test your skill result
        </h3>
        <p className="num pt-1 text-14 text-ink-3">
          {count(n, 'question')} · {count(tries, 'attempt')}
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(max-content,1fr)] items-end gap-6 max-[640px]:grid-cols-1 max-[640px]:gap-4">
        <div className="min-w-0">
          <p className="text-14 text-ink-3">Your best score</p>
          <p className="num flex flex-wrap items-baseline gap-x-3 pt-1.5">
            <span className="text-28 font-bold leading-none text-ink">
              {best.score} / {best.total}
            </span>
            <span className="text-16 font-medium text-ink-3">{best.pct}%</span>
          </p>
          <div role="progressbar" aria-label="Your best score" aria-valuemin={0} aria-valuemax={best.total} aria-valuenow={best.score} aria-valuetext={`${best.score} of ${best.total}, ${best.pct}%`} className="mt-3.5 h-2 overflow-hidden rounded-full bg-[#E6E8EB]">
            <div className="h-full rounded-full bg-[#063314]" style={{ width: `${filled}%` }} />
          </div>
        </div>
        <div className="flex flex-col items-end gap-3 max-[640px]:items-stretch">
          <span className={cx('rounded-full px-3 py-1 text-13 font-semibold max-[640px]:self-start', best.passed ? 'bg-[#E7F6EE] text-[#047857]' : 'bg-warn-wash text-warn-text')}>{best.passed ? 'Passed' : 'Not passed yet'}</span>
          <button type="button" onClick={onStart} className={GO}>
            <Icon name="rotate" size={16} />
            Try again
          </button>
        </div>
      </div>
    </section>
  );
}

/** Staff: the item's questions — search, Delete (n), Preview (N), Add question; the table, Edit and Delete each. */
function Questions({ d, courseId, nodeId, editing, can, onPreview }: { d: SkillData; courseId: string; nodeId: string; editing: boolean; can: { add: boolean; edit: boolean; remove: boolean }; onPreview: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<{ q: SkillQuestion | null } | null>(null);
  const [bank, setBank] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: skillKey(courseId, nodeId) });
  const del = useMutation({
    mutationFn: (ids: string[]) => api.post<{ removed: number }>(`/lms/courses/${courseId}/skills/${nodeId}/questions/delete`, { ids }),
    onSuccess: (r) => {
      toast({ message: `${r.removed} question${r.removed === 1 ? '' : 's'} removed` });
      setPicked(new Set());
      refresh();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const remove = async (ids: string[]) => {
    if (await confirm({ title: ids.length === 1 ? 'Remove this question?' : `Remove ${ids.length} questions?`, body: 'Students won’t see them in Test your skill any more.', action: 'Remove' })) del.mutate(ids);
  };
  const t = search.trim().toLowerCase();
  const rows = useMemo(() => d.questions.map((x, i) => ({ x, n: i + 1, words: plainText(x.prompt) })).filter((r) => !t || r.words.toLowerCase().includes(t)), [d.questions, t]);
  const tick = editing && can.remove;
  const allOn = rows.length > 0 && rows.every((r) => picked.has(r.x.id));
  const th = 'h-9 px-3 text-left text-11 font-semibold uppercase tracking-[.05em] text-ink-4 whitespace-nowrap';
  const td = 'h-12 px-3 align-middle text-13 text-ink-2';
  const adding = editing && can.add;

  // Add question: write one, or choose from the course's question bank.
  const addMenu = adding && (
    <Popover
      role="menu"
      label="Add question"
      align="right"
      width={240}
      trigger={({ open, toggle, ref }) => (
        <Button ref={ref} variant="primary" icon="plus" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
          Add question
        </Button>
      )}
    >
      {(close) => (
        <div className="flex flex-col p-1">
          <MenuItem icon="edit" onClick={() => (close(), setEditor({ q: null }))}>
            Write a question
          </MenuItem>
          <MenuItem icon="book" onClick={() => (close(), setBank(true))}>
            Choose from question bank
          </MenuItem>
        </div>
      )}
    </Popover>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Search, Delete, Preview, Add question — once there are questions (none: nothing to search). */}
      {d.questions.length > 0 && (
      <div className="flex items-center gap-2 max-[640px]:flex-wrap">
        <SearchInput label="Search questions" placeholder="Search questions…" value={search} onChange={setSearch} className="h-9 min-w-0 flex-1 max-[640px]:basis-full" />
        {tick && picked.size > 0 && (
          <Button variant="danger" icon="trash" loading={del.isPending} onClick={() => void remove([...picked])}>
            Delete ({picked.size})
          </Button>
        )}
        <Button icon="eye" title="Take it as a student would — nothing is saved" onClick={onPreview}>
          Preview ({d.questions.length})
        </Button>
        {addMenu}
      </div>
      )}

      {d.questions.length === 0 ? (
        <EmptyState compact title="No questions yet" actions={addMenu || undefined}>
          {adding ? 'Add your first question to start evaluating students’ skills.' : can.add ? 'Turn on Edit mode to add questions.' : 'No questions have been added here yet.'}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-10 border border-card bg-white">
          <table className="w-full min-w-[720px] border-collapse">
            <thead className="border-b border-card bg-shell">
              <tr>
                {tick && (
                  <th className={cx(th, 'w-11 pl-4')}>
                    <Checkbox label="Select all" checked={allOn} indeterminate={!allOn && rows.some((r) => picked.has(r.x.id))} onChange={(v) => setPicked(v ? new Set(rows.map((r) => r.x.id)) : new Set())} />
                  </th>
                )}
                <th className={cx(th, 'w-12', !tick && 'pl-4')}>#</th>
                <th className={th}>Question</th>
                <th className={cx(th, 'w-[14%]')}>Type</th>
                <th className={cx(th, 'w-[12%]')}>Difficulty</th>
                <th className={cx(th, 'w-[12%]')}>Created</th>
                {editing && (can.edit || can.remove) && <th className={cx(th, 'w-14 pr-4 text-right')}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ x, n, words }) => (
                <tr key={x.id} className={cx('border-t border-line-soft first:border-t-0', picked.has(x.id) && 'bg-accent-sel')}>
                  {tick && (
                    <td className={cx(td, 'pl-4')}>
                      <Checkbox
                        label={`Select question ${n}`}
                        checked={picked.has(x.id)}
                        onChange={(v) =>
                          setPicked((s) => {
                            const next = new Set(s);
                            if (v) next.add(x.id);
                            else next.delete(x.id);
                            return next;
                          })
                        }
                      />
                    </td>
                  )}
                  <td className={cx(td, 'num text-ink-4', !tick && 'pl-4')}>{n}</td>
                  <td className={cx(td, 'max-w-0')}>
                    <button type="button" disabled={!(editing && can.edit)} onClick={() => setEditor({ q: x })} title={words} className="block w-full truncate text-left font-medium text-ink enabled:hover:underline disabled:cursor-default">
                      {words || '—'}
                    </button>
                  </td>
                  <td className={td}>
                    <span className="rounded-full bg-[#F2F3F5] px-2 py-0.5 text-11 font-medium text-ink-2">{SKILL_WORD[x.type] ?? x.type}</span>
                  </td>
                  <td className={td}>{x.difficulty ? <span className={cx('rounded-full px-2 py-0.5 text-11 font-medium', LEVEL_TONE[x.difficulty])}>{DIFFICULTY[x.difficulty]}</span> : <span className="text-ink-4">—</span>}</td>
                  <td className={cx(td, 'num whitespace-nowrap')}>{x.createdAt ? fmt.date(x.createdAt) : '—'}</td>
                  {editing && (can.edit || can.remove) && (
                    <td className={cx(td, 'pr-4 text-right')}>
                      <Popover
                        role="menu"
                        label={`Question ${n}`}
                        align="right"
                        width={180}
                        trigger={({ open, toggle, ref }) => <Button ref={ref} size="icon" variant="ghost" icon="dots" aria-label={`Actions for question ${n}`} aria-haspopup="menu" aria-expanded={open} onClick={toggle} />}
                      >
                        {(close) => (
                          <div className="flex flex-col p-1">
                            {can.edit && (
                              <MenuItem icon="edit" onClick={() => (close(), setEditor({ q: x }))}>
                                Edit
                              </MenuItem>
                            )}
                            {can.remove && (
                              <MenuItem icon="trash" danger onClick={() => (close(), void remove([x.id]))}>
                                Delete
                              </MenuItem>
                            )}
                          </div>
                        )}
                      </Popover>
                    </td>
                  )}
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="h-24 text-center text-13 text-ink-3">
                    No matching questions
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {editor && <SkillEditor courseId={courseId} nodeId={nodeId} question={editor.q} onSaved={refresh} onClose={() => setEditor(null)} />}
      {bank && <SkillBank courseId={courseId} nodeId={nodeId} onAdded={refresh} onClose={() => setBank(false)} />}
    </div>
  );
}

// ───────────── Write a question ─────────────

const rid = () => Math.random().toString(36).slice(2, 10);
const blank = (n: number): Option[] => Array.from({ length: n }, () => ({ id: rid(), text: '' }));
type Pair = { id: string; left: string; right: string };

/**
 * A question for Test your skill — LMS's editor, the fields its kinds need: the type, the difficulty, the question, the
 * answer (choices with the right one(s) marked; True or False; the expected answer; the number and how far off it may
 * be; the pairs; the items in their right order) and an explanation, shown after the test.
 */
function SkillEditor({ courseId, nodeId, question: q, onSaved, onClose }: { courseId: string; nodeId: string; question: SkillQuestion | null; onSaved: () => void; onClose: () => void }) {
  const toast = useToast();
  const [type, setType] = useState<QuestionType>(q?.type ?? 'SINGLE');
  const [difficulty, setDifficulty] = useState<Difficulty | ''>(q?.difficulty ?? '');
  const [prompt, setPrompt] = useState(q?.prompt ?? '');
  const [explanation, setExplanation] = useState(q?.explanation ?? '');
  // Choices / ordering items: their own; True / False: its two.
  const [options, setOptions] = useState<Option[]>(() => (q && q.type !== 'TRUE_FALSE' && q.options.length ? q.options : blank(4)));
  const [one, setOne] = useState<string>(() => (q && typeof q.answer === 'string' && q.type !== 'NUMERIC' ? q.answer : ''));
  const [many, setMany] = useState<string[]>(() => (q && Array.isArray(q.answer) && q.type === 'MULTIPLE' ? q.answer : []));
  const [accepted, setAccepted] = useState<string[]>(() => (q?.type === 'SHORT' && Array.isArray(q.answer) && q.answer.length ? q.answer : ['']));
  const [num, setNum] = useState(q?.type === 'NUMERIC' && typeof q.answer === 'string' ? q.answer : '');
  const [tolerance, setTolerance] = useState(q?.type === 'NUMERIC' && q.tolerance ? String(q.tolerance) : '');
  const [pairs, setPairs] = useState<Pair[]>(() => (q?.type === 'MATCHING' && q.pairs?.length ? q.pairs.map((p) => ({ ...p })) : [0, 1, 2].map(() => ({ id: rid(), left: '', right: '' }))));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const choice = type === 'SINGLE' || type === 'MULTIPLE' || type === 'DROPDOWN';
  const ordering = type === 'ORDERING';
  const setOption = (i: number, text: string) => setOptions((o) => o.map((x, k) => (k === i ? { ...x, text } : x)));
  const removeOption = (i: number) => {
    const gone = options[i]!.id;
    setOptions((o) => o.filter((_, k) => k !== i));
    if (one === gone) setOne('');
    setMany((m) => m.filter((x) => x !== gone));
  };
  const moveOption = (i: number, j: number) =>
    setOptions((o) => {
      const next = [...o];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  /** What the server is sent — the same shape an exercise's question has (questions.ts). */
  const body = () => {
    const opts = options.map((o) => ({ ...o, text: o.text.trim() })).filter((o) => o.text);
    return {
      type,
      prompt,
      difficulty: difficulty || null,
      explanation: explanation.trim() || null,
      options: choice || ordering ? opts : [],
      answer: type === 'MULTIPLE' ? many.filter((id) => opts.some((o) => o.id === id)) : type === 'SHORT' ? accepted.map((x) => x.trim()).filter(Boolean) : type === 'NUMERIC' ? num.trim() : choice || type === 'TRUE_FALSE' ? one : null,
      config: type === 'NUMERIC' ? { tolerance: Number(tolerance) || 0 } : type === 'MATCHING' ? { pairs: pairs.map((p) => ({ id: p.id, left: p.left.trim(), right: p.right.trim() })).filter((p) => p.left || p.right) } : null,
      marks: 1,
    };
  };
  /** What's missing, said plainly — the server checks the same. */
  const missing = (): string | null => {
    if (!difficulty) return 'Pick the difficulty';
    if (!plainText(prompt)) return 'Write the question';
    const b = body();
    if ((choice || ordering) && b.options.length < 2) return ordering ? 'Give at least two items' : 'Give at least two choices';
    if ((type === 'SINGLE' || type === 'DROPDOWN') && !b.options.some((o) => o.id === one)) return 'Mark the right answer';
    if (type === 'MULTIPLE' && !(b.answer as string[]).length) return 'Mark the right answers';
    if (type === 'TRUE_FALSE' && one !== 'T' && one !== 'F') return 'Pick True or False';
    if (type === 'SHORT' && !(b.answer as string[]).length) return 'Give the expected answer';
    if (type === 'NUMERIC' && !(num.trim() !== '' && Number.isFinite(Number(num)))) return 'Give the right number';
    if (type === 'MATCHING') {
      const ps = (b.config as { pairs: Pair[] }).pairs;
      if (ps.length < 2) return 'Give at least two pairs';
      if (ps.some((p) => !p.left || !p.right)) return 'Fill in both sides of every pair';
    }
    return null;
  };
  const save = async (again: boolean) => {
    const why = missing();
    if (why) return setProblem(why);
    setProblem(null);
    setBusy(true);
    try {
      const b = body();
      if (q) await api.put(`/lms/courses/${courseId}/skills/${nodeId}/questions/${q.id}`, b);
      else await api.post(`/lms/courses/${courseId}/skills/${nodeId}/questions`, b);
      onSaved();
      toast({ message: q ? 'Question saved' : 'Question added' });
      if (!again) return onClose();
      // Save and add another: a fresh question of the same type and difficulty.
      setPrompt('');
      setExplanation('');
      setOptions(blank(4));
      setOne('');
      setMany([]);
      setAccepted(['']);
      setNum('');
      setTolerance('');
      setPairs([0, 1, 2].map(() => ({ id: rid(), left: '', right: '' })));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const small = 'text-12 font-medium text-ink-2';
  return (
    <Dialog
      open
      onClose={onClose}
      width={760}
      title={q ? 'Edit question' : 'New question'}
      description="Test your skill — one mark each; students see the answer and its explanation after the test."
      footer={
        <>
          {problem && <span className="mr-auto text-12 text-danger">{problem}</span>}
          <Button onClick={onClose}>Cancel</Button>
          {!q && (
            <Button loading={busy} onClick={() => void save(true)}>
              Save and add another
            </Button>
          )}
          <Button variant="primary" loading={busy} onClick={() => void save(false)}>
            {q ? 'Save' : 'Add question'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 max-[560px]:grid-cols-1">
          <label className="flex flex-col gap-1.5">
            <span className={small}>Question type</span>
            <Select value={type} onChange={(e) => setType(e.target.value as QuestionType)}>
              {KINDS.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map((i) => (
                    <option key={i.type} value={i.type}>
                      {i.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={small}>
              Difficulty <span className="text-danger">*</span>
            </span>
            <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty | '')}>
              <option value="">Pick one</option>
              {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((lv) => (
                <option key={lv} value={lv}>
                  {DIFFICULTY[lv]}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className={small}>Question</span>
          <RichTextEditor value={prompt} onChange={setPrompt} aria-label="Question" placeholder="Write the question…" minHeight={110} />
        </div>

        {/* The answer, by its type. */}
        <div className="flex flex-col gap-2">
          {(choice || ordering) && (
            <>
              <span className={small}>{ordering ? 'Correct order (top = first)' : type === 'MULTIPLE' ? 'Choices — tick every right one' : 'Choices — mark the right one'}</span>
              {options.map((o, i) => {
                const right = type === 'MULTIPLE' ? many.includes(o.id) : one === o.id;
                return (
                  <div key={o.id} className="flex items-center gap-2">
                    {ordering ? (
                      <span className="num w-6 shrink-0 text-right text-12 font-semibold text-ink-4">{i + 1}</span>
                    ) : (
                      <button
                        type="button"
                        role={type === 'MULTIPLE' ? 'checkbox' : 'radio'}
                        aria-checked={right}
                        aria-label={`Choice ${i + 1} is ${right ? '' : 'not '}right`}
                        title={right ? 'The right answer' : 'Mark as the right answer'}
                        onClick={() => (type === 'MULTIPLE' ? setMany((m) => (m.includes(o.id) ? m.filter((x) => x !== o.id) : [...m, o.id])) : setOne(o.id))}
                        className={cx('flex h-[22px] w-[22px] shrink-0 items-center justify-center border-2 transition-colors', type === 'MULTIPLE' ? 'rounded-[5px]' : 'rounded-full', right ? 'border-accent bg-accent text-white' : 'border-check bg-white hover:border-accent')}
                      >
                        {right && <Icon name="check" size={12} strokeWidth={3} />}
                      </button>
                    )}
                    <Input value={o.text} onChange={(e) => setOption(i, e.target.value)} placeholder={ordering ? `Item ${i + 1}` : `Choice ${String.fromCharCode(65 + i)}`} aria-label={ordering ? `Item ${i + 1}` : `Choice ${i + 1}`} className="min-w-0 flex-1" />
                    {ordering && (
                      <>
                        <Button size="icon" variant="ghost" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => moveOption(i, i - 1)}>
                          <Icon name="chevUp" size={13} />
                        </Button>
                        <Button size="icon" variant="ghost" aria-label={`Move item ${i + 1} down`} disabled={i === options.length - 1} onClick={() => moveOption(i, i + 1)}>
                          <Icon name="chevDown" size={13} />
                        </Button>
                      </>
                    )}
                    <Button size="icon" variant="ghost" icon="x" aria-label={`Remove ${ordering ? 'item' : 'choice'} ${i + 1}`} disabled={options.length <= 2} onClick={() => removeOption(i)} />
                  </div>
                );
              })}
              {options.length < 8 && (
                <Button size="sm" icon="plus" className="self-start" onClick={() => setOptions((o) => [...o, { id: rid(), text: '' }])}>
                  {ordering ? 'Add item' : 'Add choice'}
                </Button>
              )}
            </>
          )}
          {type === 'TRUE_FALSE' && (
            <>
              <span className={small}>The right answer</span>
              <div role="radiogroup" aria-label="The right answer" className="flex gap-2">
                {(
                  [
                    ['T', 'True'],
                    ['F', 'False'],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={one === id} onClick={() => setOne(id)} className={cx('h-10 min-w-[120px] rounded-8 border px-4 text-13 font-medium transition-colors', one === id ? 'border-accent bg-accent-row text-accent-ink ring-1 ring-accent' : 'border-control bg-white text-ink-2 hover:bg-hover')}>
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
          {type === 'SHORT' && (
            <>
              <span className={small}>Expected answer — any of these counts (capitals and spaces don’t matter)</span>
              {accepted.map((x, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input value={x} onChange={(e) => setAccepted((a) => a.map((y, k) => (k === i ? e.target.value : y)))} placeholder={i ? 'Another accepted answer' : 'The answer'} aria-label={`Accepted answer ${i + 1}`} className="max-w-[420px]" />
                  {accepted.length > 1 && <Button size="icon" variant="ghost" icon="x" aria-label={`Remove accepted answer ${i + 1}`} onClick={() => setAccepted((a) => a.filter((_, k) => k !== i))} />}
                </div>
              ))}
              {accepted.length < 5 && (
                <Button size="sm" icon="plus" className="self-start" onClick={() => setAccepted((a) => [...a, ''])}>
                  Another accepted answer
                </Button>
              )}
            </>
          )}
          {type === 'NUMERIC' && (
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-col gap-1.5">
                <span className={small}>The answer</span>
                <Input type="number" step="any" value={num} onChange={(e) => setNum(e.target.value)} className="w-[200px]" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={small}>Tolerance (±, optional)</span>
                <Input type="number" step="any" min={0} value={tolerance} onChange={(e) => setTolerance(e.target.value)} className="w-[200px]" />
              </label>
            </div>
          )}
          {type === 'MATCHING' && (
            <>
              <span className={small}>Pairs — students match each left side with its right side</span>
              {pairs.map((p, i) => (
                <div key={p.id} className="flex items-center gap-2">
                  <Input value={p.left} onChange={(e) => setPairs((ps) => ps.map((x, k) => (k === i ? { ...x, left: e.target.value } : x)))} placeholder={`Left ${i + 1}`} aria-label={`Left side ${i + 1}`} className="min-w-0 flex-1" />
                  <Icon name="swap" size={13} className="shrink-0 text-ink-4" />
                  <Input value={p.right} onChange={(e) => setPairs((ps) => ps.map((x, k) => (k === i ? { ...x, right: e.target.value } : x)))} placeholder={`Right ${i + 1}`} aria-label={`Right side ${i + 1}`} className="min-w-0 flex-1" />
                  <Button size="icon" variant="ghost" icon="x" aria-label={`Remove pair ${i + 1}`} disabled={pairs.length <= 2} onClick={() => setPairs((ps) => ps.filter((_, k) => k !== i))} />
                </div>
              ))}
              {pairs.length < 12 && (
                <Button size="sm" icon="plus" className="self-start" onClick={() => setPairs((ps) => [...ps, { id: rid(), left: '', right: '' }])}>
                  Add pair
                </Button>
              )}
            </>
          )}
        </div>

        <label className="flex flex-col gap-1.5">
          <span className={small}>
            Explanation <span className="font-normal text-ink-4">· optional</span>
          </span>
          <Textarea value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Why the answer is right — shown after the test" className="min-h-[72px]" />
        </label>
      </div>
    </Dialog>
  );
}

// ───────────── Choose from question bank ─────────────

/** `from`: where it comes from — the bank's category, or the exercise it is a question of. */
type BankItem = { id: string; source: 'bank' | 'course'; type: QuestionType; text: string; difficulty: Difficulty | null; from: string; already: boolean };

/**
 * Questions to copy into this Test your skill: the college's Question bank as far as this course reaches it (General,
 * its degree's and its department's), then the course's own exercises' questions. Those the item has already can't be
 * picked again, and each is copied, so changing it here leaves the original alone.
 */
function SkillBank({ courseId, nodeId, onAdded, onClose }: { courseId: string; nodeId: string; onAdded: () => void; onClose: () => void }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['lms', 'skills', courseId, nodeId, 'bank'], queryFn: () => api.get<{ items: BankItem[] }>(`/lms/courses/${courseId}/skills/${nodeId}/bank`) });
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<QuestionType | ''>('');
  const [where, setWhere] = useState<'' | 'bank' | 'course'>('');
  const [picked, setPicked] = useState<string[]>([]);
  const add = useMutation({
    mutationFn: () => api.post<{ added: number; skipped: number }>(`/lms/courses/${courseId}/skills/${nodeId}/import`, { ids: picked }),
    onSuccess: (r) => {
      toast({ message: `${r.added} question${r.added === 1 ? '' : 's'} added${r.skipped ? ` · ${r.skipped} were here already` : ''}` });
      onAdded();
      onClose();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const items = q.data?.items ?? [];
  const t = search.trim().toLowerCase();
  const shown = items.filter((x) => (!t || `${x.text} ${x.from}`.toLowerCase().includes(t)) && (!kind || x.type === kind) && (!where || x.source === where));
  const counts = { bank: items.filter((x) => x.source === 'bank').length, course: items.filter((x) => x.source === 'course').length };
  const kinds = [...new Set(items.map((x) => x.type))];
  return (
    <Dialog
      open
      onClose={onClose}
      width={760}
      title="Choose from question bank"
      description="From the college’s Question bank and this course’s own exercises — each is copied here, so changing it here leaves the original alone."
      footer={
        <>
          <span className="num mr-auto text-12 text-ink-3">{picked.length ? `${picked.length} selected` : ''}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!picked.length} loading={add.isPending} onClick={() => add.mutate()}>
            Add selected{picked.length ? ` (${picked.length})` : ''}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {items.length > 0 && (
        <div className="flex items-center gap-2">
          <SearchInput label="Search the question bank" placeholder="Search questions…" value={search} onChange={setSearch} className="h-9 min-w-0 flex-1" />
          <Select aria-label="Where from" value={where} onChange={(e) => setWhere(e.target.value as '' | 'bank' | 'course')} className="w-[190px] shrink-0">
            <option value="">Everywhere</option>
            <option value="bank">Question bank ({counts.bank})</option>
            <option value="course">This course ({counts.course})</option>
          </Select>
          <Select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as QuestionType | '')} className="w-[180px] shrink-0">
            <option value="">All types</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {SKILL_WORD[k] ?? k}
              </option>
            ))}
          </Select>
        </div>
        )}
        <div className="max-h-[52vh] overflow-y-auto rounded-10 border border-card">
          {q.isLoading ? (
            <RowsSkeleton rows={4} className="p-3" />
          ) : !shown.length ? (
            <p className="p-6 text-center text-13 text-ink-3">{items.length ? 'No matching questions' : 'Nothing to pick yet — the Question bank has none of these kinds for this course, and nor do its exercises.'}</p>
          ) : (
            <ul className="flex flex-col">
              {shown.map((x) => {
                const on = picked.includes(x.id);
                return (
                  <li key={x.id} className={cx('flex items-start gap-3 border-t border-line-soft px-3.5 py-2.5 first:border-t-0', x.already && 'opacity-55', on && 'bg-accent-sel')}>
                    <Checkbox label={`Pick: ${x.text}`} checked={on || x.already} disabled={x.already} onChange={(v) => setPicked((p) => (v ? [...p, x.id] : p.filter((y) => y !== x.id)))} className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-13 text-ink [overflow-wrap:anywhere]">{x.text}</p>
                      <p className="flex flex-wrap items-center gap-1.5 pt-1 text-11 text-ink-4">
                        <span className="rounded-full bg-[#F2F3F5] px-2 py-0.5 font-medium text-ink-2">{SKILL_WORD[x.type] ?? x.type}</span>
                        {x.difficulty && <span className={cx('rounded-full px-2 py-0.5 font-medium', LEVEL_TONE[x.difficulty])}>{DIFFICULTY[x.difficulty]}</span>}
                        <span className={cx('rounded-full px-2 py-0.5 font-medium', x.source === 'bank' ? 'bg-[#EAF2FF] text-[#1F5FB0]' : 'bg-[#F2F3F5] text-ink-2')}>{x.source === 'bank' ? 'Question bank' : 'This course'}</span>
                        <span className="num">{x.from}</span>
                        {x.already && <span className="font-medium text-ink-3">· Already here</span>}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}
