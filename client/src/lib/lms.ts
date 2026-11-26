/** LMS — shared types, words and hooks (Server: src/modules/lms). */
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { Language, TestCase } from './coderun';
import { NAMED_COURSE_PLACES } from './features';
import { fmt } from './format';

export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type CourseRole = 'TEACHER' | 'EDITOR' | 'ASSISTANT' | 'STUDENT';
export type Phase = 'WE_DO' | 'YOU_DO';
export type ActivityKind = 'ASSIGNMENT' | 'ASSESSMENT';
/** "Assessment 2", "Practice 3" — an exercise's number in its course (server exerciseNumbers); null when not numbered. */
export const seqName = (x: { seq?: string | null }) => x.seq || null;
/** "Unit I test (Assessment 2)", "Loops (Practice 3)" — its name with its number, where it's written as plain text (options, titles). */
export const withSeq = (x: { title: string; seq?: string | null }) => (x.seq ? `${x.title} (${x.seq})` : x.title);
/** What an activity's questions are: quiz questions, programs (code), or both. */
export type Content = 'QUIZ' | 'PROGRAM' | 'COMBINED' | 'OTHER';
export type Level = 'BEGINNER' | 'INTERMEDIATE' | 'EXPERT';
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type TestType = 'MOCK' | 'FINAL';
export type Part = 'quiz' | 'program' | 'other';
/** One part of an exercise's plan (question configuration) — see server plan.ts. */
export type PartPlan = {
  scoring: 'EQUAL' | 'QUESTION';
  strategy: 'GENERAL' | 'LEVEL';
  questions: number;
  levels: Record<Difficulty, { count: number; marks: number }> | null;
  evaluation: 'MANUAL' | 'TESTS';
  /** The student gets the live console (Run) while they write the program. */
  liveCompiler: boolean;
};
/** Where an exercise's questions come from — one source, or several combined. */
export type SourceKey = 'manual' | 'ai' | 'platform';
export type Plan = {
  quiz: PartPlan | null;
  program: PartPlan | null;
  other: PartPlan | null;
  flow: 'FREE' | 'CONTROLLED';
  allRequired: boolean;
  sources: SourceKey[];
};
export type Grading = { pass: number | null; separate: boolean; quizPass: number | null; programPass: number | null; bands: Array<{ label: string; from: number; to: number }>; anonymous: boolean };
/** Where one notice goes: the dashboard (the bell and the inbox) and / or email. */
export type NotifyVia = { dashboard: boolean; email: boolean };
export type Notify = {
  students: boolean;
  graders: boolean;
  gradersLate: boolean;
  /** Each switch picks its own channels. */
  via: { students: NotifyVia; graders: NotifyVia; gradersLate: NotifyVia };
};
/** While a student answers — see server plan.ts (best effort, in the browser). */
export type Security = {
  tabSwitch: boolean;
  tabLimit: number;
  copyPaste: boolean;
  leaveWarning: boolean;
  autoSubmit: boolean;
  warnAt: number;
  fullscreen: boolean;
  devTools: boolean;
  rightClick: boolean;
  printing: boolean;
};
export const NO_SECURITY: Security = { tabSwitch: false, tabLimit: 3, copyPaste: false, leaveWarning: false, autoSubmit: false, warnAt: 0, fullscreen: false, devTools: false, rightClick: false, printing: false };
/** What a hand-in's browser saw under those rules. */
export type Proctor = { tabSwitches: number; copyBlocked: number; fullscreenExits: number; forced?: 'TIME' | 'TABS' | null };
export const secured = (s: Security) => s.tabSwitch || s.copyPaste || s.leaveWarning || s.autoSubmit || s.fullscreen || s.devTools || s.rightClick || s.printing;
/** DRAFT → PUBLISHED (active) ⇄ INACTIVE (switched off — students don't see it) · CLOSED (no more answers). */
export type ActivityStatus = 'DRAFT' | 'PUBLISHED' | 'INACTIVE' | 'CLOSED';
export type QuestionType = 'SINGLE' | 'MULTIPLE' | 'DROPDOWN' | 'TRUE_FALSE' | 'SHORT' | 'LONG' | 'NUMERIC' | 'MATCHING' | 'ORDERING' | 'CODE' | 'FILE';
/** A program question: its language, starter code and test cases (stdin → expected stdout). */
/** Sample tests are shown as examples; hidden ones run but aren't shown (they still reach the browser, which runs them). */
export type CodeTest = TestCase & { sample?: boolean; hidden?: boolean; /** Why this case is here — shown with a sample. */ note?: string };
import type { FnContract } from './codefn';
export type { FnContract, FnParam, FnType } from './codefn';
export type CodeConfig = {
  language: Language;
  starter: string;
  tests: CodeTest[];
  title?: string;
  /** An example of the input and output, shown to students — never run or marked. */
  sampleInput?: string;
  sampleOutput?: string;
  /** How students' code is run: they fill in a function, or they get the whole file. */
  mode?: 'function' | 'starter' | null;
  /** Function based: the contract the starter is generated from (lib/codefn.ts). */
  fn?: FnContract | null;
  constraints?: string[];
  /** Students see the ones with `show`. */
  hints?: Array<{ text: string; show: boolean }>;
  /** The teacher's (never sent to students). */
  solution?: string;
  link?: string;
};
export type FileKind = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'image' | 'zip' | 'txt' | 'mp4';
export type FileRule = { multiple: boolean; maxFiles: number; maxMB: number; types: FileKind[] };
export const FILE_KIND: Record<FileKind, { label: string; accept: string }> = {
  pdf: { label: 'PDF', accept: '.pdf' },
  docx: { label: 'Word', accept: '.doc,.docx' },
  xlsx: { label: 'Excel / CSV', accept: '.xls,.xlsx,.csv' },
  pptx: { label: 'PowerPoint', accept: '.ppt,.pptx' },
  image: { label: 'Image', accept: '.png,.jpg,.jpeg,.gif,.webp' },
  zip: { label: 'ZIP', accept: '.zip,.rar,.7z' },
  txt: { label: 'Text', accept: '.txt,.md' },
  mp4: { label: 'Video', accept: '.mp4,.mov,.webm' },
};
export type QuestionImage = { url: string | null; name: string | null; align: 'left' | 'center' | 'right'; size: number };
export type Cap = 'outline' | 'resources' | 'activities' | 'grade' | 'enrol';

/** GET /lms/me — page-level flags (one course's come with it, as `can`). */
export type LmsMe = {
  courses: boolean;
  createCourses: boolean;
  allCourses: boolean;
  grading: boolean;
  /** LMS → Question bank (lib/lmsBank.ts): seeing it, and which of its buttons they get. */
  bank: boolean;
  createBank: boolean;
  editBank: boolean;
  deleteBank: boolean;
  /** LMS → Reports: the college's courses read across (components/lms/Reports.tsx). */
  reports: boolean;
  settings: boolean;
  editSettings: boolean;
  people: boolean;
  teaching: number;
  learning: number;
  student: boolean;
};
export const useLmsMe = () => useQuery({ queryKey: ['lms', 'me'], queryFn: () => api.get<LmsMe>('/lms/me'), staleTime: 30_000 });

/**
 * How a course runs: the structure grid (planned with the pedagogy's teaching elements and hours), a plain tree of
 * modules and topics, or tabs: the outline in a sidebar, and each item's tabs shown on the page. Only the grid plans
 * with elements and hours.
 */
export type CourseLayout = 'GRID' | 'TREE' | 'TABS';
/**
 * The college's curriculum (LMS → Settings): how its courses run unless one says otherwise. A course that follows it
 * takes its layout, hierarchy levels and teaching elements from here, and is written over again when it changes.
 */
export type Curriculum = { layout: 'GRID' | 'TABS'; levelNames: string[]; elements: string[]; steps: CurriculumStep[]; programOutcomes: string[]; categories: string[] };
/**
 * One step of a college's curriculum. The college keeps the steps it uses, names them its own way and orders them; a
 * course on the curriculum is set up through exactly those. Keep in step with the server (setup.ts STEP_KINDS).
 */
export const STEP_KINDS = ['details', 'objectives', 'units', 'outcomes', 'books', 'mapping'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export type CurriculumStep = { key: string; kind: StepKind; label: string; on: boolean; count: number };
export const STEP: Record<StepKind, { label: string; hint: string; counts?: string }> = {
  details: { label: 'Course details', hint: 'Its category, its L–T–P–C and the regulation it is under' },
  objectives: { label: 'Course objectives', hint: 'What the course sets out to do, a line each' },
  units: { label: 'Units', hint: 'The syllabus proper — a title, its topics and its periods', counts: 'units' },
  outcomes: { label: 'Course outcomes', hint: 'What a student can do at the end — CO1, CO2 …', counts: 'outcomes' },
  books: { label: 'Text books and references', hint: 'What it is taught and read from' },
  mapping: { label: 'CO–PO mapping', hint: 'Each outcome against the programme outcomes, as a matrix' },
};
/** One course's syllabus, as its curriculum's steps ask for it. */
export type SyllabusUnit = { title: string; topics: string; periods: number };
export type Syllabus = {
  category: string;
  regulation: string;
  ltpc: { l: number; t: number; p: number; c: number };
  objectives: string[];
  units: SyllabusUnit[];
  outcomes: string[];
  books: { text: string[]; refs: string[] };
  mapping: Record<string, Record<string, number>>;
};
export const EMPTY_SYLLABUS: Syllabus = { category: '', regulation: '', ltpc: { l: 0, t: 0, p: 0, c: 0 }, objectives: [], units: [], outcomes: [], books: { text: [], refs: [] }, mapping: {} };
/** How a course's shape is decided in its form: its own, or the college's curriculum. */
export const curriculumSummary = (c: Curriculum) =>
  `${COURSE_LAYOUT[c.layout].label} · ${c.levelNames.join(' → ')}${c.elements.length ? ` · ${c.elements.join(', ')}` : ''}`;
export const COURSE_LAYOUT: Record<CourseLayout, { label: string; hint: string }> = {
  GRID: { label: 'Structure grid', hint: 'Teaching elements — Learn, Practical, Practice … — planned item by item' },
  TREE: { label: 'Tree', hint: 'Just modules and topics, with files, assignments and assessments under them' },
  TABS: { label: 'Learning tabs', hint: 'Modules and topics on the left; each opens on the tabs you pick, shown right there' },
};
/** The tabs a Learning tabs course picks from (it can add its own). */
/** The usual tabs, in order (a course keeps the ones it needs and may add its own — course form). Keep in step with the server (setup.ts USUAL_TABS). */
export const LEARNING_TABS = ['Learn', 'Why', 'Deep', 'Visual', 'Try', 'Challenge', 'Project', 'Recall', 'Time', 'Practice', 'Assignment', 'Assessment', 'Mock'];
/** A Learning tabs course's tabs, in its order: the usual ones it keeps and any of its own — none saved, the usual 11. */
export const tabsOf = (course: { tabs?: string[] | null }) => {
  const kept = (course.tabs ?? []).filter((t) => t.trim());
  return kept.length ? kept : LEARNING_TABS;
};
/**
 * What a course calls its kinds of work: resources, assignments (phase WE_DO) and assessments (YOU_DO), whatever its
 * layout — a structure-grid course files them under its teaching elements instead of I Do / We Do / You Do.
 * `tree`: the course has no teaching elements (Tree and Learning tabs), so its pages don't offer them.
 */
export const stageWords = (layout: CourseLayout) => ({
  tree: layout !== 'GRID',
  iDo: 'Resources',
  iDoTotal: 'All resources',
  weDo: 'Assignments',
  youDo: 'Assessments',
  WE_DO: 'Assignment',
  YOU_DO: 'Assessment',
  exercises: 'assignments and assessments',
});

export type CourseCard = {
  id: string;
  code: string;
  title: string;
  status: CourseStatus;
  group: string;
  subject: { id: string; code: string; name: string } | null;
  /** The subject as typed. */
  subjectName: string | null;
  department: { id: string; code: string; name: string } | null;
  degree: { id: string; shortName: string } | null;
  /** Dynamic fields' degree / department, when Academic Structure doesn't have them. */
  degreeName: string | null;
  departmentName: string | null;
  /** LMS → Courses also gets the batch's status (UPCOMING · ACTIVE · GRADUATED) and the year it began. */
  batch: { id: string; label: string; status?: BatchStatus; admissionYear?: number } | null;
  semester: number | null;
  /** One section of the batch (none: all of them). */
  section: { id: string; name: string } | null;
  level: CourseLevel | null;
  layout: CourseLayout;
  /** It follows the college's curriculum (LMS → Settings), so its shape and its syllabus steps come from there. */
  followsCurriculum: boolean;
  /** Its syllabus is filled in — or it follows no curriculum. Until then the rest of the course waits (lockedFor). */
  syllabusDone: boolean;
  /** A Learning tabs course's tabs, in order (none: I Do / We Do / You Do). */
  tabs: string[];
  /** Its picture's address (or none). */
  image: string | null;
  /** Test configuration: the languages its programs are written in (none: any). */
  languages?: string[];
  /** It takes daily attendance (its Attendance page and report). */
  takesAttendance?: boolean;
  /** When it runs: "2026-07-01" (either may be empty). */
  startsOn: string | null;
  endsOn: string | null;
  teachers: string[];
  students: number;
  /** LMS → Courses: its students' ids (each person counted once across the courses shown) and how many of them aren't in
   * the course's batch. */
  studentIds?: string[];
  outsideBatch?: number;
  staff: number;
  outline: number;
  resources: number;
  activities: number;
  updatedAt: string;
  /** LMS → Courses: may enrol people in it (its Enrol button). */
  canEnrol?: boolean;
  /** LMS → Courses: may edit its details (its ⋮ → Edit) and remove it (⋮ → Delete). */
  canEdit?: boolean;
  canDelete?: boolean;
};
export type MyCourse = CourseCard & {
  role: CourseRole;
  progress: { done: number; total: number } | null;
  next: { id: string; title: string; phase: Phase; dueAt: string | null } | null;
  toMark: number;
  /** A student's feedback here: the forms taking answers now, and how many of them they still have to answer. */
  feedback: { open: number; toAnswer: number } | null;
};

/** What this person may do in one course (Server: common.ts → CourseCan). */
export type CourseCan = {
  view: boolean;
  staff: boolean;
  editDetails: boolean;
  outline: boolean;
  deleteCourse: boolean;
  addResources: boolean;
  editResources: boolean;
  deleteResources: boolean;
  addActivities: boolean;
  editActivities: boolean;
  deleteActivities: boolean;
  /** Its Curriculum page. */
  seeCurriculum: boolean;
  /** Its Course structure and Program calendar. */
  seeStructure: boolean;
  /** Its Course content — resources and exercises. */
  seeResources: boolean;
  seeSubmissions: boolean;
  grade: boolean;
  exportMarks: boolean;
  seePeople: boolean;
  enrol: boolean;
  unenrol: boolean;
  submit: boolean;
  seeAttendance: boolean;
  markAttendance: boolean;
  /** The course's Reports page — student progress and the attendance report. */
  seeReports: boolean;
  /** Its feedback forms and results. */
  seeFeedback: boolean;
  /** Writes, publishes and closes them. */
  manageFeedback: boolean;
};

/** A student's standing in a course. */
export type EnrolStatus = 'ACTIVE' | 'SUSPENDED' | 'COMPLETED' | 'DROPPED';
export const ENROL_STATUSES: EnrolStatus[] = ['ACTIVE', 'SUSPENDED', 'COMPLETED', 'DROPPED'];
export const ENROL_STATUS: Record<EnrolStatus, { label: string; hint: string; tone: string }> = {
  ACTIVE: { label: 'Active', hint: 'In the course — hands in work and is on the attendance sheet', tone: 'bg-accent-row text-accent-ink' },
  SUSPENDED: { label: 'Suspended', hint: 'Reads the course, hands nothing in, isn’t on the attendance sheet', tone: 'bg-warn-wash text-warn-text' },
  COMPLETED: { label: 'Completed', hint: 'Finished — reads the course, hands nothing in', tone: 'bg-shell text-ink-2' },
  DROPPED: { label: 'Dropped', hint: 'Left — the course is gone for them; their work, marks and attendance are kept', tone: 'bg-danger-wash text-danger' },
};

export type OutlineNode = {
  id: string;
  parentId: string | null;
  level: number;
  title: string;
  summary: string | null;
  difficulty: NodeDifficulty[];
  skills: string[];
  /** Planned hours by pedagogy element. */
  hours: Hours;
  sortOrder: number;
};
export type CourseLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';
export type NodeDifficulty = 'BASIC' | 'EASY' | 'MEDIUM' | 'HARD';
export type Stage = 'iDo' | 'weDo' | 'youDo';
export type Pedagogy = Record<Stage, string[]>;
export type Hours = Record<Stage, Record<string, number>>;
export type ResKind = 'video' | 'ppt' | 'pdf' | 'image' | 'zip' | 'document' | 'audio';
export type ResourceTypes = Record<ResKind, { on: boolean; maxMB: number }> & {
  url: { on: boolean };
  /** A Learning tabs course: what each tab takes, by tab name (a tab not listed: what it always took). */
  tabs?: Record<string, TabAllow[]>;
  /** A Learning tabs course's assessments on its outline (assessmentsOf). */
  assessments?: AssessmentPlaces;
  /** MCQs on its resources (Add MCQ; students answer them): a Learning tabs course, on the `tabs` ticked; any other, `all`. */
  mcq?: { tabs: string[]; all: boolean };
};
/**
 * Where a Learning tabs course's outline takes assessments: inside items of these hierarchy levels (1 = top), and common
 * ones — the course's own, at the foot of its outline: `list`, Assessments (Assessment 1, 2 … as many as it likes), and
 * `certification`, the one test that certifies the course, a certificate for passing it when `certificate`. Keep in step
 * with the server (setup.ts resourceTypesInput).
 */
export type AssessmentPlaces = { levels: number[]; common: boolean; list?: boolean; certification?: boolean; certificate?: boolean };
/** Not set yet: inside items of every level (as it always was), no common ones; once on, Assessments and Certification both, a certificate for passing. */
export const assessmentsOf = (types: ResourceTypes, levels: number): Required<AssessmentPlaces> => {
  const a = types.assessments;
  return { levels: a?.levels ?? Array.from({ length: levels }, (_, i) => i + 1), common: a?.common ?? false, list: a?.list ?? true, certification: a?.certification ?? true, certificate: a?.certificate ?? true };
};
/** The element that marks a course's certification test (a common assessment of its own — not a tab). Keep in step with the server (setup.ts). */
export const CERTIFICATION = 'Certification';
/**
 * What a Learning tabs course's tab can take — keep in step with the server (setup.ts TAB_ALLOW): its lesson sections
 * (the page), assignments, assessments (the Mock tab's mock tests too), each kind of file, references (any file), links
 * and written pages.
 */
export const TAB_ALLOW = ['parts', 'assignment', 'assessment', 'video', 'ppt', 'pdf', 'image', 'zip', 'document', 'audio', 'reference', 'videoLink', 'webLink', 'page'] as const;
export type TabAllow = (typeof TAB_ALLOW)[number];
/** The tabs of work: each holds one kind, always — nothing to choose (Mock's assessments are its mock tests). */
export const WORK_TABS: Record<string, TabAllow> = { Assignment: 'assignment', Assessment: 'assessment', Mock: 'assessment' };
/**
 * What a tab takes. A tab of work: its one kind. Any other: as its course sets it (course form) — else everything —
 * never assignments or assessments when the course has a tab of their own for them (`tabs`: the course's tabs).
 * Keep in step with the server (setup.ts tabTakes).
 */
export const tabTakes = (types: ResourceTypes, tab: string, tabs: string[]): TabAllow[] => {
  // The certification test's mark: an assessment, and nothing else.
  if (tab === CERTIFICATION) return ['assessment'];
  const work = WORK_TABS[tab];
  if (work) return [work];
  const set = types.tabs?.[tab] ?? [...TAB_ALLOW];
  // A tab set to hold nothing but work is a tab of its own for it — Practical, Practice — so it keeps what it takes.
  const workOnly = set.length > 0 && !set.some((k) => k !== 'assignment' && k !== 'assessment');
  if (workOnly) return set;
  // Any other drops the work that has a tab of its own, so the same work isn't offered in two places.
  return set.filter((k) => !(k === 'assignment' && tabs.includes('Assignment')) && !(k === 'assessment' && tabs.includes('Assessment')));
};
/**
 * The work a tab holds when it holds only work: Assignment, Assessment, Mock — or a tab of the course's own set to take
 * only assignments (Practical, Practice …) or only assessments (Test your skill …). Null: a tab of learning.
 */
export const workOfTab = (types: ResourceTypes, tab: string, tabs: string[]): 'assignment' | 'assessment' | null => {
  const t = tabTakes(types, tab, tabs);
  if (!t.length || t.some((k) => k !== 'assignment' && k !== 'assessment')) return null;
  return t.includes('assignment') ? 'assignment' : 'assessment';
};
/**
 * What a structure-grid course's teaching element holds before the course says otherwise, by the name colleges give it:
 * an element named for work holds that work and nothing else, so its tab reads "+ Practical" and lists practicals.
 * Anything else — Learn and the rest — holds everything. "Test your skills" is left out on purpose: it has a tab of its
 * own (SkillTest.tsx) with its own questions.
 */
const ELEMENT_WORK: Record<string, TabAllow> = { Practical: 'assignment', Practice: 'assignment' };
/** "Test your skill(s)": its own tab, with its own questions (SkillTest.tsx isSkillTab) — keep the two in step. */
const SKILL_ELEMENT = /^test your skills?$/i;
/** Whether a structure-grid course keeps work under this element rather than material. */
const elementHoldsWork = (name: string) => !!ELEMENT_WORK[name] || !!WORK_TABS[name] || name === CERTIFICATION || SKILL_ELEMENT.test(name.trim());
/**
 * The kinds of file a course takes. A Learning tabs course: every kind, each up to its usual size — what each tab takes
 * is ticked in its tabs (course details → Course hierarchy), so there's no switch for the course as a whole. The server
 * goes by the same (content.ts checkFile).
 *
 * A structure-grid course keeps its own Resource types, and each element starts from its name: one named for work holds
 * that work and nothing else, and — as long as the course has somewhere for work to go — every other element holds
 * material and its page, no work. So Learn offers its page and its files, and an assignment is added under Practical or
 * Assignment, where it belongs. A course that means something else by a name ticks what it takes in its details.
 */
export const courseTypes = (c: { layout: string; resourceTypes: ResourceTypes; pedagogy?: Pedagogy }): ResourceTypes => {
  if (c.layout === 'TABS')
    return { ...c.resourceTypes, ...(Object.fromEntries((Object.keys(RES_KIND) as ResKind[]).map((k) => [k, { on: true, maxMB: c.resourceTypes[k]?.maxMB ?? RES_KIND[k].maxMB }])) as Record<ResKind, { on: boolean; maxMB: number }>), url: { on: true } };
  if (c.layout !== 'GRID' || !c.pedagogy) return c.resourceTypes;
  const names = elementNames(c.pedagogy);
  // With no element for work at all, every one keeps everything — else there would be nowhere to add it.
  const anyWork = names.some(elementHoldsWork);
  const seeded: Record<string, TabAllow[]> = {};
  for (const name of names) {
    // The course's own ticks win.
    if (c.resourceTypes.tabs?.[name]) continue;
    if (ELEMENT_WORK[name]) seeded[name] = [ELEMENT_WORK[name]!];
    else if (anyWork && !elementHoldsWork(name)) seeded[name] = TAB_ALLOW.filter((k) => k !== 'assignment' && k !== 'assessment');
  }
  return Object.keys(seeded).length ? { ...c.resourceTypes, tabs: { ...(c.resourceTypes.tabs ?? {}), ...seeded } } : c.resourceTypes;
};
export const COURSE_LEVEL: Record<CourseLevel, string> = { BEGINNER: 'Beginner', INTERMEDIATE: 'Intermediate', ADVANCED: 'Advanced', EXPERT: 'Expert' };
export const NODE_DIFFICULTY: Record<NodeDifficulty, string> = { BASIC: 'Basic', EASY: 'Easy', MEDIUM: 'Medium', HARD: 'Hard' };
export const STAGE: Record<Stage, { label: string; hint: string }> = {
  iDo: { label: 'Resources', hint: 'Material — what the teacher shows' },
  weDo: { label: 'Assignments', hint: 'Work done together, in class' },
  youDo: { label: 'Assessments', hint: 'Work handed in on their own' },
};
export const STAGES: Stage[] = ['iDo', 'weDo', 'youDo'];
/**
 * A structure-grid course's teaching elements, as one flat list — Learn, Practical, Practice, Test your skills,
 * Assignment, Certification … The grid's columns, its planned hours and the Resources page all go by elements alone.
 * I Do / We Do / You Do is only how an element's hours and merged cells are keyed underneath, kept so the courses that
 * were planned that way still add up; every element picked now is kept under `iDo`.
 */
export const elementsOf = (p: Pedagogy): Array<{ name: string; stage: Stage }> => {
  const out: Array<{ name: string; stage: Stage }> = [];
  for (const st of STAGES) for (const name of p[st]) if (!out.some((e) => e.name === name)) out.push({ name, stage: st });
  return out;
};
/** Just the names, in order. */
export const elementNames = (p: Pedagogy): string[] => elementsOf(p).map((e) => e.name);
/**
 * The tabs a course's content sits in: a structure-grid course's teaching elements (Learn, Practical, Practice, Test
 * your skills …), else a Learning tabs course's own tabs. Both read the same way — a tab holds its page, its files and
 * its work. Keep in step with the server (setup.ts courseTabs).
 */
export const contentTabs = (course: { layout: CourseLayout; tabs?: string[] | null; pedagogy: Pedagogy }): string[] =>
  course.layout === 'GRID' ? elementNames(course.pedagogy) : tabsOf(course);
/** Where an element's hours are kept. An element the course no longer has: `iDo`, where new ones go. */
export const stageOfElement = (p: Pedagogy, name: string): Stage => elementsOf(p).find((e) => e.name === name)?.stage ?? 'iDo';
/** One element's planned hours on an outline item. */
export const elementHours = (h: Hours, p: Pedagogy, name: string): number => h[stageOfElement(p, name)]?.[name] ?? 0;
/** A flat list of elements as the pedagogy a course or the college catalogue is saved with. */
export const flatPedagogy = (names: string[]): Pedagogy => ({ iDo: names, weDo: [], youDo: [] });
/** A college's elements before anyone changes them (LMS -> Settings). Keep in step with the server (setup.ts DEFAULT_PEDAGOGY). */
export const DEFAULT_ELEMENTS = ['Learn', 'Practical', 'Practice', 'Test your skills', 'Assignment', 'Certification'];
/** The most a course can allow. Keep in step with the server (setup.ts: MAX_RESOURCE_MB, MAX_VIDEO_MB). */
export const MAX_RESOURCE_MB = 50;
export const MAX_VIDEO_MB = 1024;
/**
 * A reference, as in SmartCliff LMS: any kind of file (up to MAX_RESOURCE_MB), whatever the course's Resource types. The
 * server tags it so, and it opens in whichever viewer suits the file.
 */
export const REFERENCE = { tag: 'Reference', tone: 'bg-[#F1ECFE] text-[#6D3FD1]', hint: `Any kind of file, up to ${MAX_RESOURCE_MB} MB` } as const;
export const RES_KIND: Record<ResKind, { label: string; exts: string; maxMB: number }> = {
  video: { label: 'Video', exts: 'mp4, mov, webm', maxMB: 500 },
  ppt: { label: 'Slides (PPT)', exts: 'ppt, pptx', maxMB: 20 },
  pdf: { label: 'PDF', exts: 'pdf', maxMB: 20 },
  image: { label: 'Image', exts: 'png, jpg, gif, webp, svg', maxMB: 20 },
  zip: { label: 'ZIP', exts: 'zip, rar, 7z', maxMB: 40 },
  document: { label: 'Document', exts: 'doc, docx, txt, xls, xlsx, csv, written pages', maxMB: 20 },
  audio: { label: 'Audio', exts: 'mp3, wav, m4a, ogg', maxMB: 20 },
};
/** What staff may add to a course, by its Resource types. A page written here counts as a document. The server checks the same. */
export function resourceOffers(t: ResourceTypes) {
  const files = (Object.keys(RES_KIND) as ResKind[]).filter((k) => t[k].on);
  const words = [...files.map((k) => RES_KIND[k].label), ...(t.url.on ? ['video and web links'] : []), ...(t.document.on ? ['written pages'] : [])];
  return { files, upload: files.length > 0, links: t.url.on, pages: t.document.on, words: words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : (words[0] ?? '') };
}

/** A new course's I Do resource types: PPT and PDF only (the others ticked in its form when it needs them). */
export const DEFAULT_RESOURCE_TYPES: ResourceTypes = { video: { on: false, maxMB: 500 }, ppt: { on: true, maxMB: 20 }, pdf: { on: true, maxMB: 20 }, image: { on: false, maxMB: 20 }, zip: { on: false, maxMB: 40 }, document: { on: false, maxMB: 20 }, audio: { on: false, maxMB: 20 }, url: { on: false } };
export const stageHours = (h: Hours, stage: Stage) => Object.values(h[stage] ?? {}).reduce((a, b) => a + b, 0);
export const nodeHours = (h: Hours) => STAGES.reduce((n, st) => n + stageHours(h, st), 0);
/** One merged value cell of the structure grid: a column ("skills", "level" or "<stage>:<element>") across rows. */
export type StructureMerge = { id: string; column: string; nodeIds: string[] };
export type CourseDetail = {
  course: CourseCard & {
    description: string | null;
    levelNames: string[];
    subjectId: string | null;
    degreeId: string | null;
    departmentId: string | null;
    batchId: string | null;
    sectionId: string | null;
    createdAt: string;
    imageName: string | null;
    pedagogy: Pedagogy;
    /** It follows the college's curriculum, so its shape is set in LMS → Settings. */
    followsCurriculum: boolean;
    /** Its syllabus, as the curriculum's steps ask for it. */
    syllabus: Syllabus;
    syllabusDone: boolean;
    resourceTypes: ResourceTypes;
    languages: string[];
    /** It takes daily attendance: an Attendance page (marking, students' own days) and the Attendance report. */
    takesAttendance: boolean;
    /** The structure grid's merged value cells. */
    merges: StructureMerge[];
    /** The program calendar: saved as a draft, published to students, or not set up. */
    calendar: 'DRAFT' | 'PUBLISHED' | null;
  };
  outline: OutlineNode[];
  role: CourseRole | null;
  /** Their standing as a student here; null for staff. */
  status: EnrolStatus | null;
  caps: Cap[];
  can: CourseCan;
};
export const useCourse = (id: string) => useQuery({ queryKey: ['lms', 'course', id], queryFn: () => api.get<CourseDetail>(`/lms/courses/${id}`) });

/** A folder of I Do resources. Folders can sit in folders; each is on one outline item and element tab. */
export type ResourceFolder = { id: string; name: string; parentId: string | null; nodeId: string | null; element: string | null; updatedAt: string };

export type Resource = {
  id: string;
  kind: 'FILE' | 'VIDEO' | 'LINK' | 'NOTE';
  title: string;
  description: string | null;
  url: string | null;
  body: string | null;
  nodeId: string | null;
  visible: boolean;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  fileUrl: string | null;
  /** Null for students when the file is view-only. */
  downloadUrl: string | null;
  /** Files: students get a download button. */
  download: boolean;
  folderId: string | null;
  /** The folder's path: "Week 1 / Day 2". */
  folder: string | null;
  tags: string[];
  /** The I Do element of the course's pedagogy it serves. */
  element: string | null;
  /** Staff: published from this animation studio project (edit it there). */
  animationId?: string | null;
  /** Published from the animation studio: students can step through it (StepPlayer), not only watch the video. */
  stepPlayer?: boolean;
  /** How many MCQs it has (LMS → its ⋯ menu's MCQs; ResourceMcqs.tsx). */
  mcqs?: number;
  /** It has MCQs: its tab is ticked for them in the course's details (server: setup.ts mcqRule). Off: no Add MCQ, no quiz. */
  mcqOn?: boolean;
  by: string | null;
  createdAt: string;
  updatedAt: string;
  /** Staff: how many students opened / finished it. */
  seen: { opened: number; done: number } | null;
  /** A student's own progress. */
  mine: { openedAt: string | null; doneAt: string | null } | null;
};
export type ResourceList = { items: Resource[]; folders: ResourceFolder[]; expected: number; tracked: boolean };
export const useResources = (courseId: string) => useQuery({ queryKey: ['lms', 'resources', courseId], queryFn: () => api.get<ResourceList>(`/lms/courses/${courseId}/resources`) });

export type ActivityItem = {
  id: string;
  nodeId: string | null;
  phase: Phase;
  kind: ActivityKind;
  content: Content;
  title: string;
  /** Assessment 1, 2 … in its course, in the order they were made — null for an assignment (server assessmentNumbers). */
  seq?: string | null;
  status: ActivityStatus;
  opensAt: string | null;
  dueAt: string | null;
  allowLate: boolean;
  cutOffAt: string | null;
  /** Staff only. */
  gradeBy: string | null;
  code: string | null;
  level: Level | null;
  /** The skills it practises — values from the course's test configuration. */
  skills: string[];
  /** The We Do / You Do element of the course's pedagogy it is. */
  element: string | null;
  graded: boolean;
  testType: TestType | null;
  questions: number;
  /** Staff only: what it still needs before anyone can answer it — null once every planned question is in. */
  short?: string | null;
  total: number;
  attempts: number;
  timeLimit: number | null;
  createdAt?: string;
  handedIn?: number;
  toMark?: number;
  mine?: { status: SubmissionStatus; score: number | null; attempt: number; submittedAt: string } | null;
  /** A student's try being answered: Continue. */
  answering?: Answering | null;
};
/** A course's assignments and assessments — asked again on coming back to the window (a teacher may have published one meanwhile). */
export const useActivities = (courseId: string) =>
  useQuery({ queryKey: ['lms', 'activities', courseId], queryFn: () => api.get<{ items: ActivityItem[]; students: number }>(`/lms/courses/${courseId}/activities`), refetchOnWindowFocus: true });

export type SubmissionStatus = 'SUBMITTED' | 'GRADED' | 'RETURNED';
export type Option = { id: string; text: string };
export type Question = {
  id: string;
  type: QuestionType;
  prompt: string;
  /** Choices — ORDERING: its items (the right order for staff, shuffled for students). */
  options: Option[];
  marks: number;
  difficulty: Difficulty | null;
  required: boolean;
  image: QuestionImage | null;
  /** CODE only. */
  config: CodeConfig | null;
  /** MATCHING: left sides (right ones blank for students until the answers show) and the right sides, shuffled. */
  pairs: Array<{ id: string; left: string; right: string }> | null;
  choices: Option[] | null;
  tolerance: number | null;
  fileRule: FileRule | null;
  answer?: string | string[] | null;
  explanation?: string | null;
  modelAnswer?: string | null;
};
export type HandedFile = { name: string; size: number; url: string | null };
/** A try being answered, kept on the server (server: work.ts → Answering): when it started and must be in by — `autoSubmit`: handed in by itself then. */
export type Answering = { id: string; attempt: number; startedAt: string; endsAt: string | null; autoSubmit: boolean };
/** A try, for its window: the answers saved so far, its time, and the server's clock (`now` — the browser's may be off). */
export type Try = Answering & { now: string; answers: Record<string, string | string[]>; results: Record<string, { passed: number; total: number }>; text: string | null; counts: Omit<Proctor, 'forced'> };
export type MySubmission = {
  id: string;
  attempt: number;
  status: SubmissionStatus;
  answers: Record<string, string | string[]>;
  /** Program questions: tests passed when it was handed in. */
  results: Record<string, { passed: number; total: number }>;
  text: string | null;
  fileName: string | null;
  fileUrl: string | null;
  /** FILE questions' uploads. */
  files: Record<string, HandedFile[]>;
  late: boolean;
  submittedAt: string;
  score: number | null;
  marks: Record<string, number> | null;
  feedback: string | null;
};
export type Activity = {
  id: string;
  courseId: string;
  /** Assessment 1, 2 … in its course — null for an assignment. */
  seq?: string | null;
  course: { id: string; code: string; title: string; levelNames: string[]; languages: string[]; layout: CourseLayout };
  nodeId: string | null;
  /** Its module, topic … from the top (breadcrumbs). */
  trail?: string[];
  phase: Phase;
  kind: ActivityKind;
  content: Content;
  title: string;
  instructions: string | null;
  status: ActivityStatus;
  opensAt: string | null;
  dueAt: string | null;
  allowLate: boolean;
  answerText: boolean;
  answerFile: boolean;
  maxMarks: number | null;
  attempts: number;
  timeLimit: number | null;
  showResults: 'AFTER_MARKING' | 'AFTER_DUE';
  total: number;
  code: string | null;
  description: string | null;
  level: Level | null;
  /** The skills it practises — values from the course's test configuration. */
  skills: string[];
  element: string | null;
  graded: boolean;
  testType: TestType | null;
  totalMarks: number | null;
  quizMarks: number | null;
  programMarks: number | null;
  cutOffAt: string | null;
  /** Staff only. */
  gradeBy: string | null;
  plan: Plan;
  /** Staff only. */
  notify: Notify | null;
  grading: Grading;
  security: Security;
};
export type ActivityDetail = {
  activity: Activity;
  questions: Question[];
  can: CourseCan;
  role: CourseRole | null;
  student: null | { canAnswer: boolean; notYet: boolean; pastDue: boolean; pastCutOff: boolean; attemptsLeft: number | null; resultsOpen: boolean; answering: Answering | null; submissions: MySubmission[] };
};

export type Person = { id: string; name: string; email: string; kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null; number: string | null; designation: string | null; department: string | null; batch: string | null; section: string | null };

export type BatchStatus = 'UPCOMING' | 'ACTIVE' | 'GRADUATED';
export type LmsOptions = {
  degrees: Array<{ id: string; shortName: string; name: string; durationYears: number; regulation: string }>;
  departments: Array<{ id: string; code: string; name: string; degreeId: string | null; hod: { name: string } | null }>;
  /** Every batch — pickers keep to active ones. */
  batches: Array<{ id: string; label: string; degreeId: string; admissionYear: number; endYear: number; status: BatchStatus }>;
  /** Which departments run which batches. */
  departmentBatches: Array<{ departmentId: string; batchId: string }>;
  /** Dynamic fields → Degrees & departments: every degree the college names, with its departments' names. */
  fieldDegrees: Array<{ id: string; name: string; semesters: number | null; departments: string[] }>;
  sections: Array<{ id: string; name: string; departmentId: string; batchId: string; semester: number }>;
  subjects: Array<{ id: string; code: string; name: string; departmentId: string; semesterNumber: number }>;
  /** The pedagogy catalogue (LMS → Settings). */
  pedagogy: Pedagogy;
  /** The college's curriculum (LMS → Settings): what a course following it is shaped by. */
  curriculum: Curriculum;
};
/** Degrees and departments for courses: Academic structure's (lib/features) — every picker reads them from here. */
const coursePlaces = (o: LmsOptions): LmsOptions => (NAMED_COURSE_PLACES ? o : { ...o, fieldDegrees: [] });
export const useLmsOptions = () => useQuery({ queryKey: ['lms', 'options'], queryFn: () => api.get<LmsOptions>('/lms/options'), select: coursePlaces, staleTime: 5 * 60_000 });

const sameName = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/**
 * Dynamic fields → Degrees & departments that Academic Structure doesn't have yet, for the pickers to list too: the
 * degrees, and the departments of the degree picked (by id or name — or of every degree). People puts one into Academic
 * Structure when someone is added to it, so nobody is in these yet.
 */
export function namedOnly(opts: LmsOptions | undefined, picked: { degreeId?: string; degreeName?: string } = {}) {
  if (!opts) return { degrees: [] as string[], departments: [] as Array<{ name: string; degree: string }> };
  const academicOf = (name: string) => opts.degrees.find((d) => sameName(d.name, name) || sameName(d.shortName, name));
  const field = opts.fieldDegrees ?? [];
  const degrees = field.filter((fd) => !academicOf(fd.name)).map((fd) => fd.name);
  const of = picked.degreeName ? field.filter((fd) => sameName(fd.name, picked.degreeName)) : picked.degreeId ? field.filter((fd) => academicOf(fd.name)?.id === picked.degreeId) : field;
  const departments: Array<{ name: string; degree: string }> = [];
  for (const fd of of) {
    const ac = academicOf(fd.name);
    for (const n of fd.departments)
      if (!opts.departments.some((d) => sameName(d.name, n) && (!ac || d.degreeId === ac.id)) && !departments.some((x) => sameName(x.name, n))) departments.push({ name: n, degree: ac?.shortName ?? fd.name });
  }
  return { degrees, departments };
}

/** The semester a batch is in today, by date (odd ones from July, even ones from January), within its degree's. */
export function batchSemester(b: { admissionYear: number; status: BatchStatus }, years: number, today = new Date()) {
  const last = Math.max(1, years * 2);
  if (b.status === 'GRADUATED') return last;
  const months = (today.getFullYear() - b.admissionYear) * 12 + today.getMonth() - 6;
  return Math.min(last, Math.max(1, Math.floor(months / 6) + 1));
}

/** Test configuration, by group: Core programming (the languages programs are written in — Python and JavaScript also
 * run in the browser), Frontend, Backend, Database. Every pick is also offered as a skill in the course structure. */
export type TechGroup = 'core' | 'frontend' | 'backend' | 'database';
export const TECH_GROUPS: Array<{ key: TechGroup; label: string; /** Its icon's path (24×24). */ d: string; tone: { bg: string; fg: string; ring: string }; items: Array<{ value: string; label: string; hint?: string }> }> = [
  {
    key: 'core',
    label: 'Core programming',
    d: 'm16 18 6-6-6-6M8 6l-6 6 6 6',
    tone: { bg: '#F3EEFD', fg: '#5B3F9C', ring: '#B9A3EC' },
    items: [
      { value: 'c', label: 'C', hint: 'teacher checks' },
      { value: 'cpp', label: 'C++', hint: 'teacher checks' },
      { value: 'java', label: 'Java', hint: 'teacher checks' },
      { value: 'python', label: 'Python', hint: 'runs here' },
      { value: 'javascript', label: 'JavaScript', hint: 'runs here' },
    ],
  },
  {
    key: 'frontend',
    label: 'Frontend',
    d: 'M3 4h18v12H3zM8 20h8M12 16v4',
    tone: { bg: '#EAF2FF', fg: '#1F5FB0', ring: '#9DC1F0' },
    items: [
      { value: 'html', label: 'HTML' },
      { value: 'css', label: 'CSS' },
      { value: 'bootstrap', label: 'Bootstrap' },
      { value: 'react', label: 'React' },
      { value: 'nextjs', label: 'Next.js' },
    ],
  },
  {
    key: 'backend',
    label: 'Backend',
    d: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h.01M7 17h.01',
    tone: { bg: '#E8F5EE', fg: '#1D6B45', ring: '#97D0B0' },
    items: [
      { value: 'nodejs', label: 'Node.js' },
      { value: 'express', label: 'Express' },
      { value: 'springboot', label: 'Spring Boot' },
      { value: 'django', label: 'Django' },
      { value: 'flask', label: 'Flask' },
    ],
  },
  {
    key: 'database',
    label: 'Database',
    d: 'M12 3c4.97 0 9 1.34 9 3s-4.03 3-9 3-9-1.34-9-3 4.03-3 9-3zM3 6v12c0 1.66 4.03 3 9 3s9-1.34 9-3V6M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3',
    tone: { bg: '#FFF1E2', fg: '#9A4A0C', ring: '#F2BE8C' },
    items: [
      { value: 'mysql', label: 'MySQL' },
      { value: 'postgresql', label: 'PostgreSQL' },
      { value: 'mongodb', label: 'MongoDB' },
    ],
  },
];
const TECH_LABEL = new Map(TECH_GROUPS.flatMap((g) => g.items.map((i) => [i.value, i.label] as const)));
/** "nextjs" → "Next.js" (anything else as it is — a skill typed by hand). */
export const techLabel = (v: string) => TECH_LABEL.get(v) ?? v;
/** The program languages among a course's test configuration (none: any). */
export const codeLanguages = (picked: string[]) => picked.filter((x) => TECH_GROUPS[0]!.items.some((i) => i.value === x));

// ───────────── Words ─────────────

export const PHASE: Record<Phase, { label: string; short: string; hint: string }> = {
  WE_DO: { label: 'Assignment', short: 'Assignment', hint: 'Guided practice — done together in class' },
  YOU_DO: { label: 'Assessment', short: 'Assessment', hint: 'On their own — handed in to be marked' },
};
export const KIND: Record<ActivityKind, { label: string; hint: string }> = {
  ASSIGNMENT: { label: 'Assignment', hint: 'Handed in once — changed until it’s marked; can also take a written answer or a file' },
  ASSESSMENT: { label: 'Assessment', hint: 'Tries and a time limit — objective questions marked straight away' },
};
export const CONTENT: Record<Content, { label: string; long: string; hint: string }> = {
  QUIZ: { label: 'MCQ', long: 'Multiple choice (MCQ)', hint: 'Choices, true / false, short and long answers — objective ones marked automatically' },
  PROGRAM: { label: 'Programming', long: 'Programming', hint: 'Coding problems — students write code and run it against your test cases' },
  COMBINED: { label: 'Combined', long: 'Combined (MCQ + programming)', hint: 'MCQ questions and programs together, each part with its own marks' },
  OTHER: { label: 'Other', long: 'Other (written answers, files)', hint: 'Written answers and file uploads — marked by the teacher' },
};
export const LEVEL: Record<Level, string> = { BEGINNER: 'Beginner', INTERMEDIATE: 'Intermediate', EXPERT: 'Expert' };
export const DIFFICULTY: Record<Difficulty, string> = { EASY: 'Easy', MEDIUM: 'Medium', HARD: 'Hard' };
export const TEST_TYPE: Record<TestType, string> = { MOCK: 'Mock test', FINAL: 'Final test' };
/** The parts an exercise's contents have, and which part a question counts in (as the server's plan.ts). */
export const partsOf = (content: Content): Part[] => (content === 'COMBINED' ? ['quiz', 'program'] : content === 'PROGRAM' ? ['program'] : content === 'OTHER' ? ['other'] : ['quiz']);
export const partOf = (content: Content, type: QuestionType): Part => (type === 'CODE' ? 'program' : content === 'OTHER' ? 'other' : 'quiz');
export const PART: Record<Part, { label: string; noun: string }> = { quiz: { label: 'MCQ', noun: 'MCQ questions' }, program: { label: 'Programming', noun: 'programs' }, other: { label: 'Other', noun: 'questions' } };
const round2 = (n: number) => Math.round(n * 100) / 100;
/** A question's marks as the plan sets them — null when the teacher gives them. */
export function plannedMarks(a: Pick<Activity, 'content' | 'graded' | 'totalMarks' | 'quizMarks' | 'programMarks' | 'plan'>, type: QuestionType, difficulty: Difficulty | null): number | null {
  if (!a.graded) return 0;
  const part = partOf(a.content, type);
  const p = a.plan[part];
  if (!p) return null;
  const marks = a.content === 'COMBINED' ? (part === 'program' ? a.programMarks : a.quizMarks) : a.totalMarks;
  if (part === 'quiz') return p.scoring === 'EQUAL' && p.questions > 0 && marks ? round2(marks / p.questions) : null;
  if (p.strategy === 'LEVEL') return difficulty && p.levels ? p.levels[difficulty].marks : null;
  return p.scoring === 'EQUAL' && p.questions > 0 && marks ? round2(marks / p.questions) : null;
}
/** "Passed" / "Not passed" and its grade band, for a score. */
export function resultOf(grading: Grading, score: number, total: number) {
  const pct = total ? (score / total) * 100 : 0;
  const band = grading.bands.find((b, i) => pct >= b.from && (pct < b.to || (i === grading.bands.length - 1 && pct <= b.to))) ?? null;
  return { passed: grading.pass == null ? null : score >= grading.pass, band: band?.label ?? null };
}
export const ROLE: Record<CourseRole, { label: string; hint: string }> = {
  TEACHER: { label: 'Teacher', hint: 'Teaches the course' },
  EDITOR: { label: 'Editor', hint: 'Prepares its outline and content' },
  ASSISTANT: { label: 'Assistant', hint: 'Helps — resources and marking' },
  STUDENT: { label: 'Student', hint: 'Learns and hands in work' },
};
export const CAP: Record<Cap, { label: string; hint: string }> = {
  outline: { label: 'Course details & outline', hint: 'Change its details, add / rename / move / remove modules and topics, publish it' },
  resources: { label: 'Resources', hint: 'Upload files, add videos, links and notes' },
  activities: { label: 'Exercises', hint: 'Add assignments and assessments, their questions; publish and close them' },
  grade: { label: 'Mark work', hint: 'See submissions, give marks and feedback, download marks' },
  enrol: { label: 'Enrol students', hint: 'Add and remove students and assistants (only LMS admins add teachers and editors)' },
};
export const QTYPE: Record<QuestionType, { label: string; hint: string; group: string }> = {
  SINGLE: { label: 'Multiple choice — one right answer', hint: 'Pick one — marked automatically', group: 'Choice' },
  MULTIPLE: { label: 'Multiple select — several right', hint: 'Tick all that apply — marked automatically (all or nothing)', group: 'Choice' },
  DROPDOWN: { label: 'Dropdown', hint: 'Pick one from a list — marked automatically', group: 'Choice' },
  TRUE_FALSE: { label: 'True / False', hint: 'Marked automatically', group: 'Choice' },
  SHORT: { label: 'Short answer', hint: 'A word or line — marked automatically when you give accepted answers', group: 'Text' },
  LONG: { label: 'Essay / written answer', hint: 'Written answer — marked by the teacher, with your model answer as a guide', group: 'Text' },
  NUMERIC: { label: 'Numeric', hint: 'A number — right within the tolerance you give; marked automatically', group: 'Text' },
  MATCHING: { label: 'Matching', hint: 'Match each item to its pair — each pair right earns its share', group: 'Complex' },
  ORDERING: { label: 'Ordering', hint: 'Put the items in order — each in its right place earns its share', group: 'Complex' },
  CODE: { label: 'Program (code)', hint: 'Students write a program and run it against your test cases', group: 'Program' },
  FILE: { label: 'File upload', hint: 'Students upload files — marked by the teacher', group: 'Other' },
};
/** The question types an exercise's contents take (as the server's content.ts). */
export const typesFor = (content: Content): QuestionType[] =>
  (Object.keys(QTYPE) as QuestionType[]).filter((t) => (content === 'PROGRAM' ? t === 'CODE' : content === 'OTHER' ? t === 'LONG' || t === 'FILE' : content === 'QUIZ' ? t !== 'CODE' && t !== 'FILE' : t !== 'FILE'));
export const RESOURCE: Record<Resource['kind'], { label: string; icon: 'file' | 'eye' | 'external' | 'edit' }> = {
  FILE: { label: 'File', icon: 'file' },
  VIDEO: { label: 'Video', icon: 'eye' },
  LINK: { label: 'Link', icon: 'external' },
  NOTE: { label: 'Page', icon: 'edit' },
};
export const COURSE_STATUS: Record<CourseStatus, { label: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  DRAFT: { label: 'Draft', tone: 'warn' },
  PUBLISHED: { label: 'Published', tone: 'ok' },
  ARCHIVED: { label: 'Archived', tone: 'neutral' },
};
/** What an exercise is now: its status — and while it's active, its start and end times. */
export type ActivityState = 'DRAFT' | 'INACTIVE' | 'SCHEDULED' | 'ACTIVE' | 'LATE' | 'CLOSED';
type Tone = 'ok' | 'warn' | 'neutral' | 'progress' | 'danger';
export const ACTIVITY_STATE: Record<ActivityState, { label: string; tone: Tone; hint: string }> = {
  DRAFT: { label: 'Draft', tone: 'warn', hint: 'Being written — students don’t see it' },
  INACTIVE: { label: 'Inactive', tone: 'neutral', hint: 'Switched off — students don’t see it' },
  SCHEDULED: { label: 'Scheduled', tone: 'progress', hint: 'Students see its questions from the start time' },
  ACTIVE: { label: 'Active', tone: 'ok', hint: 'Students can answer it' },
  LATE: { label: 'Late answers', tone: 'warn', hint: 'Past the end time — answers are still taken, marked late' },
  CLOSED: { label: 'Closed', tone: 'neutral', hint: 'No more answers' },
};
export function activityState(a: { status: ActivityStatus; opensAt: string | null; dueAt: string | null; allowLate: boolean }, now = Date.now()): ActivityState {
  if (a.status !== 'PUBLISHED') return a.status;
  if (a.opensAt && new Date(a.opensAt).getTime() > now) return 'SCHEDULED';
  if (a.dueAt && new Date(a.dueAt).getTime() < now) return a.allowLate ? 'LATE' : 'CLOSED';
  return 'ACTIVE';
}
/**
 * The same thing in a course's own lists, where staff only want to know whether it is on: Active while answers are
 * being taken (open, or past the end with late answers on), Inactive otherwise — a draft, switched off, not started
 * yet or closed. Which of those it is stays in the pill's tooltip.
 */
export const activityOn = (a: { status: ActivityStatus; opensAt: string | null; dueAt: string | null; allowLate: boolean }, now = Date.now()) => {
  const s = activityState(a, now);
  return s === 'ACTIVE' || s === 'LATE';
};

/** A student who hasn't handed it in: before the start, while it's open, after the end (late answers taken), closed. */
export const TODO_STATE: Record<'SCHEDULED' | 'ACTIVE' | 'LATE' | 'CLOSED', { label: string; tone: Tone }> = {
  SCHEDULED: { label: 'Upcoming', tone: 'progress' },
  ACTIVE: { label: 'To do', tone: 'ok' },
  LATE: { label: 'Overdue', tone: 'warn' },
  CLOSED: { label: 'Missed', tone: 'danger' },
};
export const SUB_STATUS: Record<SubmissionStatus, { label: string; tone: 'ok' | 'warn' | 'progress' }> = {
  SUBMITTED: { label: 'Handed in', tone: 'progress' },
  GRADED: { label: 'Marked', tone: 'ok' },
  RETURNED: { label: 'Sent back', tone: 'warn' },
};

export const levelName = (names: string[], level: number) => names[level - 1] ?? `Level ${level}`;

/** "1 Jul – 30 Nov 2026", "From 1 Jul 2026", "Until 30 Nov 2026" — or null without dates. */
export function runsLabel(startsOn: string | null | undefined, endsOn: string | null | undefined) {
  if (startsOn && endsOn) return startsOn.slice(0, 4) === endsOn.slice(0, 4) ? `${fmt.day(startsOn)} – ${fmt.date(endsOn)}` : `${fmt.date(startsOn)} – ${fmt.date(endsOn)}`;
  if (startsOn) return `From ${fmt.date(startsOn)}`;
  if (endsOn) return `Until ${fmt.date(endsOn)}`;
  return null;
}

/** "12.5 MB" */
export function fileSize(n: number | null | undefined) {
  if (!n) return '';
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** A YouTube / Vimeo link → its embed URL (others play as links). */
export function embedOf(url: string | null) {
  if (!url) return null;
  const yt = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(url);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const vm = /vimeo\.com\/(\d+)/.exec(url);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return null;
}

/** The outline as a tree, in order. */
export type OutlineTree = OutlineNode & { children: OutlineTree[] };
export function treeOf(nodes: OutlineNode[]): OutlineTree[] {
  const by = new Map<string | null, OutlineNode[]>();
  for (const n of nodes) by.set(n.parentId, [...(by.get(n.parentId) ?? []), n]);
  const build = (parent: string | null): OutlineTree[] => (by.get(parent) ?? []).sort((a, b) => a.sortOrder - b.sortOrder).map((n) => ({ ...n, children: build(n.id) }));
  return build(null);
}
/** Where a move leaves an item: the parent it ends up under, and the ids there, in order. */
export function placeOutlineItem(under: (parentId: string | null) => string[], node: Pick<OutlineNode, 'id'>, target: Pick<OutlineNode, 'id' | 'parentId'>, where: 'before' | 'after' | 'inside') {
  const parentId = where === 'inside' ? target.id : target.parentId;
  const ids = under(parentId).filter((id) => id !== node.id);
  if (where === 'inside') ids.push(node.id);
  else ids.splice(ids.indexOf(target.id) + (where === 'after' ? 1 : 0), 0, node.id);
  return { parentId, ids };
}

/**
 * Moves an outline item `before` / `after` another, or `inside` one (to its end) — under another parent too. `under`: the
 * ids under a parent, in order. Resolves false when it was already there.
 */
export async function moveOutlineItem(courseId: string, under: (parentId: string | null) => string[], node: Pick<OutlineNode, 'id' | 'parentId'>, target: Pick<OutlineNode, 'id' | 'parentId'>, where: 'before' | 'after' | 'inside') {
  const { parentId, ids } = placeOutlineItem(under, node, target, where);
  const now = under(parentId);
  if (parentId === node.parentId && ids.join() === now.join()) return false;
  if (parentId !== node.parentId) await api.patch(`/lms/courses/${courseId}/outline/${node.id}`, { parentId });
  // Into another parent it lands at the end already.
  if (where !== 'inside' || parentId === node.parentId) await api.put(`/lms/courses/${courseId}/outline/order`, { parentId, ids });
  return true;
}

/** Every node with its numbered path ("1.2.3") and depth-first order, for pickers. */
/** An outline item's titles from the top — its module, then its topic … — for breadcrumbs. */
export function trailOf(nodes: Array<Pick<OutlineNode, 'id' | 'parentId' | 'title'>>, id: string | null | undefined): string[] {
  const by = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  for (let n = id ? by.get(id) : undefined, i = 0; n && i < 20; n = n.parentId ? by.get(n.parentId) : undefined, i++) out.unshift(n.title);
  return out;
}

export function flatOutline(nodes: OutlineNode[]) {
  const out: Array<OutlineNode & { path: string }> = [];
  const walk = (list: OutlineTree[], prefix: string) =>
    list.forEach((n, i) => {
      const path = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      out.push({ ...n, path });
      walk(n.children, path);
    });
  walk(treeOf(nodes), '');
  return out;
}

/** <input type="datetime-local"> value ⇄ ISO. */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
