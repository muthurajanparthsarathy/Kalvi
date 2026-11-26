'use client';

/**
 * Add Questions → Manual, besides writing one from scratch: Question bank and Upload via document. The questions picked
 * (no more than the exercise has room for, and at the difficulty picked when its plan goes by difficulty) then fill the
 * question form one after another, to be looked over and saved as this exercise's own (ManageQuestions keeps them in
 * line).
 *
 * Question bank offers two places, side by side (server content.ts → questionBank):
 *  · College bank — LMS → Question bank: the questions written for this course's degree and department, and the General
 *    ones. They belong to no course, so one question serves every course that wants it.
 *  · This course — its other exercises' own questions.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Dialog, SearchInput, Segmented, Select } from '@/components/ui';
import { api } from '@/lib/api';
import type { Language } from '@/lib/coderun';
import { cx } from '@/lib/format';
import { codeLanguages, DIFFICULTY, QTYPE, typesFor, type Activity, type CodeConfig, type Difficulty, type Question, type QuestionType } from '@/lib/lms';
import type { BankQuestion as CollegeBankQuestion } from '@/lib/lmsBank';
import { readDocument, readQuestions, type DocQuestion } from '@/lib/questionDoc';
import { plainText } from '@/lib/richText';

const TONE: Record<Difficulty, string> = {
  EASY: 'bg-accent-row text-accent-ink',
  MEDIUM: 'bg-warn-wash text-warn-text',
  HARD: 'bg-danger-wash text-danger',
};

/** A question as a line in a list: a program by its title, anything else by its words. */
export const questionLine = (x: Pick<Question, 'type' | 'prompt' | 'config'>) => (x.type === 'CODE' && x.config?.title?.trim() ? x.config.title.trim() : plainText(x.prompt).trim()) || 'Untitled question';

/** One of this course's other exercises' questions. */
export type BankQuestion = Question & { exercise: { id: string; title: string; code: string | null }; already: boolean };
/** One of LMS → Question bank's, offered here — it belongs to no course (lib/lmsBank). */
export type CollegeQuestion = CollegeBankQuestion & { already: boolean };
/** Which of the two places the list is showing — picked on the Question bank dropdown, switchable inside. */
export type Source = 'college' | 'course';

/**
 * A question picked as a new question's draft: no id, no picture (one in the bank stays there — an exercise's question
 * gets its own), and its marks this exercise's rather than the ones it came with. Only the question's own fields are
 * carried over, so a bank question's category, topics and tags stay in the bank.
 */
const asDraft = (x: Question): Question => ({
  id: '',
  type: x.type,
  prompt: x.prompt,
  options: x.options,
  marks: 1,
  difficulty: x.difficulty,
  required: x.required,
  image: null,
  config: x.config,
  pairs: x.pairs,
  choices: x.choices,
  tolerance: x.tolerance,
  fileRule: x.fileRule,
  answer: x.answer ?? null,
  explanation: x.explanation ?? null,
  modelAnswer: x.modelAnswer ?? null,
});

/** Frontend picks in a course's test configuration also let it take `web` programs (as the server's content.ts does). */
const FRONTEND = ['html', 'css', 'bootstrap', 'react', 'nextjs'];
/** The languages this course's programs may be in — empty: it hasn't set any, so any language goes. */
const courseLanguages = (course: Activity['course']) => [...codeLanguages(course.languages), ...(course.languages.some((x) => FRONTEND.includes(x)) ? ['web'] : [])];

/**
 * Question bank: the questions this exercise can take, from either place — LMS → Question bank (its degree's, its
 * department's and the General ones) or this course's other exercises. On a plan by difficulty only the level being
 * filled shows (and ones with no level, which take it). Up to `limit` of them; ones it already has are left out.
 *
 * A program whose language this course doesn't take can't be added — the server refuses it on save — so it's listed
 * with the reason rather than quietly offered.
 */
export function QuestionBankDialog({ a, level, limit, start, onPick, onClose }: { a: Activity; level: Difficulty | null; limit: number; /** The side the Question bank dropdown was opened on. */ start: Source; onPick: (drafts: Question[]) => void; onClose: () => void }) {
  const q = useQuery({ queryKey: ['lms', 'activity', a.id, 'bank'], queryFn: () => api.get<{ items: BankQuestion[]; bank: CollegeQuestion[] }>(`/lms/activities/${a.id}/bank`) });
  const [source, setSource] = useState<Source>(start);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<QuestionType | ''>('');
  const [place, setPlace] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  const atLevel = <T extends { difficulty: Difficulty | null }>(xs: T[]) => xs.filter((x) => !level || !x.difficulty || x.difficulty === level);
  const college = atLevel(q.data?.bank ?? []);
  const course = atLevel(q.data?.items ?? []);
  const rows: Array<BankQuestion | CollegeQuestion> = source === 'college' ? college : course;

  const langs = courseLanguages(a.course);
  /** Why a question can't be added here, if it can't. */
  const why = (x: BankQuestion | CollegeQuestion): string | null => {
    if (x.already) return 'Already in this exercise';
    if (x.type === 'CODE' && langs.length && !langs.includes(x.config?.language ?? '')) return `Not in this course’s languages (${langs.join(', ')})`;
    return null;
  };

  const t = search.trim().toLowerCase();
  const words = (x: BankQuestion | CollegeQuestion) =>
    'exercise' in x ? `${questionLine(x)} ${plainText(x.prompt)} ${x.exercise.code ?? ''} ${x.exercise.title}` : `${questionLine(x)} ${plainText(x.prompt)} ${x.category ?? ''} ${x.topics.join(' ')} ${x.tags.join(' ')} ${x.place}`;
  const shown = rows.filter((x) => (!kind || x.type === kind) && (!place || ('exercise' in x ? true : x.place === place)) && (!t || words(x).toLowerCase().includes(t)));
  const kinds = [...new Set(rows.map((x) => x.type))];
  const places = [...new Set(college.map((x) => x.place))].sort((x, y) => x.localeCompare(y));
  const full = picked.length >= limit;

  const switchSource = (s: Source) => {
    setSource(s);
    setKind('');
    setPlace('');
    setPicked([]);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width={820}
      title="Question bank"
      description={source === 'college' ? 'Written for this course’s degree and department, or for the whole college — they belong to no course.' : 'This course’s other exercises’ own questions.'}
      confirmDiscard={false}
      footer={
        <>
          <span className="num mr-auto text-12 text-ink-3">
            {picked.length} of {limit} selected
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!picked.length}
            onClick={() =>
              onPick(
                picked
                  .map((id) => rows.find((x) => x.id === id))
                  .filter((x): x is BankQuestion | CollegeQuestion => !!x)
                  .map(asDraft),
              )
            }
          >
            Add selected{picked.length ? ` (${picked.length})` : ''}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Segmented
          label="Where the questions come from"
          value={source}
          onChange={switchSource}
          options={[
            { value: 'college', label: `College bank${q.data ? ` (${college.length})` : ''}` },
            { value: 'course', label: `This course${q.data ? ` (${course.length})` : ''}` },
          ]}
        />
        {/* Search, where from and type — once the bank has questions (its level, when one is asked for, stays said). */}
        <div className="flex flex-wrap items-center gap-2">
          {rows.length > 0 && (
            <>
          <SearchInput
            label="Search the question bank"
            placeholder={source === 'college' ? 'Search questions, categories, topics and tags…' : 'Search questions…'}
            value={search}
            onChange={setSearch}
            className="h-9 min-w-[200px] flex-1"
          />
          {source === 'college' && places.length > 1 && (
            <Select aria-label="Applies to" value={place} onChange={(e) => setPlace(e.target.value)} className="h-9 w-[150px] shrink-0">
              <option value="">Anywhere</option>
              {places.map((pl) => (
                <option key={pl} value={pl}>
                  {pl}
                </option>
              ))}
            </Select>
          )}
          <Select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as QuestionType | '')} className="h-9 w-[180px] shrink-0">
            <option value="">All types</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {QTYPE[k].label}
              </option>
            ))}
          </Select>
            </>
          )}
          {level && <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-12 font-medium', TONE[level])}>{DIFFICULTY[level]}</span>}
        </div>
        <div className="max-h-[52vh] overflow-y-auto rounded-10 border border-card">
          {q.isLoading ? (
            <p className="p-4 text-13 text-ink-3">Loading…</p>
          ) : q.isError ? (
            <p className="p-4 text-13 text-danger">{(q.error as Error).message}</p>
          ) : !shown.length ? (
            <p className="p-6 text-center text-13 text-ink-3">
              {rows.length
                ? 'No matching questions'
                : source === 'college'
                  ? 'No question bank questions fit here yet. LMS → Question bank writes them — the ones for this course’s degree and department, and the General ones, show up here.'
                  : 'No questions in this course’s other exercises fit here yet.'}
            </p>
          ) : (
            <ul className="flex flex-col">
              {shown.map((x) => {
                const on = picked.includes(x.id);
                const line = questionLine(x);
                const off = why(x);
                return (
                  <li key={x.id} className={cx('flex items-start gap-3 border-t border-line-soft px-3.5 py-2.5 first:border-t-0', off && 'opacity-55', on && 'bg-accent-sel')}>
                    <Checkbox
                      label={`Pick: ${line}`}
                      checked={on || x.already}
                      disabled={!!off || (!on && full)}
                      onChange={(v) => setPicked((p) => (v ? [...p, x.id] : p.filter((y) => y !== x.id)))}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-13 text-ink [overflow-wrap:anywhere]">{line}</p>
                      <p className="flex flex-wrap items-center gap-1.5 pt-1 text-11 text-ink-4">
                        <span className="rounded-full bg-[#F2F3F5] px-2 py-0.5 font-medium text-ink-2">{QTYPE[x.type].label}</span>
                        {x.difficulty && <span className={cx('rounded-full px-2 py-0.5 font-medium', TONE[x.difficulty])}>{DIFFICULTY[x.difficulty]}</span>}
                        {'exercise' in x ? (
                          <span className="num">
                            {x.exercise.code ? `${x.exercise.code} · ` : ''}
                            {x.exercise.title}
                          </span>
                        ) : (
                          <>
                            <span className="rounded-full bg-[#F2F3F5] px-2 py-0.5 font-medium text-ink-2">{x.place}</span>
                            {x.category && <span>{x.category}</span>}
                            {x.topics.length > 0 && <span className="truncate">{x.topics.join(', ')}</span>}
                          </>
                        )}
                        {off && <span className="font-medium text-warn-text">· {off}</span>}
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

// ───────────── Upload via document ─────────────

const newId = () => Math.random().toString(36).slice(2, 8);
const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Plain text as the editor's paragraphs: a blank line starts a new one, a line break stays. */
const asHtml = (t: string) =>
  t
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
const LANG: Record<string, Language> = { python: 'python', py: 'python', python3: 'python', javascript: 'javascript', js: 'javascript', node: 'javascript', c: 'c', 'c++': 'cpp', cpp: 'cpp', java: 'java', html: 'web', web: 'web' };

/** A question read from the document as a new question's draft — the place it fills: its own level, else the one picked. */
function docDraft(x: DocQuestion, level: Difficulty | null, a: Activity): Question {
  const options = x.type === 'SINGLE' || x.type === 'MULTIPLE' ? x.options.map((text) => ({ id: newId(), text })) : [];
  const right = Array.isArray(x.answer) ? x.answer : [];
  const answer =
    x.type === 'SINGLE'
      ? (options[right[0] as number]?.id ?? null)
      : x.type === 'MULTIPLE'
        ? (right as number[]).map((i) => options[i]?.id).filter((id): id is string => !!id)
        : x.type === 'TRUE_FALSE' || x.type === 'NUMERIC'
          ? (x.answer as string | null)
          : x.type === 'SHORT'
            ? (x.answer as string[])
            : null;
  // A program in the document's language when the course takes it — else the course's first, as a new one starts.
  const course = codeLanguages(a.course.languages) as Language[];
  const named = x.code?.language ? LANG[x.code.language] : undefined;
  const language: Language = named && (!course.length || course.includes(named)) ? named : (course[0] ?? 'python');
  const config: CodeConfig | null = x.code
    ? {
        language,
        starter: x.code.starter,
        title: x.code.title,
        constraints: x.code.constraints,
        hints: [],
        solution: '',
        link: '',
        // The first test is the sample students see; the rest are run and marked.
        tests: x.code.tests.length ? x.code.tests.map((t, i) => ({ input: t.input, output: t.output, sample: i === 0 && !t.hidden, hidden: t.hidden, ...(t.note ? { note: t.note } : {}) })) : [{ input: '', output: '', sample: true }],
      }
    : null;
  return {
    id: '',
    type: x.type,
    prompt: asHtml(x.text),
    options,
    marks: x.marks ?? 1,
    difficulty: x.difficulty ?? level,
    required: false,
    image: null,
    config,
    pairs: null,
    choices: null,
    tolerance: x.type === 'NUMERIC' ? 0 : null,
    fileRule: null,
    answer,
    explanation: x.explanation || null,
    modelAnswer: null,
  };
}

/** What a document needs to look like — shown when nothing in it could be read as a question. */
const SAMPLE = `1. Which keyword defines a function in Python?
A) func
B) def
C) function
D) lambda
Answer: B
Difficulty: Easy
Explanation: def starts a function definition.

2. Reverse a string
Title: Reverse a string
Description: Read a line and print it reversed.
Language: Python
Input: hello
Output: olleh
Input: abc
Output: cba
Difficulty: Medium`;

/**
 * Upload via document: the questions read from it, to pick from — those this exercise takes, as many as it has room for
 * (on a plan by difficulty, at each one's own level; the level picked for those that don't say).
 */
export function DocumentQuestionsDialog({ a, file, level, room, onPick, onClose }: { a: Activity; file: File; level: Difficulty | null; room: (level: Difficulty | null) => number; onPick: (drafts: Question[]) => void; onClose: () => void }) {
  const read = useQuery({
    queryKey: ['lms', 'document-questions', file.name, file.size, file.lastModified],
    queryFn: async () => readQuestions(await readDocument(file)),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const takes = typesFor(a.content);
  const items = (read.data ?? []).map((x, i) => ({ x, i, takes: takes.includes(x.type) }));
  const [picked, setPicked] = useState<number[]>([]);
  // Where each would go: on a plan by difficulty its own level (else the one picked); otherwise they all count together.
  const placeOf = (x: DocQuestion) => (level ? (x.difficulty ?? level) : null);
  const usedAt = (p: Difficulty | null) => picked.filter((i) => placeOf(items[i]!.x) === p).length;
  const why = (it: (typeof items)[number]) =>
    !it.takes ? 'Not for this exercise' : it.x.problem ? it.x.problem : level && room(placeOf(it.x)) === 0 ? `No room at ${DIFFICULTY[placeOf(it.x)!].toLowerCase()}` : null;
  // Once read, the ones that can go in are ticked, in the document's order, as far as there's room.
  const ticked = useRef(false);
  useEffect(() => {
    if (ticked.current || !read.data) return;
    ticked.current = true;
    const take: number[] = [];
    const count = new Map<Difficulty | null, number>();
    for (const it of items) {
      if (why(it)) continue;
      const p = placeOf(it.x);
      if ((count.get(p) ?? 0) >= room(p)) continue;
      count.set(p, (count.get(p) ?? 0) + 1);
      take.push(it.i);
    }
    setPicked(take);
    // Only once the document is read; what's ticked after is the teacher's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read.data]);
  const blocked = items.filter((it) => why(it)).length;
  const allRoom = level ? null : room(null);
  return (
    <Dialog
      open
      onClose={onClose}
      width={780}
      title="Upload via document"
      description={file.name}
      confirmDiscard={false}
      footer={
        <>
          <span className="num mr-auto text-12 text-ink-3">
            {picked.length} selected{allRoom !== null ? ` of ${allRoom}` : ''}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!picked.length} onClick={() => onPick(picked.map((i) => docDraft(items[i]!.x, level, a)))}>
            Add selected{picked.length ? ` (${picked.length})` : ''}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {level && (
          <div className="flex flex-wrap items-center gap-2">
            {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[])
              .filter((d) => room(d) > 0 || usedAt(d) > 0)
              .map((d) => (
                <span key={d} className={cx('num rounded-full px-2.5 py-1 text-12 font-medium', TONE[d])}>
                  {DIFFICULTY[d]} {usedAt(d)} / {room(d)}
                </span>
              ))}
          </div>
        )}
        <div className="max-h-[52vh] overflow-y-auto rounded-10 border border-card">
          {read.isLoading ? (
            <p className="p-4 text-13 text-ink-3">Reading {file.name}…</p>
          ) : read.isError ? (
            <p className="p-4 text-13 text-danger">{(read.error as Error).message}</p>
          ) : !items.length ? (
            <div className="flex flex-col gap-2 p-4">
              <p className="text-13 font-medium text-ink">No questions found in this document.</p>
              <p className="text-12 text-ink-3">Number each question, then its options and answer — for example:</p>
              <pre className="overflow-x-auto rounded-8 bg-subtle p-3 text-12 leading-5 text-ink-2">{SAMPLE}</pre>
            </div>
          ) : (
            <ul className="flex flex-col">
              {items.map((it) => {
                const on = picked.includes(it.i);
                const off = why(it);
                const p = placeOf(it.x);
                const roomLeft = level ? usedAt(p) < room(p) : picked.length < room(null);
                const line = (it.x.type === 'CODE' ? it.x.code?.title || it.x.text : it.x.text).split('\n')[0];
                return (
                  <li key={it.i} className={cx('flex items-start gap-3 border-t border-line-soft px-3.5 py-2.5 first:border-t-0', off && 'opacity-55', on && 'bg-accent-sel')}>
                    <Checkbox
                      label={`Pick: ${line}`}
                      checked={on}
                      disabled={!!off || (!on && !roomLeft)}
                      onChange={(v) => setPicked((x) => (v ? [...x, it.i] : x.filter((y) => y !== it.i)))}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-13 text-ink [overflow-wrap:anywhere]">
                        <span className="num pr-1.5 text-ink-4">{it.i + 1}.</span>
                        {line || 'Untitled question'}
                      </p>
                      <p className="flex flex-wrap items-center gap-1.5 pt-1 text-11 text-ink-4">
                        <span className="rounded-full bg-[#F2F3F5] px-2 py-0.5 font-medium text-ink-2">{QTYPE[it.x.type].label}</span>
                        {it.x.difficulty && <span className={cx('rounded-full px-2 py-0.5 font-medium', TONE[it.x.difficulty])}>{DIFFICULTY[it.x.difficulty]}</span>}
                        {it.x.type === 'CODE' ? (
                          <span className="num">
                            {it.x.code?.tests.length ?? 0} test case{it.x.code?.tests.length === 1 ? '' : 's'}
                          </span>
                        ) : it.x.options.length ? (
                          <span className="num">{it.x.options.length} options</span>
                        ) : null}
                        {off && <span className="font-medium text-warn-text">· {off}</span>}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {blocked > 0 && <p className="num text-12 text-ink-3">{blocked} can’t be added here.</p>}
      </div>
    </Dialog>
  );
}
