'use client';

/**
 * The question form — a new question or one being changed — as a full-page screen, with a live sidebar on the right and
 * Back · Next · Save · Save & Continue along the bottom.
 *
 * A quiz question is ONE page, no tabs: Question details (type, difficulty, marks and the question itself, written with
 * a toolbar), then its Answer — choices with the right ones ticked, dropdown, true / false, accepted short answers, an
 * essay's model answer, a number ± tolerance, pairs to match, items in order, the files it takes — then the
 * explanation. A program has far more to it, so it keeps its tabs: Question details (the problem, its constraints,
 * hints and link), Execution setup (language, starter code, the teacher's solution) and Test cases (marked sample /
 * hidden, run against the solution). The marks come from the exercise's plan when it sets them; the rules are the
 * server's (lms/questions.ts).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Field, FormStamp, Input, Menu, MenuItem, Notice, Segmented, Select, Textarea, useConfirm, useToast } from '@/components/ui';
import { useDiscardGuard } from '@/components/ui/discard';
import { useOverlay } from '@/components/ui/overlay';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { fnNameError, starterFor } from '@/lib/codefn';
import { codeLanguages, CONTENT, LEVEL, techLabel, DIFFICULTY, FILE_KIND, KIND, partOf, partsOf, plannedMarks, QTYPE, typesFor, type Activity, type CodeConfig, type Difficulty, type FileKind, type FileRule, type Option, type Question, type QuestionType } from '@/lib/lms';
import { TickRow } from './Bits';
import { CodeSetup } from './Code';
import { LabelBox } from './FormBits';
import { RichTextEditor } from './RichText';
import { isBlankHtml, plainText } from '@/lib/richText';
import { DOC_ACCEPT } from '@/lib/questionDoc';

/** The tabs across the middle. A program has three of its own in place of Answer. */
type Tab = 'details' | 'answer' | 'problem' | 'setup' | 'tests';
const TAB_LABEL: Record<Tab, { label: string; icon: IconName }> = {
  details: { label: 'Question details', icon: 'file' },
  answer: { label: 'Answer', icon: 'circleCheck' },
  problem: { label: 'Problem details', icon: 'clipboard' },
  setup: { label: 'Execution setup', icon: 'squareCode' },
  tests: { label: 'Test cases', icon: 'circleCheck' },
};
const newId = () => Math.random().toString(36).slice(2, 8);
const blankOptions = (n: number): Option[] => Array.from({ length: n }, () => ({ id: newId(), text: '' }));
const NEW_CODE: CodeConfig = { language: 'python', starter: '', tests: [{ input: '', output: '', sample: true }], title: '', constraints: [], hints: [], solution: '', link: '' };
const NEW_RULE: FileRule = { multiple: false, maxFiles: 1, maxMB: 10, types: ['pdf', 'docx'] };
const CHOICE: QuestionType[] = ['SINGLE', 'MULTIPLE', 'DROPDOWN'];
const SIZES = [25, 40, 60, 80, 100];

/**
 * A question as the server takes it (lms/questions.ts) — built from one draft, whether that is what the form holds
 * right now or one of a batch waiting to be written. Blank choices and answers pointing at them are dropped here, so
 * what goes up is what the question really is.
 */
export function questionBody(x: Question) {
  const opts = CHOICE.includes(x.type) || x.type === 'ORDERING' ? x.options.filter((o) => o.text.trim()) : [];
  const code = (x.config ?? null) as CodeConfig | null;
  const config =
    x.type === 'CODE' && code
      ? {
          ...code,
          // Function based: the starter is the contract's, written down here so the exam and the runner get it like any
          // other starter. The editor only ever showed it.
          starter: code.mode === 'function' ? starterFor(code.language, code.fn) : code.starter,
          tests: (code.tests ?? []).filter((t) => t.input.trim() || t.output.trim()),
          constraints: (code.constraints ?? []).map((c) => c.trim()).filter(Boolean),
          hints: (code.hints ?? []).filter((h) => h.text.trim()),
        }
      : x.type === 'MATCHING'
        ? { pairs: (x.pairs ?? []).filter((p) => p.left.trim() || p.right.trim()) }
        : x.type === 'NUMERIC'
          ? { tolerance: x.tolerance ?? 0 }
          : x.type === 'LONG'
            ? { modelAnswer: x.modelAnswer ?? '' }
            : x.type === 'FILE'
              ? { file: x.fileRule }
              : null;
  const answer = Array.isArray(x.answer) ? x.answer : x.answer;
  return {
    type: x.type,
    prompt: x.prompt,
    options: opts,
    answer: x.type === 'MULTIPLE' && Array.isArray(answer) ? answer.filter((id) => opts.some((o) => o.id === id)) : answer,
    // The exercise's plan overrides this on the server when it sets the marks (content.ts addQuestion).
    marks: x.marks,
    difficulty: x.difficulty,
    required: x.required,
    explanation: x.explanation ?? null,
    config,
    image: null as { align: string; size: number } | null,
  };
}

export function QuestionDialog({
  a,
  questions = [],
  question,
  draft,
  difficulty: preset,
  onContinue,
  onNext,
  onMock,
  onPrevQuestion,
  onNextQuestion,
  onPreview,
  onEditExercise,
  onSavedLast,
  onBringIn,
  batchWaiting,
  batch,
  onClose,
}: {
  a: Activity;
  /** Every question the exercise already has — the sidebar counts them against its plan. */
  questions?: Question[];
  question: Question | null;
  /** A new question filled in from somewhere — the question bank, a document — to look over and save as this exercise's own. */
  draft?: Question | null;
  /** Picked in Add Questions — a new question starts at that difficulty. */
  difficulty?: Difficulty;
  /** Save & Continue: written, and the form opens blank for the next one. */
  onContinue?: () => void;
  /** Update & Continue: this one is written, and the question after it opens to be edited. */
  onNext?: (fromId: string) => void;
  /** Mock: read every question back — offered once they are all written. */
  onMock?: () => void;
  /** Back / Next along the bottom: the question before and after this one (the tabs above change tabs). */
  onPrevQuestion?: () => void;
  onNextQuestion?: () => void;
  /** Preview: the whole set of questions as a list, from the top of this form. */
  onPreview?: () => void;
  /** Edit exercise: its settings, over this form — closing them brings this question back. */
  onEditExercise?: () => void;
  /** The question that finishes the plan was written: it stays open on that question rather than closing. */
  onSavedLast?: (id: string) => void;
  /**
   * Bring more questions in without leaving this form — from the question bank, or read from a document. They arrive
   * as a batch (below), so one sitting can mix however many come from each: some brought in, some typed, more brought
   * in, for quiz questions and programs alike. The form never closes in between.
   */
  onBringIn?: (how: 'college' | 'course' | 'document', file?: File) => void;
  /** How many brought-in questions are waiting while one already written is being looked at (Back stepped out of them). */
  batchWaiting?: number;
  /**
   * Questions brought in together — from the question bank, or read from a document. They are looked over one after
   * another and written only at the end: Back and Next step through the batch, Remove drops one, and Save & finish on
   * the last writes every one that is left. Nothing is saved along the way, so nothing half-done is left behind if the
   * form is closed. Writing a question by hand has no batch, and keeps Save / Save & Continue as it was.
   */
  batch?: {
    /** Every question brought in, as they stand now — edits made while stepping through are kept here. */
    drafts: Question[];
    /** Which of them is on screen. */
    index: number;
    /** Step to another one, handing back how this one looks now. */
    onGo: (to: number, current: Question) => void;
    /** Drop this one from the batch — it is never written. */
    onRemove: () => void;
    /**
     * How many of the batch went up — all of them when Save & finish finished, fewer when one was refused — with the
     * batch as it stood, the one on screen included, so edits are not lost when only some got through.
     */
    onWritten: (count: number, drafts: Question[]) => void;
  };
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = question;
  // What the fields start from: the question being edited, or a new one's draft (still saved as a new question).
  const s = question ?? draft ?? null;
  const types = typesFor(a.content);
  const [type, setType] = useState<QuestionType>(s?.type ?? (a.content === 'PROGRAM' ? 'CODE' : a.content === 'OTHER' ? 'LONG' : 'SINGLE'));
  const [prompt, setPrompt] = useState(s?.prompt ?? '');
  // A draft keeps its own difficulty (a document's question fills its own level), else the one picked in Add Questions.
  const [difficulty, setDifficulty] = useState<Difficulty | ''>(q?.difficulty ?? draft?.difficulty ?? preset ?? '');
  const [marks, setMarks] = useState(String(s?.marks ?? 1));
  // Not asked per question any more (the exercise's “All required” decides it) — but a question that was already
  // marked required keeps that when it is edited, rather than being quietly cleared.
  const required = s?.required ?? false;
  const [options, setOptions] = useState<Option[]>(s?.options.length && s.type !== 'TRUE_FALSE' ? s.options : blankOptions(4));
  const [answer, setAnswer] = useState<string[]>(Array.isArray(s?.answer) ? s.answer : s?.answer ? [s.answer] : []);
  const [accepted, setAccepted] = useState(s?.type === 'SHORT' && Array.isArray(s.answer) ? s.answer.join('\n') : '');
  const [number, setNumber] = useState(s?.type === 'NUMERIC' && typeof s.answer === 'string' ? s.answer : '');
  const [tolerance, setTolerance] = useState(s?.tolerance ? String(s.tolerance) : '0');
  const [modelAnswer, setModelAnswer] = useState(s?.modelAnswer ?? '');
  const [pairs, setPairs] = useState(s?.pairs?.length ? s.pairs : [0, 1, 2].map(() => ({ id: newId(), left: '', right: '' })));
  const [rule, setRule] = useState<FileRule>(s?.fileRule ?? NEW_RULE);
  // A new program starts in the course's first test language (Python when it has none set).
  const [code, setCode] = useState<CodeConfig>(s?.config ? { ...NEW_CODE, ...s.config } : { ...NEW_CODE, language: (codeLanguages(a.course.languages)[0] as CodeConfig['language'] | undefined) ?? NEW_CODE.language });
  const [explaining, setExplaining] = useState(!!s?.explanation);
  const [explanation, setExplanation] = useState(s?.explanation ?? '');
  // Pictures aren't added here any more; one a question already has is left exactly as it is.
  const align = q?.image?.align ?? 'center';
  const size = q?.image?.size ?? 60;
  const [err, setErr] = useState<Record<string, string>>({});
  /** The rest of the exercise's settings, folded away until they are wanted. */
  const [more, setMore] = useState(false);

  const fixed = plannedMarks(a, type, difficulty || null);
  const part = a.plan[partOf(a.content, type)];
  const byLevel = partOf(a.content, type) !== 'quiz' && part?.strategy === 'LEVEL';
  const hasPicture = !!q?.image;

  const changeType = (t: QuestionType) => {
    setType(t);
    if (t === 'TRUE_FALSE') setAnswer((x) => (x[0] === 'T' || x[0] === 'F' ? x : ['T']));
    else if (t === 'SINGLE' || t === 'DROPDOWN') setAnswer((x) => x.slice(0, 1));
    if (t === 'ORDERING' && options.length < 2) setOptions(blankOptions(3));
  };

  const check = () => {
    const e: Record<string, string> = {};
    if (isBlankHtml(prompt)) e.prompt = type === 'CODE' ? 'Describe the problem' : 'Write the question';
    if (type === 'CODE' && !code.title?.trim()) e['config.title'] = 'Give the problem a title';
    const filled = options.filter((o) => o.text.trim());
    if (CHOICE.includes(type)) {
      if (filled.length < 2) e.options = 'Give at least two choices';
      else if (!answer.some((x) => filled.some((o) => o.id === x))) e.answer = type === 'MULTIPLE' ? 'Tick the right answers' : 'Tick the right answer';
    }
    if (type === 'ORDERING' && filled.length < 2) e.options = 'Give at least two items';
    if (type === 'NUMERIC' && !(number.trim() !== '' && Number.isFinite(Number(number)))) e.answer = 'Give the right number';
    if (type === 'MATCHING' && pairs.filter((x) => x.left.trim() && x.right.trim()).length < 2) e.pairs = 'Give at least two pairs — both sides filled';
    if (type === 'FILE' && !rule.types.length) e.rule = 'Pick at least one kind of file';
    if (planFull) e.difficulty = `All ${planned} planned questions are written — raise the count in the exercise's question configuration to add another`;
    if (type === 'CODE' && code.mode === 'function') {
      const bad = fnNameError(code.fn?.name ?? '');
      if (bad) e.code = bad;
      else if ((code.fn?.params ?? []).some((x) => fnNameError(x.name))) e.code = 'Give every parameter a plain name — letters, numbers and _';
    }
    if (byLevel && !difficulty) e.difficulty = 'Pick its difficulty';
    else if (levelFull) e.difficulty = `${DIFFICULTY[difficulty as Difficulty]} already has all ${roomAt(difficulty as Difficulty).planned} of its questions — pick another`;
    if (explaining && !explanation.trim()) e.explanation = 'Write the explanation, or untick it';
    return e;
  };
  /** The fields that need a look go red, and the tab holding the first of them opens. */
  const showErrors = (e: Record<string, string>) => {
    setErr(e);
    const first = Object.keys(e)[0];
    if (first && tabbed) setTab(tabOf(first));
  };

  /**
   * How this question looks right now, in the same shape a draft arrives in — so stepping through a batch brought in
   * from the question bank or a document carries the edits along without writing anything down.
   */
  const currentDraft = (): Question => ({
    id: '',
    type,
    prompt,
    options: CHOICE.includes(type) || type === 'ORDERING' ? options : [],
    marks: fixed ?? (Number(marks) || 0),
    difficulty: difficulty || null,
    required,
    image: null,
    config: type === 'CODE' ? code : null,
    pairs: type === 'MATCHING' ? pairs : null,
    choices: null,
    tolerance: type === 'NUMERIC' ? Number(tolerance) || 0 : null,
    fileRule: type === 'FILE' ? rule : null,
    answer:
      type === 'MULTIPLE'
        ? answer
        : type === 'SHORT'
          ? accepted.split('\n').map((x) => x.trim()).filter(Boolean)
          : type === 'NUMERIC'
            ? number.trim()
            : type === 'SINGLE' || type === 'DROPDOWN' || type === 'TRUE_FALSE'
              ? (answer[0] ?? null)
              : null,
    explanation: explaining ? explanation || null : null,
    modelAnswer: type === 'LONG' ? modelAnswer : null,
  });

  const save = useMutation({
    mutationFn: async (vars: { again: boolean }) => {
      const body = { ...questionBody(currentDraft()), image: hasPicture ? { align, size } : null };
      void vars;
      const id = q ? (await api.put(`/lms/activities/${a.id}/questions/${q.id}`, body), q.id) : (await api.post<{ id: string }>(`/lms/activities/${a.id}/questions`, body)).id;
      return { id };
    },
    onSuccess: (r, vars) => {
      void qc.invalidateQueries({ queryKey: ['lms', 'activity', a.id] });
      void qc.invalidateQueries({ queryKey: ['lms', 'activities'] });
      // The one that completes the plan: Save keeps it on screen — Mock lights up beside it, to look the set over —
      // while Save & finish writes it and closes the form.
      if (!q && lastOne) {
        if (vars?.again && onSavedLast) {
          toast({ message: 'Saved — every planned question is written. Mock reads them back.' });
          return onSavedLast(r.id);
        }
        toast({ message: 'Saved — every planned question is written' });
        return onClose();
      }
      if (vars?.again && q && onNext) {
        toast({ message: 'Question updated — here is the next one' });
        onNext(q.id);
      } else if (vars?.again && !q && onContinue) {
        toast({ message: 'Question saved — write the next one' });
        onContinue();
      } else onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) showErrors(e.fieldErrors);
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  const submit = (again = false) => {
    const e = check();
    if (Object.keys(e).length) return showErrors(e);
    setErr({});
    save.mutate({ again });
  };
  const configError = Object.entries(err).find(([k]) => k.startsWith('config'))?.[1];
  const groups = [...new Set(types.map((t) => QTYPE[t].group))];
  const filledOptions = options.filter((o) => o.text.trim()).length;

  // ── The tabs, and the one being filled ──
  /** Only a program is split across tabs — a quiz question is one page, details and answer together. */
  const tabbed = type === 'CODE';
  const tabs: Tab[] = tabbed ? ['details', 'setup', 'tests'] : ['details'];
  const [tab, setTab] = useState<Tab>('details');
  const lastTab = tabs[tabs.length - 1]!;
  // Changing the question type changes the tabs — a tab that has gone falls back to the first.
  useEffect(() => {
    setTab((t) => (tabs.includes(t) ? t : 'details'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  /** Which tab a field belongs to, so an error opens the tab that fixes it. */
  function tabOf(key: string): Tab {
    if (key === 'explanation') return lastTab;
    if (key === 'prompt' || key === 'type' || key === 'difficulty' || key === 'marks' || key === 'image') return 'details';
    if (type !== 'CODE') return 'answer';
    if (key === 'config.link' || key === 'config.title' || key.startsWith('config.sample') || key.startsWith('config.constraints') || key.startsWith('config.hints')) return 'details';
    if (key === 'config' || key.startsWith('config.tests')) return 'tests';
    return 'setup';
  }
  const badTabs = new Set(Object.keys(err).map(tabOf));

  // ── Where this question sits in the exercise's plan — the sidebar's figures ──
  const mine = questions.filter((x) => partOf(a.content, x.type) === partOf(a.content, type));
  /** What a level is planned for, what has been written at it, and what is left. */
  const roomAt = (x: Difficulty) => {
    const planned = part?.levels?.[x].count ?? 0;
    const done = mine.filter((y) => y.difficulty === x).length;
    return { planned, done, left: Math.max(0, planned - done) };
  };
  const withRoom = (['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).filter((x) => roomAt(x).left > 0);
  // A new question can't go on a level that already has all the plan asks for.
  const levelFull = byLevel && !q && !!difficulty && roomAt(difficulty).left === 0;
  const want = byLevel && part?.levels ? (difficulty ? part.levels[difficulty].count : 0) : (part?.questions ?? 0);
  const written = byLevel ? (difficulty ? mine.filter((x) => x.difficulty === difficulty).length : 0) : mine.length;
  const perQuestion = fixed ?? (Number(marks) || 0);
  const pct = want > 0 ? Math.min(100, Math.round((written / want) * 100)) : 0;
  const planned = partsOf(a.content).reduce((n, x) => {
    const pp = a.plan[x];
    if (!pp) return n;
    return n + (x !== 'quiz' && pp.strategy === 'LEVEL' ? (['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).reduce((m, d2) => m + (pp.levels?.[d2].count ?? 0), 0) : pp.questions);
  }, 0);

  /** Every planned question is already written: there is no ninth to add to a plan of eight. */
  const planFull = !q && planned > 0 && questions.length >= planned;
  /** This new one finishes the plan — it is saved and the page closes, rather than opening a blank one. */
  const lastOne = !q && planned > 0 && questions.length + 1 >= planned;
  /** Where this one sits, shown by Back / Next — they move between questions, not between the tabs above. */
  /**
   * The number this question will carry in the exercise. Stepping through a batch moves it — two already written and
   * the second of eight brought in makes this one question 4 — so it is always clear which one is on screen.
   */
  const questionNo = q ? questions.findIndex((x) => x.id === q.id) + 1 || 1 : questions.length + (batch ? batch.index : 0) + 1;
  /**
   * The last question the plan asks for — what Save & finish means. Reaching the end of a batch brought in is not the
   * same thing: an exercise planned for 10 with 7 written and 2 brought in ends that batch on question 9, so there is
   * still one to write and the button carries on rather than finishing.
   */
  const planLast = !q && planned > 0 && questionNo >= planned;
  // In a batch the count is of what was brought in, not of what the exercise already holds — nothing is written yet.
  const place = batch
    ? `Brought in — ${batch.index + 1} of ${batch.drafts.length}`
    : q
      ? `Question ${questions.findIndex((x) => x.id === q.id) + 1 || 1} of ${questions.length}`
      : `Question ${questions.length + 1}`;
  /** Leaving for another question gives up whatever was typed here, so it asks first. */
  const step = async (go: (() => void) | undefined) => {
    if (!go) return;
    // In a batch nothing is lost by stepping on — the edits travel with the draft, so there is nothing to warn about.
    if (!batch && changed && !(await confirm({ title: 'Leave this question?', body: 'What you have typed here hasn’t been saved — it will be lost.', action: 'Leave' }))) return;
    go();
  };

  // ── A batch brought in together: stepped through, then written in one go ──
  /** The last of the batch — the one whose Save & finish writes them all. */
  const batchLast = !!batch && batch.index >= batch.drafts.length - 1;
  /**
   * Save & finish: every question still in the batch, written one after another, the one on screen as it stands now.
   * `onWritten` is told how many went up either way — all of them when it finishes, and however many got through when
   * one is refused. Manage questions drops exactly those from the batch, so a second try never writes one twice and the
   * form stops on the question that was refused.
   */
  /**
   * Batch Save: this one as it stands is kept in the batch, staying where it is. Nothing goes to the server — the whole
   * batch is written by Save & finish on the last one.
   */
  const keepInBatch = () => {
    if (!batch) return;
    batch.onGo(batch.index, currentDraft());
    toast({ message: 'Kept — every question brought in is written when you finish' });
  };
  /** The batch as it stands — every draft brought in, with the one on screen as it looks right now. */
  const batchDrafts = (): Question[] => (batch ? batch.drafts.map((d, i) => (i === batch.index ? currentDraft() : d)) : []);
  const writeBatch = useMutation({
    mutationFn: async () => {
      if (!batch) return { written: 0, total: 0 };
      const all = batchDrafts();
      let written = 0;
      try {
        for (const draft of all) {
          await api.post<{ id: string }>(`/lms/activities/${a.id}/questions`, questionBody(draft));
          written++;
        }
      } catch (e) {
        throw Object.assign(e as Error, { written });
      }
      return { written, total: all.length };
    },
    onSuccess: ({ written }) => {
      void qc.invalidateQueries({ queryKey: ['lms', 'activity', a.id] });
      void qc.invalidateQueries({ queryKey: ['lms', 'activities'] });
      toast({ message: `${written} question${written === 1 ? '' : 's'} saved` });
      batch?.onWritten(written, batchDrafts());
    },
    onError: (e) => {
      const written = (e as { written?: number }).written ?? 0;
      if (e instanceof ApiError) showErrors(e.fieldErrors);
      toast({ message: written ? `${written} saved — question ${written + 1} was refused: ${(e as Error).message}` : (e as Error).message, tone: 'error' });
      void qc.invalidateQueries({ queryKey: ['lms', 'activity', a.id] });
      void qc.invalidateQueries({ queryKey: ['lms', 'activities'] });
      batch?.onWritten(written, batchDrafts());
    },
  });
  /** Mock is for checking the finished set, so it waits until every planned question exists. */
  const allWritten = questions.length > 0 && (planned === 0 || questions.length >= planned);
  /** Editing: what it looked like when it opened, so Update only lights up once something really changed. */
  const fingerprint = JSON.stringify([type, prompt, difficulty, marks, options, answer, accepted, number, tolerance, modelAnswer, pairs, rule, code, explaining, explanation]);
  const opened = useRef(fingerprint);
  const changed = fingerprint !== opened.current;

  // A level that fills up says so at once — picking the next one is a click, not something to work out.
  const [levelDone, setLevelDone] = useState<Difficulty | null>(null);
  useEffect(() => {
    if (levelFull && difficulty) setLevelDone(difficulty);
  }, [levelFull, difficulty]);

  // Back, Close and Escape ask before throwing away what was typed.
  const shell = useRef<HTMLDivElement>(null);
  /**
   * Closing a batch gives up every question brought in — none of them is written until Save & finish — so it asks,
   * whether or not anything was typed. The usual “discard what you typed” guard is switched off there, so only one
   * question is ever asked.
   */
  /**
   * Bring more in from the form itself. Whatever is on screen is given up — a batch is never written half way, and a
   * question being typed hasn't been saved — so it asks first when there is something to lose.
   */
  const bringFile = useRef<HTMLInputElement>(null);
  const bringIn = async (how: 'college' | 'course' | 'document', file?: File) => {
    if (how === 'document' && !file) return void bringFile.current?.click();
    const waiting = batch?.drafts.length ?? batchWaiting ?? 0;
    const losing = waiting ? `the ${waiting} question${waiting === 1 ? '' : 's'} brought in` : changed ? 'what you have typed here' : '';
    if (losing && !(await confirm({ title: 'Bring more questions in?', body: `This gives up ${losing} — none of it is saved yet.`, action: 'Bring in' }))) return;
    onBringIn?.(how, file);
  };
  const closeAll = async () => {
    // A batch counts whether it is on screen or waiting behind a written question — either way closing loses it.
    const n = batch?.drafts.length ?? batchWaiting ?? 0;
    if (n && !(await confirm({ title: `Leave ${n} question${n === 1 ? '' : 's'} unwritten?`, body: 'Nothing brought in has been saved yet — closing loses all of it.', action: 'Discard' }))) return;
    onClose();
  };
  const { requestClose, panelProps } = useDiscardGuard(shell, true, () => void closeAll(), !batch && !batchWaiting);
  useOverlay(shell, true, requestClose, { autoFocus: false });

  return (
    <div
      ref={shell}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label={q ? `Edit question — ${a.title}` : `New question — ${a.title}`}
      {...panelProps}
      className="fixed inset-0 z-[60] flex flex-col bg-sheet outline-none"
    >
      {/* ── Where it is ── */}
      <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-3 border-b border-hairline bg-sheet px-4 py-2.5">
        <nav aria-label="Where this question sits" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto text-12 font-medium text-ink-3">
          <Icon name="home" size={13} className="shrink-0 text-ink-4" />
          {[a.course.title, KIND[a.kind].label, a.title, q ? 'Edit question' : 'New question'].map((c, n2, list) => (
            <span key={`${c}-${n2}`} className="flex shrink-0 items-center gap-1.5">
              {n2 > 0 && <Icon name="chevRight" size={11} className="text-ink-5" />}
              <span className={cx('max-w-[220px] truncate', n2 === list.length - 1 && 'font-semibold text-accent-ink')} title={c}>
                {c}
              </span>
            </span>
          ))}
        </nav>
        <label className="flex shrink-0 items-center gap-2 text-12 text-ink-3">
          Difficulty
          <Select
            aria-label="Difficulty"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as Difficulty | '')}
            invalid={!!err.difficulty}
            className="h-8 w-[172px]"
            title={byLevel ? 'The plan counts questions by level' : undefined}
          >
            <option value="">{byLevel ? 'Pick one' : 'Not set'}</option>
            {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((x) => {
              const r = roomAt(x);
              return (
                <option key={x} value={x} disabled={byLevel && !q && r.planned > 0 && r.left === 0}>
                  {DIFFICULTY[x]}
                  {byLevel && part?.levels ? ` (${r.done}/${r.planned})${r.planned > 0 && r.left === 0 ? ' — full' : ''}` : ''}
                </option>
              );
            })}
          </Select>
        </label>
        {/* More questions, without leaving the form: one sitting can mix brought in and typed, however many times. */}
        {onBringIn && (
          <>
            <input
              ref={bringFile}
              type="file"
              hidden
              accept={DOC_ACCEPT}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void bringIn('document', f);
              }}
            />
            <Menu
              align="right"
              trigger={({ toggle }) => (
                <Button size="sm" icon="layers" iconRight="chevDown" disabled={planFull} title={planFull ? 'Every planned question is written' : 'Bring more questions in — the form stays open'} onClick={toggle}>
                  Bring in
                </Button>
              )}
            >
              {(close) => (
                <div className="flex w-[210px] flex-col p-1">
                  {/* The picker itself switches between the college bank and this course's own questions. */}
                  <MenuItem icon="layers" onClick={() => (close(), void bringIn('college'))}>
                    Question bank
                  </MenuItem>
                  <MenuItem icon="upload" onClick={() => (close(), void bringIn('document'))}>
                    Upload via document
                  </MenuItem>
                </div>
              )}
            </Menu>
          </>
        )}
        {onPreview && (
          <Button size="sm" icon="eye" disabled={!questions.length} title={questions.length ? 'Look over every question written so far' : 'Write a question first'} onClick={onPreview}>
            Preview
          </Button>
        )}
        {onEditExercise && (
          <Button size="sm" icon="edit" title="Its name, marks, dates and question configuration" onClick={onEditExercise}>
            Edit exercise
          </Button>
        )}
        <Button size="sm" variant="danger" icon="x" data-dialog-close onClick={() => void closeAll()}>
          Close
        </Button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_356px] max-[1200px]:grid-cols-[minmax(0,1fr)]">
        <main className="flex min-h-0 flex-col overflow-y-auto">
          <div className="flex w-full flex-col gap-4 px-7 py-6">
            {/* The question's number, and what it's worth. */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Its place in the exercise, not in its difficulty: four easy written makes the next one 5, whichever level it is. */}
              <span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-9 bg-accent text-14 font-bold text-white">{questionNo}</span>
              <h1 className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-16 font-semibold tracking-[-.01em] text-ink">
                {q ? 'Edit question' : 'New question'}
                {difficulty && <span className="text-13 font-medium text-ink-3">· {DIFFICULTY[difficulty]}</span>}
                {batch && (
                  <span className="num text-13 font-medium text-ink-3">
                    · {batch.index + 1} of {batch.drafts.length} brought in
                  </span>
                )}
              </h1>
              <div className="flex items-center gap-2">
                <span className="text-12 text-ink-3">{a.graded ? 'Enter the mark' : 'Practice — no marks'}</span>
                {a.graded &&
                  (fixed !== null ? (
                    <Input aria-label="Marks" value={String(fixed)} readOnly className="w-[92px] bg-subtle text-center text-ink-3" title="From the exercise's plan" />
                  ) : (
                    <Input aria-label="Marks" type="number" min={0} step="0.5" value={marks} onChange={(e) => setMarks(e.target.value)} className="w-[92px] text-center" invalid={!!err.marks} />
                  ))}
              </div>
            </div>

            {/* ── Its tabs — a program only; a quiz question is one page ── */}
            {tabbed && (
              <div role="tablist" aria-label="Question" className="flex flex-wrap items-center gap-1 border-b border-hairline">
                {tabs.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={cx(
                      '-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-13 font-medium transition-colors',
                      tab === t ? 'border-accent text-accent-ink' : 'border-transparent text-ink-3 hover:text-ink',
                    )}
                  >
                    <Icon name={TAB_LABEL[t].icon} size={14} />
                    {TAB_LABEL[t].label}
                    {badTabs.has(t) && <span className="h-1.5 w-1.5 rounded-full bg-danger" />}
                  </button>
                ))}
              </div>
            )}

            {(!tabbed || tab === 'details') && (
              <Panel>

        {/* The marks sit beside the question's number above, and the difficulty in the header. */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3">
          <Field label="Question type" required error={err.type} className="max-w-[360px]">
            {(id) => (
              <Select id={id} value={type} onChange={(e) => changeType(e.target.value as QuestionType)}>
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {types
                      .filter((t) => QTYPE[t].group === g)
                      .map((t) => (
                        <option key={t} value={t}>
                          {QTYPE[t].label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {type === 'CODE' && (
          <Field label="Problem Title" required error={err['config.title']}>
            {(id) => <Input id={id} value={code.title ?? ''} onChange={(e) => setCode({ ...code, title: e.target.value })} placeholder="Type your question here…" invalid={!!err['config.title']} autoFocus={!q} />}
          </Field>
        )}
        <Field label={type === 'CODE' ? 'Problem description' : 'Question'} required error={err.prompt}>
          {(id) => (
            <RichTextEditor
              id={id}
              aria-label={type === 'CODE' ? 'Problem description' : 'Question'}
              value={prompt}
              onChange={setPrompt}
              minHeight={type === 'CODE' ? 200 : 140}
              invalid={!!err.prompt}
              placeholder={
                type === 'CODE'
                  ? 'Describe the problem clearly. Include the input and output format, and an example.'
                  : type === 'MATCHING'
                    ? 'Match each sorting algorithm to its worst-case time.'
                    : type === 'ORDERING'
                      ? 'Put the steps of merge sort in order.'
                      : type === 'FILE'
                        ? 'Upload your lab record as a PDF.'
                        : 'Which sorting algorithm …'
              }
            />
          )}
        </Field>
        {type === 'CODE' && (
          <>
            {/* An example students read — never run, never marked. */}
            <div className="flex flex-col gap-1.5">
              <span className="text-125 font-medium text-[#2B2D31]">
                Sample Input &amp; Output <span className="font-normal text-ink-3">· optional — shown to students, not used for marking</span>
              </span>
              <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
                <Field label="Sample Input" optional>
                  {(id) => (
                    <Textarea id={id} rows={3} value={code.sampleInput ?? ''} onChange={(e) => setCode({ ...code, sampleInput: e.target.value })} placeholder="e.g. 1 2 3 4 5" className="min-h-0 font-mono text-12" />
                  )}
                </Field>
                <Field label="Sample Output" optional>
                  {(id) => (
                    <Textarea id={id} rows={3} value={code.sampleOutput ?? ''} onChange={(e) => setCode({ ...code, sampleOutput: e.target.value })} placeholder="e.g. 15" className="min-h-0 font-mono text-12" />
                  )}
                </Field>
              </div>
            </div>

            {/* Constraints */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">
                  Constraints <span className="font-normal text-ink-3">· optional</span>
                </span>
                <Button size="sm" icon="plus" className="ml-auto" onClick={() => setCode({ ...code, constraints: [...(code.constraints ?? []), ''] })}>
                  Add constraint
                </Button>
              </div>
              {(code.constraints ?? []).length === 0 && <p className="text-12 text-ink-4">None yet — “Add constraint” writes the first.</p>}
              {(code.constraints ?? []).map((c, i) => (
                <div key={i} className="flex items-start gap-2">
                  <Input
                    aria-label={`Constraint ${i + 1}`}
                    value={c}
                    onChange={(e) => setCode({ ...code, constraints: (code.constraints ?? []).map((x, j) => (j === i ? e.target.value : x)) })}
                    placeholder="e.g. 1 ≤ n ≤ 10⁵"
                  />
                  <Button size="icon" variant="ghost" aria-label={`Remove constraint ${i + 1}`} onClick={() => setCode({ ...code, constraints: (code.constraints ?? []).filter((_, j) => j !== i) })}>
                    <Icon name="x" size={13} />
                  </Button>
                </div>
              ))}
            </div>

            {/* The first hint, then any others. */}
            <Field label="Hint" optional help="The first hint students can open">
              {(id) => (
                <Textarea
                  id={id}
                  rows={2}
                  value={(code.hints ?? [])[0]?.text ?? ''}
                  onChange={(e) => {
                    const hints = [...(code.hints ?? [])];
                    if (hints.length) hints[0] = { ...hints[0]!, text: e.target.value };
                    else hints.push({ text: e.target.value, show: true });
                    setCode({ ...code, hints });
                  }}
                  placeholder="Give students a helpful hint…"
                  className="min-h-0"
                />
              )}
            </Field>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">Additional Hints</span>
                <Button size="sm" icon="plus" className="ml-auto" onClick={() => setCode({ ...code, hints: [...(code.hints ?? []), { text: '', show: true }] })}>
                  Add Hint
                </Button>
              </div>
              {(code.hints ?? []).slice(1).map((h, n2) => {
                const i = n2 + 1;
                return (
                  <div key={i} className="flex items-start gap-2">
                    <Input
                      aria-label={`Hint ${i + 1}`}
                      value={h.text}
                      onChange={(e) => setCode({ ...code, hints: (code.hints ?? []).map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                      placeholder="Use n % 10 to get the last digit"
                    />
                    <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap py-2 text-12 text-ink-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#1d5d52]"
                        checked={h.show}
                        onChange={(e) => setCode({ ...code, hints: (code.hints ?? []).map((x, j) => (j === i ? { ...x, show: e.target.checked } : x)) })}
                      />
                      Students see it
                    </label>
                    <Button size="icon" variant="ghost" aria-label={`Remove hint ${i + 1}`} onClick={() => setCode({ ...code, hints: (code.hints ?? []).filter((_, j) => j !== i) })}>
                      <Icon name="x" size={13} />
                    </Button>
                  </div>
                );
              })}
            </div>

            <Field label="Problem link" optional help="The problem on another site — students open it from the question" error={err['config.link']}>
              {(id) => <Input id={id} value={code.link ?? ''} onChange={(e) => setCode({ ...code, link: e.target.value })} placeholder="https://…" />}
            </Field>
          </>
        )}

              </Panel>
            )}

            {!tabbed && (
              <Panel title="Answer">

          {CHOICE.includes(type) && (
            <ListEditor
              label={`Choices — tick the right ${type === 'MULTIPLE' ? 'ones' : 'one'}`}
              items={options}
              max={12}
              min={2}
              addLabel="Add a choice"
              onAdd={() => setOptions((xs) => [...xs, { id: newId(), text: '' }])}
              onRemove={(id) => (setOptions((xs) => xs.filter((x) => x.id !== id)), setAnswer((x) => x.filter((y) => y !== id)))}
              render={(o, i) => (
                <>
                  <input
                    type={type === 'MULTIPLE' ? 'checkbox' : 'radio'}
                    name="right"
                    aria-label={`Choice ${i + 1} is right`}
                    className="h-4 w-4 shrink-0 accent-[#2F7A4D]"
                    checked={answer.includes(o.id)}
                    onChange={(e) => setAnswer((x) => (type === 'MULTIPLE' ? (e.target.checked ? [...x, o.id] : x.filter((y) => y !== o.id)) : [o.id]))}
                  />
                  <Input aria-label={`Choice ${i + 1}`} value={o.text} onChange={(e) => setOptions((xs) => xs.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)))} placeholder={`Choice ${i + 1}`} />
                </>
              )}
              error={err.options || err.answer}
              note={type === 'DROPDOWN' ? 'Students pick one from a list.' : undefined}
            />
          )}
          {type === 'ORDERING' && (
            <ListEditor
              label="Items — in the right order (top first)"
              items={options}
              max={12}
              min={2}
              addLabel="Add an item"
              onAdd={() => setOptions((xs) => [...xs, { id: newId(), text: '' }])}
              onRemove={(id) => setOptions((xs) => xs.filter((x) => x.id !== id))}
              render={(o, i) => (
                <>
                  <span className="num w-5 shrink-0 text-right text-12 text-ink-4">{i + 1}</span>
                  <Input aria-label={`Item ${i + 1}`} value={o.text} onChange={(e) => setOptions((xs) => xs.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)))} placeholder={`Item ${i + 1}`} />
                  <Button size="icon" variant="ghost" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => setOptions((xs) => swap(xs, i, i - 1))}>
                    <Icon d="m6 15 6-6 6 6" size={13} />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Move item ${i + 1} down`} disabled={i === options.length - 1} onClick={() => setOptions((xs) => swap(xs, i, i + 1))}>
                    <Icon name="chevDown" size={13} />
                  </Button>
                </>
              )}
              error={err.options}
              note="Students get them shuffled and put them in order — each item in its right place earns its share of the marks."
            />
          )}
          {type === 'TRUE_FALSE' && (
            <LabelBox label="The right answer">
              <Segmented<'T' | 'F'> label="The right answer" value={(answer[0] as 'T' | 'F') ?? 'T'} onChange={(v) => setAnswer([v])} options={[{ value: 'T', label: 'True' }, { value: 'F', label: 'False' }]} />
            </LabelBox>
          )}
          {type === 'SHORT' && (
            <Field label="Accepted answers" optional help="One per line, any case. Leave empty to mark it by hand." error={err.answer}>
              {(id) => <Textarea id={id} value={accepted} onChange={(e) => setAccepted(e.target.value)} className="min-h-[80px]" placeholder={'O(n log n)\nn log n'} />}
            </Field>
          )}
          {type === 'LONG' && (
            <Field label="Model answer" optional help="For whoever marks it — students see it once results are open">
              {(id) => <Textarea id={id} rows={5} value={modelAnswer} onChange={(e) => setModelAnswer(e.target.value)} placeholder="The points a full answer covers …" />}
            </Field>
          )}
          {type === 'NUMERIC' && (
            <div className="grid grid-cols-[200px_200px_1fr] items-start gap-3 max-[640px]:grid-cols-1">
              <Field label="Right answer" required error={err.answer}>
                {(id) => <Input id={id} type="number" step="any" value={number} onChange={(e) => setNumber(e.target.value)} invalid={!!err.answer} placeholder="9.81" />}
              </Field>
              <Field label="Tolerance (±)" optional help="How far off still counts">
                {(id) => <Input id={id} type="number" min={0} step="any" value={tolerance} onChange={(e) => setTolerance(e.target.value)} />}
              </Field>
              {number.trim() !== '' && Number.isFinite(Number(number)) && (
                <p className="pt-7 text-12 text-ink-3">
                  Accepted: {Number(tolerance) > 0 ? `${round(Number(number) - Number(tolerance))} to ${round(Number(number) + Number(tolerance))}` : `exactly ${Number(number)}`}
                </p>
              )}
            </div>
          )}
          {type === 'MATCHING' && (
            <ListEditor
              label="Pairs — each left side with its right side"
              items={pairs}
              max={12}
              min={2}
              addLabel="Add a pair"
              onAdd={() => setPairs((xs) => [...xs, { id: newId(), left: '', right: '' }])}
              onRemove={(id) => setPairs((xs) => xs.filter((x) => x.id !== id))}
              render={(pr, i) => (
                <>
                  <Input aria-label={`Pair ${i + 1} left`} value={pr.left} onChange={(e) => setPairs((xs) => xs.map((x) => (x.id === pr.id ? { ...x, left: e.target.value } : x)))} placeholder={`Item ${i + 1}`} />
                  <Icon name="swap" size={14} className="shrink-0 text-ink-4" />
                  <Input aria-label={`Pair ${i + 1} right`} value={pr.right} onChange={(e) => setPairs((xs) => xs.map((x) => (x.id === pr.id ? { ...x, right: e.target.value } : x)))} placeholder={`Its match ${i + 1}`} />
                </>
              )}
              error={err.pairs || configError}
              note="Students get the right sides shuffled — each pair matched right earns its share of the marks."
            />
          )}
          {type === 'FILE' && <FileRuleEditor rule={rule} onChange={setRule} error={err.rule || configError} />}
          {(type === 'SINGLE' || type === 'DROPDOWN') && filledOptions >= 2 && !answer.length && <p className="text-12 text-ink-3">Tick the right answer.</p>}
              </Panel>
            )}

            {type === 'CODE' && (
              <>
                {tab === 'setup' && (
                  <Panel title="Execution setup">
                    <CodeSetup
                      show="setup"
                      activityId={a.id}
                      value={code}
                      onChange={setCode}
                      error={configError}
                      allowed={[...codeLanguages(a.course.languages), ...(a.course.languages.some((x) => ['html', 'css', 'bootstrap', 'react', 'nextjs'].includes(x)) ? ['web'] : [])]}
                    />
                  </Panel>
                )}
                {tab === 'tests' && (
                  <Panel title="Test cases">
                    <CodeSetup
                      show="tests"
                      activityId={a.id}
                      value={code}
                      onChange={setCode}
                      error={configError}
                      allowed={[...codeLanguages(a.course.languages), ...(a.course.languages.some((x) => ['html', 'css', 'bootstrap', 'react', 'nextjs'].includes(x)) ? ['web'] : [])]}
                    />
                  </Panel>
                )}
              </>
            )}


            {(!tabbed || tab === lastTab) && (
              <Panel title="Explanation">
                <TickRow checked={explaining} onChange={setExplaining} label="Add an explanation" hint="Shown with the right answer once results are open" />
                {explaining && (
                  <Field label="Explanation" required error={err.explanation}>
                    {(id) => <Textarea id={id} rows={3} value={explanation} onChange={(e) => setExplanation(e.target.value)} invalid={!!err.explanation} />}
                  </Field>
                )}
              </Panel>
            )}
            {err.type && <Notice tone="danger">{err.type}</Notice>}
          </div>
        </main>

        {/* ── What this question is part of ── */}
        <aside aria-label="Question overview" className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain border-l border-hairline bg-wash px-5 py-5 max-[1200px]:hidden">
          <Card title="Exercise details" hint="What this question is being written for">
            <Row label="Name" value={a.title} />
            <Row label="Id" value={a.code ?? '—'} />
            <Row label="Type" value={CONTENT[a.content].label} />
            <Row label="Duration" value={a.timeLimit ? `${a.timeLimit} min` : 'No time limit'} />
            <Row label="Total marks" value={a.graded ? String(a.totalMarks ?? a.total ?? 0) : 'Practice'} />
            {more && (
              <>
                <Row label="Difficulty" value={a.level ? LEVEL[a.level] : 'Not set'} />
                <Row label="Marking" value={a.graded ? 'Graded — counts in the marks book' : 'Practice — not graded'} />
                <Row label="Status" value={STATUS_WORD[a.status] ?? a.status} />
                <Row label="Question flow" value={a.plan?.flow === 'CONTROLLED' ? 'One at a time, in order' : 'Any order'} />
                <Row label="All required" value={a.plan?.allRequired ? 'Yes — every question' : 'No'} />
                <Row label="Starts" value={a.opensAt ? fmt.dayTime(a.opensAt) : 'Not set'} />
                <Row label="Ends" value={a.dueAt ? fmt.dayTime(a.dueAt) : 'Not set'} />
                <Row label="Late answers" value={a.allowLate ? (a.cutOffAt ? `Until ${fmt.dayTime(a.cutOffAt)}` : 'Any time after the end') : 'Not taken'} />
                <Row label="Tries" value={a.kind === 'ASSESSMENT' ? (a.attempts > 0 ? String(a.attempts) : 'No limit') : 'Handed in again until marked'} />
                <Row label="Skills" value={a.skills?.length ? a.skills.map(techLabel).join(', ') : 'None picked'} />
              </>
            )}
            <button type="button" onClick={() => setMore((v) => !v)} className="mt-0.5 flex items-center gap-1 self-start text-11 font-medium text-link hover:underline">
              <Icon name={more ? 'chevUp' : 'chevDown'} size={12} />
              {more ? 'Show less' : 'Show more'}
            </button>
          </Card>

          <Card title="Overall questions overview" hint="Per-difficulty questions and marks">
            <Row label="Planned" value={String(planned || '—')} />
            <Row label="Written" value={String(questions.length)} />
            {byLevel && part?.levels
              ? (['EASY', 'MEDIUM', 'HARD'] as Difficulty[])
                  .filter((d2) => part.levels![d2].count)
                  .map((d2) => (
                    <Row
                      key={d2}
                      label={DIFFICULTY[d2]}
                      value={`${mine.filter((x) => x.difficulty === d2).length} / ${part.levels![d2].count}${a.graded ? ` · ${part.levels![d2].marks} each` : ''}`}
                    />
                  ))
              : null}
          </Card>

          <Card title="Current difficulty" hint={difficulty ? DIFFICULTY[difficulty] : 'Not set'}>
            <div className="flex items-center justify-between text-12 text-ink-3">
              <span>Progress</span>
              <span className="num font-semibold text-ink">{pct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-control">
              <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
            </div>
            <Row label="Total questions" value={String(want || '—')} />
            <Row label="Created" value={`${written} / ${want || '—'}`} />
            <Row label="Total marks" value={a.graded ? String(Math.round(want * perQuestion * 100) / 100 || '—') : 'Practice'} />
            <Row label="Per question" value={a.graded ? (fixed !== null ? String(fixed) : 'Individual') : '—'} />
          </Card>

          <Card title="This question" hint={QTYPE[type].label}>
            <Row label="Written" value={isBlankHtml(prompt) ? 'Not yet' : `${plainText(prompt).length} characters`} />
            <Row label="Marks" value={a.graded ? String(perQuestion || '—') : 'Practice'} />
            {type === 'CODE' && <Row label="Test cases" value={`${code.tests.length}${code.tests.some((t) => t.hidden) ? ` · ${code.tests.filter((t) => t.hidden).length} hidden` : ''}`} />}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line-soft pt-2 text-11 text-ink-4">
              <FormStamp entity={q ? { type: 'lms_question', id: q.id } : null} />
            </div>
          </Card>
        </aside>
      </div>

      {levelDone && (
        <div role="presentation" className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(23,24,27,.32)] p-4 backdrop-blur-[1.5px]">
          <div role="alertdialog" aria-modal="true" aria-labelledby="level-done-title" className="flex w-full max-w-[460px] animate-pop flex-col gap-3 rounded-14 bg-white p-5 shadow-pop">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-wash text-accent">
                <Icon name="circleCheck" size={18} />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <h2 id="level-done-title" className="text-15 font-semibold text-ink">
                  {DIFFICULTY[levelDone]} is finished
                </h2>
                <p className="text-13 leading-relaxed text-ink-2">
                  {roomAt(levelDone).planned} of {roomAt(levelDone).planned} {DIFFICULTY[levelDone].toLowerCase()} questions are written.{' '}
                  {withRoom.length ? 'Pick a difficulty that still has room to carry on.' : 'Every difficulty has all the plan asks for.'}
                </p>
              </div>
            </div>
            {withRoom.length > 0 ? (
              <div className="flex flex-col gap-2">
                {withRoom.map((x) => {
                  const r = roomAt(x);
                  return (
                    <button
                      key={x}
                      type="button"
                      onClick={() => (setDifficulty(x), setLevelDone(null))}
                      className="flex items-center gap-3 rounded-10 border border-control bg-white px-3 py-2.5 text-left transition-colors hover:border-accent hover:bg-accent-row"
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="text-13 font-semibold text-ink">{DIFFICULTY[x]}</span>
                        <span className="num text-11 text-ink-3">
                          {r.done} / {r.planned} written · {r.left} to go
                          {part?.levels && a.graded ? ` · ${part.levels[x].marks} marks each` : ''}
                        </span>
                      </span>
                      <Icon name="chevRight" size={14} className="ml-auto shrink-0 text-ink-4" />
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-10 bg-subtle px-3 py-2.5 text-12 text-ink-3">To write more, raise the counts in the exercise’s Question configuration.</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button onClick={onClose}>Close</Button>
              {withRoom.length === 0 && (
                <Button variant="primary" onClick={() => setLevelDone(null)}>
                  Carry on anyway
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── What to do with it ── */}
      <footer className="relative z-10 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-t border-hairline bg-sheet px-4 py-2.5 max-[1100px]:grid-cols-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-12 text-ink-3">
          <span className="shrink-0">Fields marked * are needed.</span>
          {batch && (
            <span className="shrink-0 font-medium text-ink-2">
              {planLast
                ? `Save & finish writes the ${batch.drafts.length} brought in and finishes.`
                : batchLast
                  ? `Save & Continue writes the ${batch.drafts.length} brought in, then carries on.`
                  : `Nothing is written yet — ${batch.drafts.length} brought in.`}
            </span>
          )}
          {!batch && !!batchWaiting && (
            <span className="shrink-0 font-medium text-ink-2">
              {batchWaiting} brought in {batchWaiting === 1 ? 'is' : 'are'} waiting — Next goes back to them.
            </span>
          )}
          {planFull && <span className="shrink-0 font-medium text-warn-text">All {planned} planned questions are written</span>}
          {Object.keys(err).length > 0 && <span className="shrink-0 font-medium text-danger">Fix the fields marked in red</span>}
        </div>
        <div className="flex shrink-0 items-center justify-center gap-2.5 max-[1100px]:flex-wrap">
          <span className="whitespace-nowrap text-12 text-ink-4">{place}</span>
          {/* A batch's Back and Next step through what was brought in, saving nothing — the last one's Save & finish writes them all. */}
          <Button
            icon="arrowLeft"
            disabled={batch ? batch.index === 0 && !onPrevQuestion : !onPrevQuestion}
            title={batch && batch.index > 0 ? 'The question before this one in the batch' : 'The question before this one'}
            onClick={() => {
              // Within the batch, then on past its first one into the questions already written — taking this one's
              // edits with it, so coming back finds it as it was left.
              if (batch && batch.index > 0) return batch.onGo(batch.index - 1, currentDraft());
              if (batch) batch.onGo(batch.index, currentDraft());
              void step(onPrevQuestion);
            }}
          >
            Back
          </Button>
          <Button
            iconRight="arrowRight"
            disabled={batch ? batchLast : !onNextQuestion}
            title={batch ? 'The next question brought in — nothing is saved yet' : 'The question after this one'}
            onClick={() => (batch ? batch.onGo(batch.index + 1, currentDraft()) : void step(onNextQuestion))}
          >
            Next
          </Button>
          <Button data-dialog-close onClick={() => void closeAll()}>
            Close
          </Button>
          {batch ? (
            <>
              <Button
                icon="trash"
                disabled={writeBatch.isPending}
                title="Leave this one out — it is never written"
                onClick={async () => {
                  if (await confirm({ title: 'Leave this question out?', body: 'It goes from the ones brought in and is never written. The rest are kept.', action: 'Remove' })) batch.onRemove();
                }}
              >
                Remove
              </Button>
              {/* A quiz question gets Save and Save & Continue until the plan's last question, which finishes instead.
                  A program is as it was: Save & finish on the last one brought in. */}
              {type !== 'CODE' && !planLast && (
                <>
                  <Button icon="check" disabled={writeBatch.isPending} title="Keep how this one looks — nothing is written yet" onClick={keepInBatch}>
                    Save
                  </Button>
                  <Button
                    variant="primary"
                    iconRight="chevRight"
                    loading={writeBatch.isPending}
                    title={batchLast ? 'Write the ones brought in and carry on' : 'Keep this one and look at the next'}
                    onClick={() => (batchLast ? writeBatch.mutate() : batch.onGo(batch.index + 1, currentDraft()))}
                  >
                    Save &amp; Continue
                  </Button>
                </>
              )}
              {(type === 'CODE' || planLast) && (
                <Button
                  variant="primary"
                  icon="check"
                  disabled={type === 'CODE' ? !batchLast || planFull : planFull}
                  loading={writeBatch.isPending}
                  title={type === 'CODE' && !batchLast ? 'Look through the rest first — Next' : 'Write every question brought in and finish'}
                  onClick={() => writeBatch.mutate()}
                >
                  Save &amp; finish
                </Button>
              )}
            </>
          ) : q ? (
            <>
              <Button icon="check" disabled={!changed} loading={save.isPending} onClick={() => submit(false)}>
                Update
              </Button>
              {onNext && (
                <Button variant="primary" iconRight="chevRight" disabled={!changed} loading={save.isPending} onClick={() => submit(true)}>
                  Update &amp; Continue
                </Button>
              )}
            </>
          ) : lastOne ? (
            <>
              <Button icon="check" disabled={planFull} loading={save.isPending} title="Write it and stay here" onClick={() => submit(true)}>
                Save
              </Button>
              <Button variant="primary" icon="check" disabled={planFull} loading={save.isPending} title="Write it and close — every planned question is in" onClick={() => submit(false)}>
                Save &amp; finish
              </Button>
            </>
          ) : !onContinue ? (
            <Button variant="primary" icon="check" disabled={planFull} loading={save.isPending} onClick={() => submit(false)}>
              Add
            </Button>
          ) : (
            <>
              <Button icon="check" disabled={planFull} loading={save.isPending} onClick={() => submit(false)}>
                Save
              </Button>
              <Button variant="primary" iconRight="chevRight" disabled={planFull} loading={save.isPending} onClick={() => submit(true)}>
                Save &amp; Continue
              </Button>
            </>
          )}
          {onMock && (
            <Button
              icon="eye"
              disabled={!allWritten}
              title={allWritten ? 'Read every question back, one at a time' : 'Once every planned question is written'}
              onClick={onMock}
            >
              Mock
            </Button>
          )}
        </div>
        <span aria-hidden="true" className="max-[1100px]:hidden" />
      </footer>
    </div>
  );

}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
function swap<T>(xs: T[], i: number, j: number) {
  const out = [...xs];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** Rows to fill in — choices, items, pairs, constraints, hints — with add and remove. */
function ListEditor<T extends { id: string }>({ label, optional, items, render, onAdd, onRemove, addLabel, max, min, error, note }: { label: string; optional?: boolean; items: T[]; render: (item: T, i: number) => ReactNode; onAdd: () => void; onRemove: (id: string) => void; addLabel: string; max: number; min: number; error?: string; note?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-125 font-medium text-[#2B2D31]">
        {label}
        {optional && <span className="font-normal text-ink-3"> · optional</span>}
      </span>
      {items.map((it, i) => (
        <div key={it.id} className="flex items-center gap-2">
          {render(it, i)}
          <Button size="icon" variant="ghost" aria-label={`Remove ${i + 1}`} disabled={items.length <= min} onClick={() => onRemove(it.id)}>
            <Icon name="x" size={13} />
          </Button>
        </div>
      ))}
      {items.length < max && (
        <Button size="sm" variant="ghost" icon="plus" className="self-start" onClick={onAdd}>
          {addLabel}
        </Button>
      )}
      {note && <p className="text-12 text-ink-3">{note}</p>}
      {error && <span className="text-12 text-danger">{error}</span>}
    </div>
  );
}

/** What a file-upload question takes: one file or several, how big, which kinds. */
function FileRuleEditor({ rule, onChange, error }: { rule: FileRule; onChange: (r: FileRule) => void; error?: string }) {
  const toggleKind = (k: FileKind) => onChange({ ...rule, types: rule.types.includes(k) ? rule.types.filter((x) => x !== k) : [...rule.types, k] });
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[1fr_160px_160px] items-start gap-3 max-[700px]:grid-cols-1">
        <TickRow checked={rule.multiple} onChange={(v) => onChange({ ...rule, multiple: v, maxFiles: v ? Math.max(rule.maxFiles, 2) : 1 })} label="Allow several files" />
        {rule.multiple && (
          <Field label="Most files">
            {(id) => (
              <Select id={id} value={String(rule.maxFiles)} onChange={(e) => onChange({ ...rule, maxFiles: Number(e.target.value) })}>
                {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} files
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Largest file">
          {(id) => (
            <Select id={id} value={String(rule.maxMB)} onChange={(e) => onChange({ ...rule, maxMB: Number(e.target.value) })}>
              {[1, 2, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} MB
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <LabelBox label="Kinds of file" required>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(FILE_KIND) as FileKind[]).map((k) => {
            const on = rule.types.includes(k);
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => toggleKind(k)} className={cx('inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-12 font-medium', on ? 'border-ink bg-ink text-white' : 'border-control text-ink-2 hover:border-control-hover')}>
                {on && <Icon name="check" size={11} strokeWidth={3} />}
                {FILE_KIND[k].label}
              </button>
            );
          })}
        </div>
      </LabelBox>
      {error && <span className="text-12 text-danger">{error}</span>}
    </div>
  );
}


/** One tab's fields. */
function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-12 border border-card bg-white p-4">
      {title && <h2 className="text-14 font-semibold text-ink">{title}</h2>}
      {children}
    </section>
  );
}

/** One card in the sidebar. */
const STATUS_WORD: Record<string, string> = { DRAFT: 'Draft — students can’t see it', PUBLISHED: 'Published', INACTIVE: 'Hidden', CLOSED: 'Closed — no more answers' };

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-12 border border-card bg-white p-3.5 shadow-sheet">
      <div className="flex flex-col">
        <h3 className="text-125 font-semibold text-ink">{title}</h3>
        {hint && <span className="text-11 text-ink-4">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-12">
      <span className="text-ink-4">{label}</span>
      <span className="num text-right font-medium text-ink-2">{value}</span>
    </div>
  );
}
