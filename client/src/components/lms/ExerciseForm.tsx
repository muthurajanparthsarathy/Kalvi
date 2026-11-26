'use client';

/**
 * The exercise wizard — a We Do assignment or a You Do assessment, new or its settings — as a full-screen workspace:
 * the steps down the left (General, Question configuration, Questions, Availability, Security, Notifications, Grade),
 * the step being filled in the middle, and on the right a live overview of the exercise that redraws as you type, with
 * everything still unfinished listed so a click goes straight to it.
 *
 * General: code, name, type, difficulty, duration, graded or practice / mock or final test, marks, skills, outline item,
 * description, instructions. Question configuration: each part's questions and how they're marked, question flow, all
 * required, tries. Questions: the questions written here, searchable, added with the same form the exercise's own page
 * uses. Availability: start, end, late answers until a cut-off, mark-by, results. Security: what the student's browser
 * does while they answer. Notifications and Grade: pass mark, grade bands, anonymous marking.
 *
 * Save writes it and stays here; Save & continue writes it and moves on; the last step finishes and closes. The rules
 * are the server's (lms/plan.ts, content.ts).
 *
 * A new one may start filled in — a template or a sentence picked in the launcher before it (ExerciseLauncher.tsx).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Field, FormStamp, Input, MultiSelect, Notice, Segmented, Select, Spinner, Textarea, Toggle, useToast, type MultiGroup, type MultiOption } from '@/components/ui';
import { useDiscardGuard } from '@/components/ui/discard';
import { useOverlay } from '@/components/ui/overlay';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import type { ExerciseSeed } from '@/lib/exerciseTemplates';
import { Icon, type IconName } from '@/lib/icons';
import {
  CONTENT,
  DIFFICULTY,
  NO_SECURITY,
  fromLocalInput,
  LEVEL,
  PART,
  PHASE,
  partsOf,
  partOf,
  TECH_GROUPS,
  contentTabs,
  courseTypes,
  workOfTab,
  WORK_TABS,
  techLabel,
  TEST_TYPE,
  toLocalInput,
  type Activity,
  type ActivityKind,
  type Content,
  type CourseDetail,
  type Difficulty,
  type Level,
  type NotifyVia,
  type Part,
  type SourceKey,
  type PartPlan,
  type Phase,
  type Security,
  type Question,
  type TestType,
  elementNames,
} from '@/lib/lms';
import { SeqName, TickRow } from './Bits';
import { RichTextEditor } from './RichText';
import { ExerciseOverview, type OverviewData, type OverviewIssue, type OverviewRow } from './ExerciseOverview';
import { ExerciseQuestions } from './ExerciseQuestions';
import { FormSection, LabelBox } from './FormBits';

// Kept exported here: several forms (Courses, Feedback, Calendar) still pull them from this module.
export { FormSection, LabelBox };

/** The wizard's steps, in order. `questions` has no fields of its own — it holds the exercise's questions. */
type StepKey = 'general' | 'config' | 'questions' | 'availability' | 'security' | 'notify' | 'grade';
const DIFFS: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const DEFAULT_BANDS = [
  { label: 'Poor', from: '0', to: '40' },
  { label: 'Average', from: '40', to: '60' },
  { label: 'Good', from: '60', to: '80' },
  { label: 'Excellent', from: '80', to: '100' },
];

type PartForm = {
  scoring: PartPlan['scoring'];
  strategy: PartPlan['strategy'];
  questions: string;
  levels: Record<Difficulty, { count: string; marks: string }>;
  evaluation: PartPlan['evaluation'];
  liveCompiler: boolean;
};
const str = (n: number | null | undefined) => (n == null || n === 0 ? '' : String(n));
const num = (s: string) => (s.trim() === '' ? null : Number(s));
/** An exercise from before plans: its questions keep their own marks, and it's planned for the ones it has. */
const partForm = (p: PartPlan | null | undefined, existing?: number): PartForm => ({
  scoring: p?.scoring ?? (existing ? 'QUESTION' : 'EQUAL'),
  strategy: p?.strategy ?? 'GENERAL',
  questions: str(p?.questions ?? existing),
  levels: {
    EASY: { count: str(p?.levels?.EASY.count), marks: str(p?.levels?.EASY.marks) },
    MEDIUM: { count: str(p?.levels?.MEDIUM.count), marks: str(p?.levels?.MEDIUM.marks) },
    HARD: { count: str(p?.levels?.HARD.count), marks: str(p?.levels?.HARD.marks) },
  },
  evaluation: p?.evaluation ?? 'MANUAL',
  liveCompiler: p?.liveCompiler ?? false,
});
const partPlan = (f: PartForm) => ({
  scoring: f.scoring,
  strategy: f.strategy,
  questions: Number(f.questions) || 0,
  levels:
    f.strategy === 'LEVEL'
      ? Object.fromEntries(DIFFS.map((d) => [d, { count: Number(f.levels[d].count) || 0, marks: Number(f.levels[d].marks) || 0 }]))
      : null,
  evaluation: f.evaluation,
  liveCompiler: f.liveCompiler,
});
const levelTotals = (f: PartForm) =>
  DIFFS.reduce(
    (t, d) => ({ count: t.count + (Number(f.levels[d].count) || 0), marks: t.marks + (Number(f.levels[d].count) || 0) * (Number(f.levels[d].marks) || 0) }),
    { count: 0, marks: 0 },
  );
const round2 = (n: number) => Math.round(n * 100) / 100;
const inAWeek = () => toLocalInput(new Date(Date.now() + 7 * 86_400_000 + 5 * 60_000).toISOString());
const now = () => toLocalInput(new Date(Date.now() + 5 * 60_000).toISOString());

/** Which step a form or server error belongs in. */
function sectionOf(key: string): StepKey {
  if (key === 'sources') return 'questions';
  if (key.startsWith('plan') || ['attempts', 'answerText', 'answerFile'].includes(key)) return 'config';
  if (['opensAt', 'dueAt', 'cutOffAt', 'gradeBy', 'showResults', 'allowLate'].includes(key)) return 'availability';
  if (key.startsWith('security')) return 'security';
  if (key.startsWith('notify')) return 'notify';
  if (key.startsWith('grading') || key === 'maxMarks') return 'grade';
  return 'general';
}

/** A new exercise in the tab's phase (We Do: assignment · You Do: assessment), or an exercise's settings (`activity`). */
export function ActivityForm({
  detail,
  phase,
  activity,
  questions = [],
  preset,
  seed,
  createNow,
  onOpened,
  onPreview,
  onClose,
}: {
  detail: Pick<CourseDetail, 'course' | 'outline'>;
  phase: Phase;
  kind?: ActivityKind;
  activity?: Activity;
  questions?: Question[];
  preset?: {
    nodeId?: string | null;
    element?: string | null;
    content?: Content;
    what?: string;
  };
  /** A new one filled in from a template or a sentence (ExerciseLauncher) — still checked and saved here as usual. */
  seed?: ExerciseSeed;
  /** Create & add questions: saved as it opens and opened on its questions, as Save & finish does. */
  createNow?: boolean;
  /** Where a newly written exercise should open. Without it, it opens on its own page. */
  onOpened?: (id: string) => void;
  /** Preview: the exercise's questions as a list, from this form's header. */
  onPreview?: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const courseId = detail.course.id;
  const youDo = (activity?.phase ?? phase) === 'YOU_DO';
  // We Do exercises are assignments; You Do, assessments.
  const kind: ActivityKind = youDo ? 'ASSESSMENT' : 'ASSIGNMENT';
  // A course's own tab of assignments (Practical, Practice …) names what it holds, so the form says "Practical name"
  // and "New Practical" rather than the generic word. Tabs of assessments keep theirs — see LearningTree's workNoun.
  const courseTabs = contentTabs(detail.course);
  const fromTab = (activity?.element ?? preset?.element ?? '').trim();
  const tabNoun = fromTab && !WORK_TABS[fromTab] && courseTabs.includes(fromTab) && workOfTab(courseTypes(detail.course), fromTab, courseTabs) ? fromTab : '';
  const word = tabNoun || (youDo ? 'assessment' : 'assignment');
  const nounCap = word[0]!.toUpperCase() + word.slice(1);
  // A Tree course has no We Do / You Do: it's just an assignment or an assessment.
  const tree = detail.course.layout === 'TREE' || detail.course.layout === 'TABS';
  const what = preset?.what ?? (tree ? word : `${PHASE[phase].label} ${word}`);
  const a = activity;
  // Where it goes is settled by where it was added from — the breadcrumb and the overview say so, so it isn't asked for here.
  // A new MCQ mock can't be just programs, nor a programming mock just MCQs: the other single type is left out.
  const types = (Object.keys(CONTENT) as Content[]).filter((c) => activity || !preset?.content || !((preset.content === 'QUIZ' && c === 'PROGRAM') || (preset.content === 'PROGRAM' && c === 'QUIZ')));
  // A template's or a sentence's values — only ever for a new one.
  const s = a ? undefined : seed;
  const [f, setF] = useState(() => ({
    title: a?.title ?? s?.title ?? '',
    content: (a?.content ?? s?.content ?? preset?.content ?? 'QUIZ') as Content,
    level: (a?.level ?? s?.level ?? (youDo ? 'INTERMEDIATE' : '')) as Level | '',
    timed: a ? !!a.timeLimit : s ? !!s.timeLimit : true,
    timeLimit: a?.timeLimit ? String(a.timeLimit) : s?.timeLimit ? String(s.timeLimit) : '60',
    graded: a?.graded ?? s?.graded ?? true,
    testType: (a?.testType ?? 'MOCK') as TestType,
    totalMarks: str(a?.totalMarks ?? (a && !a.totalMarks && a.content !== 'COMBINED' ? a.total : null) ?? s?.totalMarks),
    quizMarks: str(a?.quizMarks ?? s?.quizMarks),
    programMarks: str(a?.programMarks ?? s?.programMarks),
    skills: a?.skills ?? [],
    nodeId: a?.nodeId ?? preset?.nodeId ?? '',
    element: a?.element ?? preset?.element ?? '',
    description: a?.description ?? '',
    instructions: a?.instructions ?? '',
    parts: Object.fromEntries(
      (['quiz', 'program', 'other'] as Part[]).map((p) => [p, partForm(a?.plan[p] ?? s?.plan[p], a ? questions.filter((q) => partOf(a.content, q.type) === p).length : undefined)]),
    ) as Record<Part, PartForm>,
    flow: a?.plan.flow ?? s?.plan.flow ?? ('FREE' as 'FREE' | 'CONTROLLED'),
    allRequired: a?.plan.allRequired ?? s?.plan.allRequired ?? false,
    limitTries: a ? a.attempts > 0 : s ? s.attempts > 0 : true,
    attempts: String(a?.attempts || s?.attempts || 1),
    answerText: a?.answerText ?? false,
    answerFile: a?.answerFile ?? false,
    opensAt: a ? toLocalInput(a.opensAt) : now(),
    dueAt: a ? toLocalInput(a.dueAt) : inAWeek(),
    allowLate: a?.allowLate ?? false,
    cutOffAt: toLocalInput(a?.cutOffAt),
    gradeByOn: !!a?.gradeBy,
    gradeBy: toLocalInput(a?.gradeBy),
    showResults: a?.showResults ?? ('AFTER_MARKING' as 'AFTER_MARKING' | 'AFTER_DUE'),
    // Exercises from before this step was asked for were all written by hand, so they open on Manual
    // rather than blocking the teacher on a step they never had.
    sources: (a?.plan?.sources?.length ? a.plan.sources : a ? ['manual'] : (s?.plan.sources ?? [])) as SourceKey[],
    notify: {
      students: a?.notify?.students ?? true,
      graders: a?.notify?.graders ?? false,
      gradersLate: a?.notify?.gradersLate ?? false,
      via: {
        students: a?.notify?.via?.students ?? { dashboard: true, email: false },
        graders: a?.notify?.via?.graders ?? { dashboard: true, email: false },
        gradersLate: a?.notify?.via?.gradersLate ?? { dashboard: true, email: false },
      },
    },
    pass: str(a?.grading.pass ?? s?.pass),
    separate: a?.grading.separate ?? false,
    quizPass: str(a?.grading.quizPass),
    programPass: str(a?.grading.programPass),
    // A new exercise starts with LMS 10-5-2026's grade bands (Poor · Average · Good · Excellent) on, as LMS's Grade
    // Settings does, so a marked student sees a grade; an existing one keeps what it has.
    bandsOn: a ? !!a.grading.bands.length : true,
    bands: a?.grading.bands.length
      ? a.grading.bands.map((b) => ({
          label: b.label,
          from: String(b.from),
          to: String(b.to),
        }))
      : DEFAULT_BANDS,
    anonymous: a?.grading.anonymous ?? false,
    security: (a?.security ?? NO_SECURITY) as Security,
  }));
  const [err, setErr] = useState<Record<string, string>>({});
  const [step, setStep] = useState<StepKey>('general');
  const [seen, setSeen] = useState<Set<StepKey>>(() => new Set<StepKey>(['general']));
  // The exercise once it exists: the one being changed, or the one this wizard's first save created.
  const [made, setMade] = useState<{ id: string; code: string | null } | null>(a ? { id: a.id, code: a.code } : null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const setSecurity = (patch: Partial<Security>) => setF((x) => ({ ...x, security: { ...x.security, ...patch } }));
  const [tab, setTab] = useState<'quiz' | 'program'>('quiz');
  // A new one's code — the course's next (given when saved; it can't be typed or changed).
  const nextCode = useQuery({
    queryKey: ['lms', 'next-code', courseId, kind, f.element],
    queryFn: () => api.get<{ code: string; seq: string | null }>(`/lms/courses/${courseId}/activities/next-code?${new URLSearchParams({ kind, ...(f.element ? { element: f.element } : {}) })}`),
    placeholderData: (prev) => prev,
    enabled: !made,
    staleTime: 0,
  });
  const code = made?.code ?? nextCode.data?.code ?? null;
  // Its number in the course — Assessment 3, Practice 2 …: its own, or for a new one the next in its series (given when saved).
  const seq = a ? (a.seq ?? null) : (nextCode.data?.seq ?? null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const setPart = (p: Part, patch: Partial<PartForm>) => setF((x) => ({ ...x, parts: { ...x.parts, [p]: { ...x.parts[p], ...patch } } }));
  const graded = youDo || f.graded;
  const combined = f.content === 'COMBINED';
  // A Practical is sat like a test, so it gets the lockdown settings an assessment gets.
  const practical = (f.element || '').trim().toLowerCase() === 'practical';
  const secure = youDo || practical;
  const parts = partsOf(f.content);
  const total = combined ? (num(f.quizMarks) ?? 0) + (num(f.programMarks) ?? 0) : (num(f.totalMarks) ?? 0);
  const partMarks = (p: Part) => (combined ? num(p === 'program' ? f.programMarks : f.quizMarks) : num(f.totalMarks)) ?? 0;

  // Back, Cancel and Escape ask "Discard your changes?" once something has been typed or picked; the question form
  // opened over this one keeps Escape to itself (overlay.ts stacks them).
  const shell = useRef<HTMLDivElement>(null);
  const { requestClose, panelProps } = useDiscardGuard(shell, true, onClose);
  useOverlay(shell, true, requestClose, { autoFocus: false });

  // The Schedule step runs start → end → cut-off → mark by: each date is bounded by the one before it.
  const lateCutOff = f.allowLate && f.cutOffAt ? f.cutOffAt : '';
  // When answers stop coming in.
  const lastIn = lateCutOff || f.dueAt;
  const after = (v: string) => (v ? fmt.dayTime(fromLocalInput(v)) : '');

  // What the form can tell before the server does.
  const check = () => {
    const e: Record<string, string> = {};
    if (f.title.trim().length < 2) e.title = 'Give it a name';
    if (!f.level) e.level = 'Pick its difficulty';
    if (f.timed && !(Number(f.timeLimit) > 0)) e.timeLimit = 'Give the minutes';
    if (graded && combined) {
      if (!(Number(f.quizMarks) > 0)) e.quizMarks = 'Give the MCQ marks';
      if (!(Number(f.programMarks) > 0)) e.programMarks = 'Give the programming marks';
    } else if (graded && !(Number(f.totalMarks) > 0)) e.totalMarks = 'Give the total marks';
    for (const p of parts) {
      const pf = f.parts[p];
      if (p !== 'quiz' && pf.strategy === 'LEVEL') {
        const t = levelTotals(pf);
        if (!t.count) e[`plan.${p}.levels`] = 'Give how many questions each level has';
        else if (graded && partMarks(p) && round2(t.marks) !== round2(partMarks(p))) e[`plan.${p}.levels`] = `The levels add up to ${round2(t.marks)} marks — make them ${partMarks(p)}`;
      } else if (!(Number(pf.questions) > 0)) e[`plan.${p}.questions`] = 'Give how many questions';
    }
    if (!f.sources.length) e.sources = 'Pick where the questions come from';
    if (!f.opensAt) e.opensAt = 'Pick the start';
    if (!f.dueAt) e.dueAt = 'Pick the end';
    else if (f.opensAt && f.dueAt <= f.opensAt) e.dueAt = 'End after it starts';
    if (f.allowLate && f.cutOffAt && f.dueAt && f.cutOffAt <= f.dueAt) e.cutOffAt = 'Cut-off after the end';
    // Marking can only be done once answers have stopped coming in — the cut-off when late ones are taken, else the end.
    if (f.gradeByOn) {
      if (!f.gradeBy) e.gradeBy = 'Pick the date';
      else if (lastIn && f.gradeBy < lastIn) e.gradeBy = lateCutOff ? 'Mark by on or after the cut-off' : 'Mark by on or after the end';
    }
    if (secure && f.security.autoSubmit && !(f.timed && Number(f.timeLimit) > 0)) e['security.autoSubmit'] = 'Turn the time limit on in General first';
    if (graded && f.bandsOn)
      f.bands.forEach((b, i) => {
        if (!b.label.trim()) e[`grading.bands.${i}.label`] = 'Name it';
        if (!(Number(b.to) > Number(b.from))) e[`grading.bands.${i}.to`] = 'Above From';
      });
    return e;
  };
  // Recomputed every render: it feeds the step rail's marks and the overview's "Unfinished setup" list.
  const live = check();
  const liveIn = (k: StepKey) => Object.keys(live).filter((x) => sectionOf(x) === k);

  /** The step a set of errors sends you to, and the first thing it says — Save & finish uses both. */
  const firstBad = (e: Record<string, string>) => {
    const bad = Object.keys(e).map(sectionOf);
    const step = STEP_ORDER.find((s) => bad.includes(s)) ?? null;
    const key = step ? Object.keys(e).find((k) => sectionOf(k) === step) : undefined;
    return { step, message: key ? e[key]! : null };
  };
  const showErrors = (e: Record<string, string>) => {
    setErr(e);
    const { step: bad } = firstBad(e);
    if (bad) goTo(bad);
    if (e['plan.program.levels'] || e['plan.program.questions']) setTab('program');
    else if (e['plan.quiz.questions']) setTab('quiz');
    // Once that step has drawn, put what's missing on screen and take the cursor to it.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = shell.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]');
        if (!el) return;
        el.scrollIntoView({ block: 'center' });
        el.focus?.();
      }),
    );
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        phase: a?.phase ?? phase,
        kind,
        content: f.content,
        title: f.title,
        description: f.description || null,
        instructions: f.instructions || null,
        nodeId: f.nodeId || null,
        element: f.element || null,
        level: f.level || null,
        skills: f.skills,
        graded,
        testType: youDo ? f.testType : null,
        // Off: no duration at all. An assignment's is how long it should take; an assessment's is a countdown.
        timeLimit: f.timed ? Number(f.timeLimit) || null : null,
        totalMarks: graded && !combined ? num(f.totalMarks) : null,
        quizMarks: graded && combined ? num(f.quizMarks) : null,
        programMarks: graded && combined ? num(f.programMarks) : null,
        maxMarks: graded && !combined ? num(f.totalMarks) : null,
        opensAt: fromLocalInput(f.opensAt),
        dueAt: fromLocalInput(f.dueAt),
        allowLate: f.allowLate,
        cutOffAt: f.allowLate ? fromLocalInput(f.cutOffAt) : null,
        gradeBy: f.gradeByOn ? fromLocalInput(f.gradeBy) : null,
        showResults: f.showResults,
        answerText: f.answerText,
        answerFile: f.answerFile,
        attempts: youDo ? (f.limitTries ? Number(f.attempts) || 1 : 0) : 1,
        plan: {
          quiz: parts.includes('quiz') ? partPlan(f.parts.quiz) : null,
          program: parts.includes('program') ? partPlan(f.parts.program) : null,
          other: parts.includes('other') ? partPlan(f.parts.other) : null,
          flow: f.flow,
          allRequired: f.allRequired,
          sources: f.sources,
        },
        notify: f.notify,
        security: secure ? f.security : NO_SECURITY,
        grading: graded
          ? {
              pass: combined && f.separate ? null : num(f.pass),
              separate: combined && f.separate,
              quizPass: combined && f.separate ? num(f.quizPass) : null,
              programPass: combined && f.separate ? num(f.programPass) : null,
              bands: f.bandsOn ? f.bands.map((b) => ({ label: b.label.trim(), from: Number(b.from) || 0, to: Number(b.to) || 0 })) : [],
              anonymous: f.anonymous,
            }
          : null,
      };
      return made
        ? api.put<{ ok: boolean }>(`/lms/activities/${made.id}`, body).then(() => ({ id: made.id, code: made.code }))
        : api.post<{ id: string; code: string }>(`/lms/courses/${courseId}/activities`, body);
    },
    onSuccess: (r) => {
      const first = !made;
      setMade({ id: r.id, code: r.code ?? null });
      setSavedAt(Date.now());
      setErr({});
      void qc.invalidateQueries({ queryKey: ['lms'] });
      toast({ message: first ? `${what[0]!.toUpperCase()}${what.slice(1)} ${r.code ?? ''} saved — write its questions, then publish it` : 'Saved' });
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        showErrors(e.fieldErrors);
        // Its outline item has gone (removed elsewhere): fetch the outline again, so the picker and the syllabus match.
        if (e.fieldErrors.nodeId) void qc.invalidateQueries({ queryKey: ['lms', 'course', courseId] });
      }
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });

  // ─── Steps ───────────────────────────────────────────────────────────────
  const STEP_ORDER: StepKey[] = useMemo(
    () => (['general', 'config', 'questions', 'availability', ...(secure ? (['security'] as StepKey[]) : []), 'notify', ...(graded ? (['grade'] as StepKey[]) : [])] as StepKey[]),
    [secure, graded],
  );
  const goTo = (k: StepKey) => {
    setStep(k);
    setSeen((s) => new Set(s).add(k));
  };
  // The step being filled was dropped (practice has no Grade): fall back to the first.
  useEffect(() => {
    if (!STEP_ORDER.includes(step)) setStep('general');
  }, [STEP_ORDER, step]);

  const perQuestion = (p: Part) => {
    const pf = f.parts[p];
    const n = Number(pf.questions) || 0;
    if (!graded) return null;
    if (p !== 'quiz' && pf.strategy === 'LEVEL') return 'marks by level';
    if (pf.scoring === 'QUESTION') return 'each its own marks';
    return n && partMarks(p) ? `${round2(partMarks(p) / n)} marks each` : null;
  };
  const partSummary = (p: Part) => {
    const pf = f.parts[p];
    const n = p !== 'quiz' && pf.strategy === 'LEVEL' ? levelTotals(pf).count : Number(pf.questions) || 0;
    return [`${n || '—'} ${PART[p].noun}`, perQuestion(p)].filter(Boolean).join(' · ');
  };
  const planned = parts.reduce((n, p) => n + (p !== 'quiz' && f.parts[p].strategy === 'LEVEL' ? levelTotals(f.parts[p]).count : Number(f.parts[p].questions) || 0), 0);
  const allocated = parts.reduce((n, p) => n + (p !== 'quiz' && f.parts[p].strategy === 'LEVEL' ? levelTotals(f.parts[p]).marks : partMarks(p)), 0);

  const STEPS: Record<StepKey, { title: string; hint: string; icon: IconName; heading: string; lead: string; summary: string }> = {
    general: {
      title: 'General',
      hint: 'Name, type, marks',
      icon: 'file',
      heading: 'Basic details',
      lead: `What this ${word} is, how hard it is and what it's worth.`,
      summary: [f.title || 'No name yet', CONTENT[f.content].label, f.level ? LEVEL[f.level] : null, graded ? (total ? `${total} marks` : null) : 'Practice'].filter(Boolean).join(' · '),
    },
    config: {
      title: 'Question configuration',
      hint: 'Counts & scoring',
      icon: 'layers',
      heading: 'Question configuration',
      lead: 'How many questions each part has, and how their marks are shared.',
      summary: parts.map(partSummary).join(' + '),
    },
    questions: {
      title: 'Question sources',
      hint: 'Where they come from',
      icon: 'quiz',
      heading: 'Question sources',
      lead: 'Pick a source, then attach the questions students will answer.',
      summary: made ? 'Written here' : `Save the ${word} first`,
    },
    availability: {
      title: 'Availability',
      hint: 'Dates & results',
      icon: 'calendar',
      heading: 'Schedule & availability',
      lead: 'When it opens and closes, late answers, and when marks are shown.',
      summary: [f.opensAt ? fmt.dayTime(fromLocalInput(f.opensAt)) : 'No start', '→', f.dueAt ? fmt.dayTime(fromLocalInput(f.dueAt)) : 'no end'].join(' '),
    },
    security: {
      title: 'Security',
      hint: 'While they answer',
      icon: 'lock',
      heading: 'Security',
      lead: 'What the student’s browser does while they answer.',
      summary:
        [f.security.tabSwitch && 'tab switches limited', f.security.copyPaste && 'no copy / paste', f.security.fullscreen && 'full screen'].filter(Boolean).join(' · ') || 'No restrictions',
    },
    notify: {
      title: 'Notifications',
      hint: 'Who is told',
      icon: 'inbox',
      heading: 'Notifications',
      lead: 'Who hears about it, and when.',
      summary:
        [f.notify.students && 'students when published', f.notify.graders && 'graders on each hand-in'].filter(Boolean).join(' · ') || 'Nobody is told',
    },
    grade: {
      title: 'Grade',
      hint: 'Pass mark & bands',
      icon: 'trophy',
      heading: 'Grade settings',
      lead: 'The pass mark, grade bands and how marking is done.',
      summary: [f.pass ? `pass ${f.pass} / ${total || '—'}` : 'no pass mark', f.bandsOn ? `${f.bands.length} bands` : null].filter(Boolean).join(' · '),
    },
  };

  // ─── Skills ──────────────────────────────────────────────────────────────
  const skills = useMemo(() => {
    // The course's test configuration decides what can be picked; a course with none set offers the whole catalogue.
    const allowed = new Set(detail.course.languages ?? []);
    const fromOutline = new Set(detail.outline.flatMap((n) => n.skills ?? []));
    const opts: MultiOption[] = [];
    for (const g of TECH_GROUPS)
      for (const it of g.items) {
        if (allowed.size && !allowed.has(it.value) && !fromOutline.has(it.value) && !f.skills.includes(it.value)) continue;
        opts.push({ value: it.value, label: it.label, group: g.key, hint: it.hint });
      }
    const extra = [...new Set([...fromOutline, ...f.skills])].filter((s) => !opts.some((o) => o.value === s));
    for (const s of extra) opts.push({ value: s, label: techLabel(s), group: 'other' });
    const groups: MultiGroup[] = [
      ...TECH_GROUPS.filter((g) => opts.some((o) => o.group === g.key)).map((g) => ({ key: g.key, label: g.label })),
      ...(extra.length ? [{ key: 'other', label: 'Other skills' }] : []),
    ];
    return { opts, groups };
  }, [detail.course.languages, detail.outline, f.skills]);

  // ─── The overview on the right ───────────────────────────────────────────
  const placeName = (() => {
    const node = detail.outline.find((n) => n.id === f.nodeId);
    if (!node) return detail.course.title;
    const chain: string[] = [];
    for (let n: typeof node | undefined = node; n; n = n.parentId ? detail.outline.find((x) => x.id === n!.parentId) : undefined) chain.unshift(n.title);
    return chain.join(' › ');
  })();
  const overview: OverviewData = {
    noun: word,
    stamp: <FormStamp entity={made ? { type: 'lms_activity', id: made.id } : null} />,
    code,
    title: f.title.trim(),
    seq,
    location: placeName,
    typeLabel: CONTENT[f.content].label,
    levelLabel: f.level ? LEVEL[f.level] : null,
    graded,
    timed: f.timed,
    duration: f.timed ? Number(f.timeLimit) || null : null,
    questions: planned,
    marks: total,
    allocated: round2(allocated),
    breakdown: (() => {
      const out: Array<{ label: string; value: string; note?: string }> = [];
      if (planned) out.push({ label: 'Total questions', value: String(planned) });
      for (const p of parts) {
        const pf = f.parts[p];
        if (p !== 'quiz' && pf.strategy === 'LEVEL') {
          for (const d of DIFFS) {
            const c = Number(pf.levels[d].count) || 0;
            if (!c) continue;
            const m = Number(pf.levels[d].marks) || 0;
            out.push({ label: `${PART[p].label} · ${DIFFICULTY[d]}`, value: `${c} questions`, note: graded && m ? `${c} × ${m} = ${round2(c * m)} marks` : undefined });
          }
        } else if (parts.length > 1 && Number(pf.questions) > 0) {
          out.push({ label: `${PART[p].label} questions`, value: String(Number(pf.questions)) });
        }
      }
      return out;
    })(),
    skills: f.skills.map(techLabel),
    description: f.description,
    dates: (
      [
        { label: 'Starts', value: f.opensAt ? fmt.dayTime(fromLocalInput(f.opensAt)) : null },
        { label: 'Ends', value: f.dueAt ? fmt.dayTime(fromLocalInput(f.dueAt)) : null },
        { label: 'Late until', value: f.allowLate ? (f.cutOffAt ? fmt.dayTime(fromLocalInput(f.cutOffAt)) : 'Any time') : null },
        { label: 'Mark by', value: f.gradeByOn && f.gradeBy ? fmt.dayTime(fromLocalInput(f.gradeBy)) : null },
      ] as Array<{ label: string; value: string | null }>
    ).filter((r): r is OverviewRow => !!r.value),
    rows: (
      [
        { label: 'Question flow', value: f.flow === 'CONTROLLED' ? 'One at a time' : 'Any order' },
        { label: 'All required', value: f.allRequired ? 'Yes' : null },
        { label: 'Tries', value: youDo ? (f.limitTries ? `${f.attempts}` : 'No limit') : null },
        { label: 'Extra answer', value: !youDo ? [f.answerText && 'written', f.answerFile && 'file'].filter(Boolean).join(' + ') || null : null },
        { label: 'Results', value: f.showResults === 'AFTER_DUE' ? 'After the end time' : 'Once marked' },
        { label: 'Pass mark', value: graded && f.pass ? `${f.pass} / ${total || '—'}` : null },
        { label: 'Grade bands', value: graded && f.bandsOn ? `${f.bands.length}` : null },
        { label: 'Marking', value: graded && f.anonymous ? 'Anonymous' : null },
        { label: 'Students told', value: f.notify.students ? 'When published' : null },
        { label: 'Graders told', value: graded && f.notify.graders ? 'Each hand-in' : null },
        { label: 'Test type', value: youDo ? TEST_TYPE[f.testType] : null },
      ] as Array<{ label: string; value: string | null }>
    ).filter((r): r is OverviewRow => !!r.value),
    issues: STEP_ORDER.flatMap((s) => liveIn(s).map((k): OverviewIssue => ({ step: s, text: live[k]! }))),
  };

  // ─── Saving ──────────────────────────────────────────────────────────────
  const saveAll = async (): Promise<{ id: string; code: string | null } | null> => {
    const e = check();
    if (Object.keys(e).length) {
      const { step: bad, message } = firstBad(e);
      showErrors(e);
      toast({ message: bad ? `${STEPS[bad].title}: ${message ?? 'something needs a look'}` : 'Some fields need a look', tone: 'error' });
      return null;
    }
    setErr({});
    try {
      const r = await save.mutateAsync();
      return { id: r.id, code: r.code ?? null };
    } catch {
      return null;
    }
  };
  const i = STEP_ORDER.indexOf(step);
  const last = i === STEP_ORDER.length - 1;
  const first = i <= 0;
  const next = async () => {
    if (last) {
      const r = await saveAll();
      if (r) {
        onClose();
        // A brand-new one opens on its questions — in the page that opened this, when it takes them.
        if (!a) {
          if (onOpened) onOpened(r.id);
          else router.push(`/lms/courses/${courseId}/activities/${r.id}`);
        }
      }
      return;
    }
    // Only this step has to be right to move on — the rest is checked when it's saved.
    const e = check();
    const mine = Object.fromEntries(Object.entries(e).filter(([k]) => sectionOf(k) === step));
    if (Object.keys(mine).length) {
      setErr(mine);
      if (mine['plan.program.levels'] || mine['plan.program.questions']) setTab('program');
      else if (mine['plan.quiz.questions']) setTab('quiz');
      toast({ message: 'Fill this step in first', tone: 'error' });
      return;
    }
    setErr({});
    // Everything is in: write it, so the questions step has something to hang them on.
    if (!Object.keys(e).length) await save.mutateAsync().catch(() => null);
    goTo(STEP_ORDER[i + 1]!);
  };

  // Create & add questions (`createNow`): written as it opens, then opened on its questions as Save & finish does. Anything
  // that stops it leaves the form open, filled in, on the step to fix. Once only — React's dev double run included.
  const [creating, setCreating] = useState(!!(createNow && !a));
  const started = useRef(false);
  useEffect(() => {
    if (!creating || started.current) return;
    started.current = true;
    void saveAll().then((r) => {
      if (!r) return setCreating(false);
      onClose();
      if (onOpened) onOpened(r.id);
      else router.push(`/lms/courses/${courseId}/activities/${r.id}`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const status = save.isPending ? 'Saving…' : savedAt ? 'Saved just now' : made ? 'No changes saved yet' : 'Not saved yet';
  const chain = (() => {
    const node = detail.outline.find((n) => n.id === f.nodeId);
    const out: string[] = [detail.course.title];
    if (node) {
      const up: string[] = [];
      for (let n: typeof node | undefined = node; n; n = n.parentId ? detail.outline.find((x) => x.id === n!.parentId) : undefined) up.unshift(n.title);
      out.push(...up);
    }
    out.push(a ? `Edit ${word}` : `New ${what}`);
    return out;
  })();

  return (
    <div
      ref={shell}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label={a ? `Settings — ${a.title}` : `New ${what}`}
      {...panelProps}
      className="fixed inset-0 z-50 flex flex-col bg-sheet outline-none"
    >
      {creating && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-sheet">
          <span role="status" className="flex items-center gap-2 text-13 text-ink-3">
            <Spinner size={16} /> Creating…
          </span>
        </div>
      )}
      {/* ── Header ── */}
      <header className="relative z-10 flex shrink-0 items-center gap-3 border-b border-hairline bg-sheet px-4 py-2.5">
        <Button icon="arrowLeft" data-dialog-close onClick={onClose} size="sm">
          Back
        </Button>
        <nav aria-label={`Where this ${word} sits`} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto text-12 font-medium text-ink-3">
          <Icon name="home" size={13} className="shrink-0 text-ink-4" />
          {chain.map((c, n) => (
            <span key={`${c}-${n}`} className="flex shrink-0 items-center gap-1.5">
              {n > 0 && <Icon name="chevRight" size={11} className="text-ink-5" />}
              <span className={cx('max-w-[220px] truncate', n === chain.length - 1 && 'font-semibold text-accent-ink')} title={c}>
                {c}
              </span>
            </span>
          ))}
        </nav>
        <span className="flex shrink-0 items-center gap-1.5 text-115 text-ink-3">
          <span className={cx('h-1.5 w-1.5 rounded-full', save.isPending ? 'bg-warn' : savedAt ? 'bg-ok' : 'bg-neutral')} />
          {status}
        </span>
        {onPreview && (
          <Button size="sm" icon="eye" disabled={!questions.length} title={questions.length ? 'Look over its questions' : 'It has no questions yet'} onClick={onPreview}>
            Preview
          </Button>
        )}
      </header>

      {/* ── Steps · fields · overview ── */}
      <div className="grid min-h-0 flex-1 grid-cols-[286px_minmax(0,1fr)_408px] max-[1440px]:grid-cols-[264px_minmax(0,1fr)_368px] max-[1200px]:grid-cols-[248px_minmax(0,1fr)]">
        <nav aria-label={`${word} steps`} className="flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-hairline bg-wash p-3.5">
          <p className="px-2.5 pb-2 pt-1 text-11 font-semibold uppercase tracking-[.07em] text-ink-4">{a ? 'Settings' : 'Set it up'}</p>
          {STEP_ORDER.map((k, n) => {
            const s = STEPS[k];
            // An exercise that already exists was filled in before: every step says where it stands straight away,
            // rather than waiting to be opened once in this sitting.
            const reached = !!a || seen.has(k);
            const bad = liveIn(k).length > 0 && reached;
            const done = reached && liveIn(k).length === 0;
            const on = step === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => goTo(k)}
                aria-current={on ? 'step' : undefined}
                className={cx('flex items-start gap-3 rounded-10 px-2.5 py-2.5 text-left transition-colors', on ? 'bg-accent-wash' : 'hover:bg-navhover')}
              >
                <span
                  className={cx(
                    'mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-12 font-semibold',
                    bad ? 'bg-danger-wash text-danger' : done ? 'bg-accent text-white' : on ? 'bg-accent text-white' : 'bg-control text-ink-2',
                  )}
                >
                  {bad ? <Icon name="warn" size={14} /> : done && !on ? <Icon name="check" size={14} strokeWidth={3} /> : <Icon name={s.icon} size={14} />}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className={cx('text-14 font-semibold leading-snug', on ? 'text-accent-ink' : 'text-ink')}>
                    {n + 1}. {s.title}
                  </span>
                  <span className="truncate text-12 text-ink-4">{s.hint}</span>
                </span>
              </button>
            );
          })}
          <p className="mt-3 rounded-10 bg-sheet px-3 py-2.5 text-12 leading-relaxed text-ink-4">
            Steps can be filled in any order. Save writes what’s here; the overview lists anything still missing.
          </p>
        </nav>

        <main className="flex min-h-0 flex-col overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 px-7 py-6">
            <header className="flex flex-col gap-0.5 border-b border-line-soft pb-3">
              <h1 className="text-16 font-semibold tracking-[-.01em] text-ink">{STEPS[step].heading}</h1>
              <p className="text-125 text-ink-3">{STEPS[step].lead}</p>
            </header>

            {step === 'general' && (
              <>
                <div className="grid grid-cols-[160px_1fr] gap-3 max-[640px]:grid-cols-1">
                  <LabelBox label={`${nounCap} code`} hint={made ? 'Fixed — it can’t be changed' : 'Made automatically — unique in the course'}>
                    <span
                      className="num flex h-9 cursor-default select-all items-center gap-2 rounded-7 border border-control bg-subtle px-2.5 text-135 font-semibold text-ink-2"
                      title="Made automatically — it can’t be typed or changed"
                      aria-label={`${nounCap} code ${code ?? ''}`}
                    >
                      <Icon name="lock" size={13} className="shrink-0 text-ink-4" />
                      {code ?? '…'}
                    </span>
                  </LabelBox>
                  <Field label={`${nounCap} name`} required error={err.title}>
                    {(id) => (
                      <span className="flex items-center gap-2">
                        <Input id={id} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder={youDo ? 'Unit I test — arrays and sorting' : 'Exercise 3 — loops'} invalid={!!err.title} autoFocus={!a} className="min-w-0 flex-1" />
                        <SeqName n={seq} className="text-13 text-ink-3" />
                      </span>
                    )}
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
                  <Field label="Type" required help={CONTENT[f.content].hint} error={err.content}>
                    {(id) => (
                      <Select id={id} value={f.content} onChange={(e) => set('content', e.target.value as Content)}>
                        {types.map((c) => (
                          <option key={c} value={c}>
                            {CONTENT[c].long}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label="Difficulty" required error={err.level}>
                    {(id) => (
                      <Select id={id} value={f.level} onChange={(e) => set('level', e.target.value as Level)} invalid={!!err.level}>
                        <option value="">Pick one</option>
                        {(Object.keys(LEVEL) as Level[]).map((l) => (
                          <option key={l} value={l}>
                            {LEVEL[l]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </div>
                {/* The minutes sit beside the toggle, and are asked for only once the time limit is on. */}
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-start gap-3 max-[760px]:grid-cols-1">
                  <LabelBox
                    label="Time limit"
                    hint={f.timed ? (youDo ? 'A countdown while they answer' : 'How long it should take — shown to students') : 'No limit — they take as long as they need'}
                  >
                    <Segmented<'TIMED' | 'OPEN'>
                      label="Time limit"
                      value={f.timed ? 'TIMED' : 'OPEN'}
                      onChange={(v) => set('timed', v === 'TIMED')}
                      options={[
                        { value: 'TIMED', label: 'Timed' },
                        { value: 'OPEN', label: 'No limit' },
                      ]}
                    />
                  </LabelBox>
                  {f.timed && (
                    <Field label="Duration (minutes)" required help={youDo ? 'A countdown while they answer' : 'What students see as the time to allow'} error={err.timeLimit}>
                      {(id) => (
                        <Input id={id} type="number" min={1} max={600} value={f.timeLimit} onChange={(e) => set('timeLimit', e.target.value)} invalid={!!err.timeLimit} className="max-w-[200px]" />
                      )}
                    </Field>
                  )}
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-start gap-3 max-[760px]:grid-cols-1">
                  {youDo ? (
                    <LabelBox label="Test type" required hint={f.testType === 'FINAL' ? 'Counts towards the course marks' : 'Practice for the final — still marked'}>
                      <Segmented<TestType>
                        label="Test type"
                        value={f.testType}
                        onChange={(v) => set('testType', v)}
                        options={[
                          { value: 'MOCK', label: 'Mock test' },
                          { value: 'FINAL', label: 'Final test' },
                        ]}
                      />
                    </LabelBox>
                  ) : (
                    <LabelBox label="Grading" hint={f.graded ? 'Marked — counts in the marks book' : 'Practice — no marks, nothing to mark'}>
                      <Segmented<'GRADED' | 'PRACTICE'>
                        label="Grading"
                        value={f.graded ? 'GRADED' : 'PRACTICE'}
                        onChange={(v) => set('graded', v === 'GRADED')}
                        options={[
                          { value: 'GRADED', label: 'Graded' },
                          { value: 'PRACTICE', label: 'Practice (not graded)' },
                        ]}
                      />
                    </LabelBox>
                  )}
                  {graded &&
                    (combined ? (
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="MCQ marks" required error={err.quizMarks} help={total ? `${total} marks in all` : undefined}>
                          {(id) => <Input id={id} type="number" min={0} value={f.quizMarks} onChange={(e) => set('quizMarks', e.target.value)} invalid={!!err.quizMarks} />}
                        </Field>
                        <Field label="Programming marks" required error={err.programMarks}>
                          {(id) => <Input id={id} type="number" min={0} value={f.programMarks} onChange={(e) => set('programMarks', e.target.value)} invalid={!!err.programMarks} />}
                        </Field>
                      </div>
                    ) : (
                      <Field label="Total marks" required error={err.totalMarks} help="Its questions share them — as the question configuration says">
                        {(id) => <Input id={id} type="number" min={0} value={f.totalMarks} onChange={(e) => set('totalMarks', e.target.value)} invalid={!!err.totalMarks} className="max-w-[200px]" />}
                      </Field>
                    ))}
                </div>
                <Field
                  label="Skills"
                  optional
                  help={detail.course.languages?.length ? 'From the course’s test configuration — pick the ones this practises' : 'Pick what this practises'}
                >
                  {(id) => (
                    <MultiSelect
                      id={id}
                      size="lg"
                      label="Skills"
                      allLabel="No skills picked"
                      prefix="Skills"
                      icon="tag"
                      searchable
                      groups={skills.groups}
                      options={skills.opts}
                      value={f.skills}
                      onChange={(v) => set('skills', v)}
                      empty="No skills are set up for this course yet — add them in the course’s test configuration."
                      className="max-w-[460px]"
                    />
                  )}
                </Field>
                {err.nodeId && <p className="text-12 text-danger">{err.nodeId} — the item it was added to has gone. Close this and add it again from the syllabus.</p>}
                {detail.course.layout === 'GRID' && (
                  <Field label="Teaching element" optional help="From the course’s pedagogy — Learn, Practical, Practice …" error={err.element} className="max-w-[320px]">
                    {(id) => (
                      <Select id={id} value={f.element} onChange={(e) => set('element', e.target.value)}>
                        <option value="">None in particular</option>
                        {[...new Set([...elementNames(detail.course.pedagogy), ...(f.element ? [f.element] : [])])].map((el) => (
                          <option key={el} value={el}>
                            {el}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
                <Field label="Description" optional help="What it’s about and what to do — shown to students at the top" error={err.description}>
                  {(id) => (
                    <RichTextEditor
                      id={id}
                      aria-label="Description"
                      value={f.description}
                      onChange={(v) => set('description', v)}
                      placeholder="Practise loops and conditions with five short problems. Run your code before handing it in."
                      invalid={!!err.description}
                    />
                  )}
                </Field>
              </>
            )}

            {step === 'config' && (
              <>
                {/* The marks set in General, carried onto this step — this is what the questions here have to add up to. */}
                {graded &&
                  (() => {
                    const left = round2(total - allocated);
                    return (
                      <Notice tone={!total || left < 0 ? 'danger' : left === 0 ? 'ok' : 'warn'}>
                        <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>
                              Marks to hand out: <b className="num font-semibold">{total || '—'}</b>
                              {combined && total ? ` — MCQ ${partMarks('quiz')} · programming ${partMarks('program')}` : ''}
                            </span>
                            <button type="button" onClick={() => goTo('general')} className="font-medium underline underline-offset-2">
                              Change in General
                            </button>
                          </span>
                          <span className="num font-medium">
                            {!total
                              ? 'Give the total marks in General first'
                              : left === 0
                                ? `All ${total} handed out`
                                : left > 0
                                  ? `${round2(allocated)} handed out · ${left} still to go`
                                  : `${round2(allocated)} handed out · ${round2(-left)} too many`}
                          </span>
                        </span>
                      </Notice>
                    );
                  })()}
                {combined && (
                  <Segmented<'quiz' | 'program'>
                    label="Part"
                    value={tab}
                    onChange={setTab}
                    options={[
                      { value: 'quiz', label: `MCQ part${err['plan.quiz.questions'] ? ' •' : ''}` },
                      { value: 'program', label: `Programming part${err['plan.program.questions'] || err['plan.program.levels'] ? ' •' : ''}` },
                    ]}
                  />
                )}
                {parts
                  .filter((p) => !combined || p === tab)
                  .map((p) => (
                    <PartConfig key={p} part={p} f={f.parts[p]} set={(patch) => setPart(p, patch)} graded={graded} marks={partMarks(p)} err={err} />
                  ))}
                <div className="grid grid-cols-2 items-start gap-4 border-t border-line-soft pt-4 max-[760px]:grid-cols-1">
                  <LabelBox label="Question flow" hint={f.flow === 'CONTROLLED' ? 'One question at a time, in order — no going back' : 'Students answer in any order'}>
                    <Segmented<'FREE' | 'CONTROLLED'>
                      label="Question flow"
                      value={f.flow}
                      onChange={(v) => set('flow', v)}
                      options={[
                        { value: 'FREE', label: 'Free flow' },
                        { value: 'CONTROLLED', label: 'Controlled flow' },
                      ]}
                    />
                  </LabelBox>
                  <div className="flex flex-col gap-1">
                    <TickRow checked={f.allRequired} onChange={(v) => set('allRequired', v)} label="All questions required" hint="It can’t be handed in until every question is answered" />
                    {youDo ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <TickRow checked={f.limitTries} onChange={(v) => set('limitTries', v)} label="Limit tries" hint={f.limitTries ? 'Their best try counts' : 'As many tries as they like'} />
                        {f.limitTries && (
                          <Select aria-label="Tries allowed" value={f.attempts} onChange={(e) => set('attempts', e.target.value)} className="max-w-[120px]">
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                              <option key={n} value={n}>
                                {n} {n === 1 ? 'try' : 'tries'}
                              </option>
                            ))}
                          </Select>
                        )}
                      </div>
                    ) : (
                      <TickRow checked={f.answerFile} onChange={(v) => set('answerFile', v)} label="Students may also upload a file" hint="Up to 10 MB — a document, code, a photo of written work" />
                    )}
                  </div>
                </div>
              </>
            )}

            {step === 'questions' && (
              <ExerciseQuestions
                noun={word}
                picked={f.sources}
                onPicked={(v) => set('sources', v)}
                error={err.sources}
                onManage={
                  made
                    ? async () => {
                        // Nothing typed here is lost on the way out — it's written first.
                        const r = await saveAll();
                        if (!r) return;
                        onClose();
                        if (onOpened) onOpened(r.id);
                        else router.push(`/lms/courses/${courseId}/activities/${r.id}`);
                      }
                    : null
                }
              />
            )}

            {step === 'availability' && (
              <>
                <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
                  <Field label="Start date & time" required help="Students see its questions from then" error={err.opensAt}>
                    {(id) => <Input id={id} type="datetime-local" value={f.opensAt} onChange={(e) => set('opensAt', e.target.value)} invalid={!!err.opensAt} />}
                  </Field>
                  <Field
                    label="End date & time"
                    required
                    help={f.opensAt ? `After ${after(f.opensAt)} — it closes then unless late answers are taken` : 'Due — after it, it closes unless late answers are taken'}
                    error={err.dueAt}
                  >
                    {(id) => (
                      <Input id={id} type="datetime-local" min={f.opensAt || undefined} value={f.dueAt} onChange={(e) => set('dueAt', e.target.value)} invalid={!!err.dueAt} />
                    )}
                  </Field>
                </div>
                <div className="grid grid-cols-2 items-start gap-3 max-[640px]:grid-cols-1">
                  <div className="flex flex-col gap-2">
                    <TickRow checked={f.allowLate} onChange={(v) => set('allowLate', v)} label="Take late answers" hint="After the end time — they’re marked late" />
                    {f.allowLate && (
                      <Field
                        label="Cut-off date & time"
                        optional
                        help={f.dueAt ? `After ${after(f.dueAt)} — no answers past it; empty: late answers any time` : 'No answers after it — empty: late answers any time'}
                        error={err.cutOffAt}
                        className="pl-8"
                      >
                        {(id) => (
                          <Input
                            id={id}
                            type="datetime-local"
                            min={f.dueAt || undefined}
                            value={f.cutOffAt}
                            onChange={(e) => set('cutOffAt', e.target.value)}
                            invalid={!!err.cutOffAt}
                          />
                        )}
                      </Field>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <TickRow checked={f.gradeByOn} onChange={(v) => set('gradeByOn', v)} label="Mark by a date" hint="Shown to its graders" />
                    {f.gradeByOn && (
                      <Field
                        label="Mark by"
                        required
                        help={lastIn ? `On or after ${after(lastIn)} — once the last answers are in` : 'After the end — once the last answers are in'}
                        error={err.gradeBy}
                        className="pl-8"
                      >
                        {(id) => (
                          <Input id={id} type="datetime-local" min={lastIn || undefined} value={f.gradeBy} onChange={(e) => set('gradeBy', e.target.value)} invalid={!!err.gradeBy} />
                        )}
                      </Field>
                    )}
                  </div>
                </div>
                <Field label="Students see marks and right answers" error={err.showResults} className="max-w-[460px]">
                  {(id) => (
                    <Select id={id} value={f.showResults} onChange={(e) => set('showResults', e.target.value as typeof f.showResults)}>
                      <option value="AFTER_MARKING">Once marked (straight away when marked automatically)</option>
                      <option value="AFTER_DUE">After the end time</option>
                    </Select>
                  )}
                </Field>
              </>
            )}

            {step === 'security' && secure && (
              <>
                <p className="text-12 text-ink-3">
                  While a student answers — in their browser. A determined student can get round these, so each hand-in also records what was seen (pages left, copy tries, full-screen exits).
                </p>
                <div className="grid grid-cols-3 items-start gap-3 max-[860px]:grid-cols-1">
                  <div className="flex flex-col gap-1 rounded-10 border border-line-soft p-3">
                    <SecurityGroup title="Lockdown" hint="Keeps them on the page while they answer" />
                    <TickRow checked={f.security.tabSwitch} onChange={(v) => setSecurity({ tabSwitch: v })} label="Limit tab switching" hint="Leaving the page is counted and warned" />
                    {f.security.tabSwitch && (
                      <div className="flex items-center gap-2 pl-8 text-12 text-ink-2">
                        Allow up to
                        <Select aria-label="Tab switches allowed" value={String(f.security.tabLimit)} onChange={(e) => setSecurity({ tabLimit: Number(e.target.value) })} className="h-8 max-w-[80px]">
                          {[0, 1, 2, 3, 4, 5, 10].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </Select>
                        — then it’s handed in
                      </div>
                    )}
                    <TickRow checked={f.security.copyPaste} onChange={(v) => setSecurity({ copyPaste: v })} label="Block copy and paste" />
                    <TickRow checked={f.security.leaveWarning} onChange={(v) => setSecurity({ leaveWarning: v })} label="Warn before leaving the page" hint="Closing, reloading or going back asks first" />
                  </div>
                  <div className="flex flex-col gap-1 rounded-10 border border-line-soft p-3">
                    <SecurityGroup title="Timing" hint="What happens as the time runs out" />
                    <TickRow
                      checked={f.security.autoSubmit}
                      onChange={(v) => setSecurity({ autoSubmit: v })}
                      label="Hand in automatically when time is up"
                      hint={f.timed && Number(f.timeLimit) > 0 ? `After its ${f.timeLimit} minute${f.timeLimit === '1' ? '' : 's'}` : 'Turn the time limit on in General'}
                    />
                    {err['security.autoSubmit'] && <span className="pl-8 text-12 text-danger">{err['security.autoSubmit']}</span>}
                    <div className="flex items-center gap-2 px-2 pt-1 text-12 text-ink-2">
                      Warn before time is up
                      <Select aria-label="Warn before time is up" value={String(f.security.warnAt)} onChange={(e) => setSecurity({ warnAt: Number(e.target.value) })} className="h-8 max-w-[130px]">
                        <option value="0">No warning</option>
                        {[1, 2, 5, 10].map((n) => (
                          <option key={n} value={n}>
                            {n} min before
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 rounded-10 border border-line-soft p-3">
                    <SecurityGroup title="Restrictions" hint="Blocks the usual ways round it" />
                    <TickRow checked={f.security.fullscreen} onChange={(v) => setSecurity({ fullscreen: v })} label="Full screen" hint="Starts in full screen; leaving it is counted" />
                    <TickRow checked={f.security.devTools} onChange={(v) => setSecurity({ devTools: v })} label="Block developer tools" hint="F12 and the inspect keys" />
                    <TickRow checked={f.security.rightClick} onChange={(v) => setSecurity({ rightClick: v })} label="Block right click" />
                    <TickRow checked={f.security.printing} onChange={(v) => setSecurity({ printing: v })} label="Block printing" />
                  </div>
                </div>
              </>
            )}

            {step === 'notify' && (
              <>
                <p className="text-12 text-ink-3">Each switch picks who hears about it, and where the notice goes.</p>
                {graded && (
                  <section className="flex flex-col gap-2.5">
                    <h2 className="border-b border-line-soft pb-1.5 text-12 font-semibold uppercase tracking-[.04em] text-ink-3">Graders</h2>
                    <NotifyRow
                      label="Notify graders about hand-ins"
                      hint="Graders hear about it as soon as a student hands in."
                      on={f.notify.graders}
                      onChange={(v) => set('notify', { ...f.notify, graders: v })}
                      via={f.notify.via.graders}
                      onVia={(v) => set('notify', { ...f.notify, via: { ...f.notify.via, graders: v } })}
                    />
                    <NotifyRow
                      label="Notify graders about late hand-ins"
                      hint="Graders hear about anything handed in after the end time."
                      on={f.notify.gradersLate}
                      onChange={(v) => set('notify', { ...f.notify, gradersLate: v })}
                      via={f.notify.via.gradersLate}
                      onVia={(v) => set('notify', { ...f.notify, via: { ...f.notify.via, gradersLate: v } })}
                    />
                  </section>
                )}
                <section className="flex flex-col gap-2.5">
                  <h2 className="border-b border-line-soft pb-1.5 text-12 font-semibold uppercase tracking-[.04em] text-ink-3">Students</h2>
                  <NotifyRow
                    label="Notify students"
                    hint={`Students hear about it once the ${word} is published and open to them.`}
                    on={f.notify.students}
                    onChange={(v) => set('notify', { ...f.notify, students: v })}
                    via={f.notify.via.students}
                    onVia={(v) => set('notify', { ...f.notify, via: { ...f.notify.via, students: v } })}
                  />
                </section>
              </>
            )}

            {step === 'grade' && graded && (
              <>
                <div className="grid grid-cols-3 items-start gap-3 max-[760px]:grid-cols-1">
                  <LabelBox label="Total mark">
                    <span className="num flex h-9 items-center rounded-7 bg-subtle px-2.5 text-135 text-ink-2">{total || '—'}</span>
                  </LabelBox>
                  {combined && f.separate ? (
                    <>
                      <Field label="MCQ mark to pass" optional error={err['grading.quizPass']}>
                        {(id) => <Input id={id} type="number" min={0} value={f.quizPass} onChange={(e) => set('quizPass', e.target.value)} placeholder={`Out of ${f.quizMarks || '—'}`} />}
                      </Field>
                      <Field label="Programming mark to pass" optional error={err['grading.programPass']}>
                        {(id) => <Input id={id} type="number" min={0} value={f.programPass} onChange={(e) => set('programPass', e.target.value)} placeholder={`Out of ${f.programMarks || '—'}`} />}
                      </Field>
                    </>
                  ) : (
                    <Field label="Mark to pass" optional error={err['grading.pass']}>
                      {(id) => <Input id={id} type="number" min={0} value={f.pass} onChange={(e) => set('pass', e.target.value)} placeholder={`Out of ${total || '—'}`} />}
                    </Field>
                  )}
                </div>
                {combined && <TickRow checked={f.separate} onChange={(v) => set('separate', v)} label="Separate pass marks for the MCQ and programming parts" />}
                <div className="flex flex-col gap-2 rounded-10 bg-subtle p-3">
                  <TickRow checked={f.bandsOn} onChange={(v) => set('bandsOn', v)} label="Grade bands" hint="Labelled ranges of the total, in % — shown with each student’s marks" />
                  {f.bandsOn && (
                    <div className="flex flex-col gap-2 pl-8">
                      <div className="grid grid-cols-[1fr_90px_90px_32px] gap-2 text-12 font-medium text-ink-3">
                        <span>Grade</span>
                        <span>From %</span>
                        <span>To %</span>
                        <span />
                      </div>
                      {f.bands.map((b, n) => (
                        <div key={n} className="grid grid-cols-[1fr_90px_90px_32px] items-start gap-2">
                          <Input
                            aria-label={`Grade ${n + 1} name`}
                            value={b.label}
                            onChange={(e) =>
                              set(
                                'bands',
                                f.bands.map((x, j) => (j === n ? { ...x, label: e.target.value } : x)),
                              )
                            }
                            invalid={!!err[`grading.bands.${n}.label`]}
                          />
                          <Input
                            aria-label={`Grade ${n + 1} from`}
                            type="number"
                            min={0}
                            max={100}
                            value={b.from}
                            onChange={(e) =>
                              set(
                                'bands',
                                f.bands.map((x, j) => (j === n ? { ...x, from: e.target.value } : x)),
                              )
                            }
                          />
                          <Input
                            aria-label={`Grade ${n + 1} to`}
                            type="number"
                            min={0}
                            max={100}
                            value={b.to}
                            onChange={(e) =>
                              set(
                                'bands',
                                f.bands.map((x, j) => (j === n ? { ...x, to: e.target.value } : x)),
                              )
                            }
                            invalid={!!err[`grading.bands.${n}.to`]}
                          />
                          <button
                            type="button"
                            aria-label={`Remove grade ${n + 1}`}
                            onClick={() =>
                              set(
                                'bands',
                                f.bands.filter((_, j) => j !== n),
                              )
                            }
                            className="inline-flex h-9 w-8 items-center justify-center rounded-7 text-ink-4 hover:bg-white hover:text-danger"
                          >
                            <Icon name="x" size={13} />
                          </button>
                        </div>
                      ))}
                      {f.bands.length < 10 && (
                        <button
                          type="button"
                          onClick={() => set('bands', [...f.bands, { label: '', from: f.bands.at(-1)?.to ?? '0', to: '100' }])}
                          className="inline-flex items-center gap-1.5 self-start text-12 font-medium text-link hover:underline"
                        >
                          <Icon name="plus" size={12} /> Add a grade band
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <TickRow checked={f.anonymous} onChange={(v) => set('anonymous', v)} label="Anonymous marking" hint="Graders see “Student 7F3A” instead of names while they mark" />
              </>
            )}
          </div>
        </main>

        <div className="min-h-0 max-[1200px]:hidden">
          <ExerciseOverview d={overview} onIssue={(s) => goTo(s as StepKey)} />
        </div>
      </div>

      {/* ── Footer ── */}
      {/* Three bands: what's still needed on the left, the buttons in the middle, when it was made on the right — under the overview. */}
      <footer className="relative z-10 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-t border-hairline bg-sheet px-4 py-2.5 max-[1200px]:flex max-[1200px]:flex-wrap max-[1200px]:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-12 text-ink-3">
          <span className="shrink-0">Fields marked * are needed.</span>
          {Object.keys(err).length > 0 && <span className="shrink-0 font-medium text-danger">Fix the fields marked in red</span>}
        </div>
        <div className="flex shrink-0 items-center justify-center gap-2.5">
          <span className="whitespace-nowrap text-12 text-ink-4">
            Step {i + 1} of {STEP_ORDER.length} · {STEPS[step].title}
          </span>
          <Button data-dialog-close onClick={onClose}>
            Cancel
          </Button>
          {!first && (
            <Button icon="arrowLeft" onClick={() => goTo(STEP_ORDER[i - 1]!)}>
              Back
            </Button>
          )}
          <Button icon="check" loading={save.isPending} onClick={() => void saveAll()}>
            Save
          </Button>
          <Button variant="primary" iconRight={last ? undefined : 'chevRight'} icon={last ? 'check' : undefined} loading={save.isPending} onClick={() => void next()}>
            {last ? 'Save & finish' : 'Save & continue'}
          </Button>
        </div>
        {/* The stamp sits under the overview's title; the footer only carries it while that panel is hidden. */}
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-12 text-ink-3 max-[1200px]:justify-start">
          <span className="contents min-[1201px]:hidden">
            <FormStamp entity={made ? { type: 'lms_activity', id: made.id } : null} />
          </span>
        </div>
      </footer>
    </div>
  );
}

/** A heading over one set of the exam settings — Lockdown, Timing, Restrictions. */
function SecurityGroup({ title, hint }: { title: string; hint: string }) {
  return (
    <span className="flex flex-col px-2 pb-1">
      <span className="text-125 font-semibold text-ink">{title}</span>
      <span className="text-12 text-ink-3">{hint}</span>
    </span>
  );
}

/** One notification: whether it's sent at all, and the channels it goes out on. */
function NotifyRow({
  label,
  hint,
  on,
  onChange,
  via,
  onVia,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange: (v: boolean) => void;
  via: NotifyVia;
  onVia: (v: NotifyVia) => void;
}) {
  const channels: Array<{ key: keyof NotifyVia; label: string; icon: IconName }> = [
    { key: 'dashboard', label: 'Dashboard', icon: 'home' },
    { key: 'email', label: 'Email', icon: 'mail' },
  ];
  return (
    <div className="flex flex-col gap-2.5 rounded-10 border border-line-soft p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="text-13 font-medium text-ink">{label}</span>
        <span className="flex items-center gap-2.5">
          <Toggle checked={on} onChange={onChange} label={label} />
          <span className={cx('text-13 font-medium', on ? 'text-accent-ink' : 'text-ink-4')}>{on ? 'On' : 'Off'}</span>
        </span>
      </div>
      {on && (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-8 bg-subtle px-3 py-2.5">
            <span className="text-125 font-semibold text-ink-2">Notify via</span>
            {channels.map((c) => (
              <span key={c.key} className="flex items-center gap-2">
                <Checkbox checked={via[c.key]} onChange={(v) => onVia({ ...via, [c.key]: v })} label={`${label} — ${c.label.toLowerCase()}`} />
                <button type="button" onClick={() => onVia({ ...via, [c.key]: !via[c.key] })} className="flex cursor-pointer items-center gap-1.5 text-13 text-ink">
                  <Icon name={c.icon} size={14} className="text-ink-4" />
                  {c.label}
                </button>
              </span>
            ))}
          </div>
          <span className="text-12 text-ink-3">{via.dashboard || via.email ? hint : 'Pick at least one way to tell them, or turn this off.'}</span>
        </>
      )}
    </div>
  );
}

/** One part's questions: how many, and how their marks are shared. */
function PartConfig({ part, f, set, graded, marks, err }: { part: Part; f: PartForm; set: (patch: Partial<PartForm>) => void; graded: boolean; marks: number; err: Record<string, string> }) {
  const qErr = err[`plan.${part}.questions`];
  const lErr = err[`plan.${part}.levels`];
  const n = Number(f.questions) || 0;
  const t = levelTotals(f);
  // Level based: a level is used only once it's ticked — its numbers can't be typed until then, and unticking clears
  // them. Untouched levels follow the numbers already saved, so reopening an exercise brings its levels back ticked.
  const [picked, setPicked] = useState<Partial<Record<Difficulty, boolean>>>({});
  const levelOn = (d: Difficulty) => picked[d] ?? (f.levels[d].count !== '' || f.levels[d].marks !== '');
  const pickLevel = (d: Difficulty, on: boolean) => {
    setPicked((p) => ({ ...p, [d]: on }));
    if (!on) set({ levels: { ...f.levels, [d]: { count: '', marks: '' } } });
  };
  const anyLevel = DIFFS.some((d) => levelOn(d));
  const title = part === 'quiz' ? 'MCQ configuration' : part === 'program' ? 'Programming configuration' : 'Other configuration';
  const hint = part === 'quiz' ? 'Choices, true / false, short and long answers' : part === 'program' ? 'Coding problems with test cases' : 'Written answers and file uploads';
  return (
    <div className="flex flex-col gap-3 rounded-10 border border-line-soft p-3.5">
      <div className="flex flex-col">
        <span className="text-13 font-semibold text-ink">{title}</span>
        <span className="text-12 text-ink-3">{hint}</span>
      </div>
      {part === 'quiz' ? (
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          {graded && (
            <LabelBox className="shrink-0" label="Scoring type" required hint={f.scoring === 'EQUAL' ? 'The marks are shared equally' : 'You give each question its marks'}>
              <Segmented<PartForm['scoring']>
                label="Scoring type"
                value={f.scoring}
                onChange={(v) => set({ scoring: v })}
                options={[
                  { value: 'EQUAL', label: 'Equal distribution' },
                  { value: 'QUESTION', label: 'Question specific' },
                ]}
              />
            </LabelBox>
          )}
          <Field label="Total questions" required error={qErr} className="w-[140px] shrink-0">
            {(id) => <Input id={id} type="number" min={1} max={100} value={f.questions} onChange={(e) => set({ questions: e.target.value })} invalid={!!qErr} />}
          </Field>
          {graded && f.scoring === 'EQUAL' && (
            <LabelBox className="w-[140px] shrink-0" label="Marks per question">
              <span className="num flex h-9 items-center rounded-7 bg-subtle px-2.5 text-135 text-ink-2">{n && marks ? round2(marks / n) : '—'}</span>
            </LabelBox>
          )}
        </div>
      ) : (
        <>
          <LabelBox
            label="Configuration"
            required
            hint={f.strategy === 'GENERAL' ? 'A number of questions sharing the marks equally' : 'So many easy, medium and hard questions — each level with its own marks'}
          >
            <Segmented<PartForm['strategy']>
              label="Configuration"
              value={f.strategy}
              onChange={(v) => set({ strategy: v })}
              options={[
                { value: 'GENERAL', label: 'General' },
                { value: 'LEVEL', label: 'Level based' },
              ]}
            />
          </LabelBox>
          {f.strategy === 'GENERAL' ? (
            <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
              {graded && (
                <LabelBox className="shrink-0" label="Scoring type" required hint={f.scoring === 'EQUAL' ? 'The marks are shared equally' : 'You give each question its marks'}>
                  <Segmented<PartForm['scoring']>
                    label="Scoring type"
                    value={f.scoring}
                    onChange={(v) => set({ scoring: v })}
                    options={[
                      { value: 'EQUAL', label: 'Equal distribution' },
                      { value: 'QUESTION', label: 'Question specific' },
                    ]}
                  />
                </LabelBox>
              )}
              <Field label="Total questions" required error={qErr} className="w-[140px] shrink-0">
                {(id) => <Input id={id} type="number" min={1} max={100} value={f.questions} onChange={(e) => set({ questions: e.target.value })} invalid={!!qErr} />}
              </Field>
              {graded && f.scoring === 'EQUAL' && (
                <LabelBox className="w-[140px] shrink-0" label="Marks per question">
                  <span className="num flex h-9 items-center rounded-7 bg-subtle px-2.5 text-135 text-ink-2">{n && marks ? round2(marks / n) : '—'}</span>
                </LabelBox>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="overflow-x-auto rounded-8 border border-line-soft">
                <table className="w-full min-w-[460px] text-13">
                  <thead>
                    <tr className="bg-subtle text-left text-12 text-ink-3">
                      <th className="px-3 py-2 font-medium">Level</th>
                      <th className="px-3 py-2 font-medium">Questions</th>
                      {graded && <th className="px-3 py-2 font-medium">Marks each</th>}
                      {graded && <th className="px-3 py-2 text-right font-medium">Marks</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {DIFFS.map((d) => {
                      const c = Number(f.levels[d].count) || 0;
                      const m = Number(f.levels[d].marks) || 0;
                      const on = levelOn(d);
                      return (
                        <tr key={d} className="border-t border-line-soft">
                          <td className="px-3 py-2">
                            <span className="flex items-center gap-2">
                              <Checkbox checked={on} onChange={(v) => pickLevel(d, v)} label={`Use ${DIFFICULTY[d].toLowerCase()} questions`} />
                              <button type="button" onClick={() => pickLevel(d, !on)} className={cx('cursor-pointer font-medium', on ? 'text-ink' : 'text-ink-3')}>
                                {DIFFICULTY[d]}
                              </button>
                            </span>
                          </td>
                          <td className="px-3 py-1.5">
                            <Input
                              aria-label={`${DIFFICULTY[d]} questions`}
                              type="number"
                              min={0}
                              max={100}
                              disabled={!on}
                              title={on ? undefined : `Tick ${DIFFICULTY[d].toLowerCase()} to set its questions`}
                              value={f.levels[d].count}
                              onChange={(e) => set({ levels: { ...f.levels, [d]: { ...f.levels[d], count: e.target.value } } })}
                              className="max-w-[110px] disabled:cursor-not-allowed"
                            />
                          </td>
                          {graded && (
                            <td className="px-3 py-1.5">
                              <Input
                                aria-label={`${DIFFICULTY[d]} marks each`}
                                type="number"
                                min={0}
                                disabled={!on}
                                title={on ? undefined : `Tick ${DIFFICULTY[d].toLowerCase()} to set its marks`}
                                value={f.levels[d].marks}
                                onChange={(e) => set({ levels: { ...f.levels, [d]: { ...f.levels[d], marks: e.target.value } } })}
                                className="max-w-[110px] disabled:cursor-not-allowed"
                              />
                            </td>
                          )}
                          {graded && <td className={cx('num px-3 py-2 text-right', on ? 'text-ink-2' : 'text-ink-4')}>{on ? round2(c * m) : '—'}</td>}
                        </tr>
                      );
                    })}
                    <tr className="border-t border-line bg-subtle font-medium">
                      <td className="px-3 py-2 text-ink">Total</td>
                      <td className="num px-3 py-2 text-ink">{t.count} questions</td>
                      {graded && <td />}
                      {graded && (
                        <td className={cx('num px-3 py-2 text-right', marks && round2(t.marks) !== round2(marks) ? 'text-danger' : 'text-ink')}>
                          {round2(t.marks)} of {marks || '—'}
                        </td>
                      )}
                    </tr>
                  </tbody>
                </table>
              </div>
              {lErr ? (
                <span data-invalid="true" tabIndex={-1} className="text-12 text-danger">
                  {lErr}
                </span>
              ) : (
                <span className="text-12 text-ink-3">{anyLevel ? 'Untick a level to leave it out.' : 'Tick a level to set how many questions it has and what each is worth.'}</span>
              )}
            </div>
          )}
          {part === 'program' && graded && (
            // Execution type, as LMS 10-5-2026 names it: Manual (the teacher marks) or Automation (every test case run on the
            // server when it's submitted, hidden ones too; its marks are the share passed).
            <LabelBox
              label="Execution type"
              hint={
                f.evaluation === 'TESTS'
                  ? 'Every test case runs on the server when it’s submitted — marks are the share passed (when the code runner is off, the teacher marks it)'
                  : 'The teacher marks each program, with the tests passed as a guide'
              }
            >
              <Segmented<PartForm['evaluation']>
                label="Execution type"
                value={f.evaluation}
                onChange={(v) => set({ evaluation: v })}
                options={[
                  { value: 'MANUAL', label: 'Manual' },
                  { value: 'TESTS', label: 'Automation' },
                ]}
              />
            </LabelBox>
          )}
          {part === 'program' && graded && (
            <LabelBox label="Live compiler" hint={f.liveCompiler ? 'Live console is on — they can run the program and type to it while they write it' : 'Live console is off — they write the program and hand it in without running it'}>
              <span className="flex items-center gap-2.5">
                <Toggle checked={f.liveCompiler} onChange={(v) => set({ liveCompiler: v })} label="Live compiler" />
                <span className="text-13 font-medium text-ink-2">{f.liveCompiler ? 'On' : 'Off'}</span>
              </span>
            </LabelBox>
          )}
        </>
      )}
    </div>
  );
}
