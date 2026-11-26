/**
 * LMS — a course's setup (the course form's Pedagogy, Resource types and Test configuration) and an outline item's
 * planning (difficulty, skills, planned hours).
 *
 * Pedagogy: the I Do / We Do / You Do elements a course uses — picked from the college's catalogue (LMS → Settings →
 * Pedagogy), or typed. Each outline item can plan hours for each of its course's elements; the program calendar is built
 * from them. Resource types: which kinds of file its I Do resources may be, and how big; links on or off. Test
 * configuration: what it's tested in, by group — Core programming (the languages its programs may be written in),
 * Frontend, Backend, Database.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

/** Languages a program question is written in (Python and JavaScript also run in the browser). */
export const LANGUAGES = ['python', 'javascript', 'c', 'cpp', 'java'] as const;
/** Test configuration's choices: Core programming (the languages above), then Frontend, Backend, Database. */
export const TECH = [...LANGUAGES, 'html', 'css', 'bootstrap', 'react', 'nextjs', 'nodejs', 'express', 'springboot', 'django', 'flask', 'mysql', 'postgresql', 'mongodb'] as const;
/** The program languages among a course's test configuration (none: any). */
export const codeLanguages = (picked: string[]) => picked.filter((x) => (LANGUAGES as readonly string[]).includes(x));

export const COURSE_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT'] as const;
export const NODE_DIFFICULTY = ['BASIC', 'EASY', 'MEDIUM', 'HARD'] as const;
export const STAGES = ['iDo', 'weDo', 'youDo'] as const;
export type Stage = (typeof STAGES)[number];

const element = z.string().trim().min(1, 'Name the element').max(60);
const elements = z.array(element).max(20).default([]);
export const pedagogyInput = z.object({ iDo: elements, weDo: elements, youDo: elements });
export type Pedagogy = z.infer<typeof pedagogyInput>;
/**
 * A college's teaching elements before anyone changes them. One flat list: a structure-grid course picks from it, plans
 * hours for each on its outline, and keeps its resources and exercises under them. `weDo` / `youDo` stay empty — they
 * are only still read so courses planned under the old I Do / We Do / You Do grouping keep their hours and merged cells.
 * Keep in step with the client (lib/lms.ts DEFAULT_ELEMENTS).
 */
export const DEFAULT_PEDAGOGY: Pedagogy = {
  iDo: ['Learn', 'Practical', 'Practice', 'Test your skills', 'Assignment', 'Certification'],
  weDo: [],
  youDo: [],
};

/** I Do file kinds, by extension — and the largest file each takes unless the course says less (the server's cap: 50 MB). */
export const FILE_KINDS = {
  video: { exts: ['mp4', 'mov', 'webm', 'mkv', 'avi'], maxMB: 500 },
  ppt: { exts: ['ppt', 'pptx'], maxMB: 20 },
  pdf: { exts: ['pdf'], maxMB: 20 },
  image: { exts: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'], maxMB: 20 },
  zip: { exts: ['zip', 'rar', '7z'], maxMB: 40 },
  document: { exts: ['doc', 'docx', 'txt', 'xls', 'xlsx', 'csv', 'md'], maxMB: 20 },
  audio: { exts: ['mp3', 'wav', 'm4a', 'ogg', 'aac'], maxMB: 20 },
} as const;
export type FileKind = keyof typeof FILE_KINDS;
export const MAX_RESOURCE_MB = 50;
/** A class recording runs to hundreds of MB. Keep in step with the client (lib/lms.ts: MAX_VIDEO_MB). */
export const MAX_VIDEO_MB = 1024;
const kindRule = (mb: number, most = MAX_RESOURCE_MB) => z.object({ on: z.boolean().default(true), maxMB: z.coerce.number().int().min(1).max(most).default(mb) }).default({ on: true, maxMB: mb });
/**
 * What a Learning tabs course's tab can take: its lesson sections (the page), assignments, assessments (the Mock tab's
 * mock tests too), each kind of file, references (any file), video and web links, and written pages.
 */
/** The usual tabs, in order (lib/lms.ts LEARNING_TABS keeps the same list). A course keeps the ones it needs and may add its own. */
export const USUAL_TABS = ['Learn', 'Why', 'Deep', 'Visual', 'Try', 'Challenge', 'Project', 'Recall', 'Time', 'Practice', 'Assignment', 'Assessment', 'Mock'] as const;

/** The tabs of work: each holds one kind, always — nothing to choose (the client keeps the same, lib/lms.ts WORK_TABS). */
export const WORK_TABS: Record<string, 'assignment' | 'assessment'> = { Assignment: 'assignment', Assessment: 'assessment', Mock: 'assessment' };
/** The element that marks a course's certification test — a common assessment of its own (lib/lms.ts CERTIFICATION). */
export const CERTIFICATION = 'Certification';

export const TAB_ALLOW = ['parts', 'assignment', 'assessment', 'video', 'ppt', 'pdf', 'image', 'zip', 'document', 'audio', 'reference', 'videoLink', 'webLink', 'page'] as const;
export type TabAllow = (typeof TAB_ALLOW)[number];

export const resourceTypesInput = z.object({
  video: kindRule(FILE_KINDS.video.maxMB, MAX_VIDEO_MB),
  ppt: kindRule(FILE_KINDS.ppt.maxMB),
  pdf: kindRule(FILE_KINDS.pdf.maxMB),
  image: kindRule(FILE_KINDS.image.maxMB),
  zip: kindRule(FILE_KINDS.zip.maxMB),
  document: kindRule(FILE_KINDS.document.maxMB),
  audio: kindRule(FILE_KINDS.audio.maxMB),
  /** Video and web links. */
  url: z.object({ on: z.boolean().default(true) }).default({ on: true }),
  /** A Learning tabs course: what each tab takes (by tab name). A tab not listed takes what it always did. */
  tabs: z.record(z.string().trim().min(1).max(30), z.array(z.enum(TAB_ALLOW)).max(TAB_ALLOW.length)).optional(),
  /**
   * A Learning tabs course's assessments on its outline: the hierarchy levels whose items take them (1 = the top), and
   * `common` — the course's own, at the foot of its outline: `list`, its Assessments (as many as it likes), and
   * `certification`, its one certification test — `certificate`: a certificate for passing it. Not set: every level, no
   * common ones; the three not set: on.
   */
  assessments: z
    .object({
      levels: z.array(z.number().int().min(1).max(10)).max(10).default([]),
      common: z.boolean().default(false),
      list: z.boolean().optional(),
      certification: z.boolean().optional(),
      certificate: z.boolean().optional(),
    })
    .optional(),
  /**
   * MCQs on its resources (Add MCQ for staff, the quiz for students — resourceMcq.ts): a Learning tabs course, on the
   * `tabs` ticked for them (What <tab> takes, in its details); any other course, on all of them when `all`. Not set: off.
   */
  mcq: z
    .object({
      tabs: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
      all: z.boolean().default(false),
    })
    .optional(),
});
export type ResourceTypes = z.infer<typeof resourceTypesInput>;

const read = <T>(schema: z.ZodType<T>, v: unknown, fallback: T): T => {
  const r = schema.safeParse(v ?? undefined);
  return r.success ? r.data : fallback;
};
/**
 * A course's teaching elements as one flat list, in order. I Do / We Do / You Do is only how an element's hours and
 * merged grid cells are keyed underneath; every element picked now lives under `iDo`. Keep in step with the client
 * (lib/lms.ts elementsOf).
 */
export const elementsOf = (p: Pedagogy): Array<{ name: string; stage: Stage }> => {
  const out: Array<{ name: string; stage: Stage }> = [];
  for (const st of STAGES) for (const name of p[st]) if (!out.some((e) => e.name === name)) out.push({ name, stage: st });
  return out;
};
/**
 * The tabs a course's content sits in: a structure-grid course's teaching elements, else a Learning tabs course's own
 * tabs (or the usual ones). Keep in step with the client (lib/lms.ts contentTabs).
 */
export const courseTabs = (course: { layout: string; tabs: string[]; pedagogy: unknown }): string[] =>
  course.layout === 'GRID' ? elementsOf(pedagogyOf(course.pedagogy)).map((e) => e.name) : course.tabs.length ? [...course.tabs] : [...USUAL_TABS];
/**
 * The college's curriculum: how its courses run unless one says otherwise — the layout, what its outline's levels are
 * called, and the teaching elements every course gets. A course that follows it (LmsCourse.followsCurriculum) is
 * written from this, and written over again whenever it changes, so a college can settle its shape in one place.
 */
/**
 * The steps a course on the curriculum is set up through. The college keeps the ones it uses, names them its own way
 * and puts them in its own order; the course form then asks for exactly those, in that order. Each kind is a shape the
 * app knows how to ask for and show:
 *  - `details`   the course's own numbers — its category, its L–T–P–C and the regulation it is under;
 *  - `objectives` what the course sets out to do, a line each;
 *  - `units`     the syllabus proper: a title, its topics and how many periods it takes, `count` of them;
 *  - `outcomes`  what a student can do at the end, a line each (CO1, CO2 …);
 *  - `books`     the text books and the references;
 *  - `mapping`   each outcome against the programme outcomes, as a matrix.
 */
export const STEP_KINDS = ['details', 'objectives', 'units', 'outcomes', 'books', 'mapping'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export const stepInput = z.object({
  key: z.string().trim().min(1).max(40),
  kind: z.enum(STEP_KINDS),
  label: z.string().trim().min(1, 'Name the step').max(60),
  on: z.boolean().default(true),
  /** `units`: how many; `mapping`: how many programme outcomes the matrix has. */
  count: z.coerce.number().int().min(1).max(20).default(5),
});
export type CurriculumStep = z.infer<typeof stepInput>;
/** The set a college starts from — an Anna University syllabus, step for step. */
export const DEFAULT_STEPS: CurriculumStep[] = [
  { key: 'details', kind: 'details', label: 'Course details', on: true, count: 5 },
  { key: 'objectives', kind: 'objectives', label: 'Course objectives', on: true, count: 5 },
  { key: 'units', kind: 'units', label: 'Units', on: true, count: 5 },
  { key: 'outcomes', kind: 'outcomes', label: 'Course outcomes', on: true, count: 5 },
  { key: 'books', kind: 'books', label: 'Text books and references', on: true, count: 5 },
  { key: 'mapping', kind: 'mapping', label: 'CO–PO mapping', on: false, count: 12 },
];

export const curriculumInput = z.object({
  layout: z.enum(['GRID', 'TABS']).default('GRID'),
  levelNames: z.array(z.string().trim().min(1, 'Name every hierarchy level').max(30)).min(1, 'Keep at least one level').max(4).default(['Module', 'Topic']),
  /** A structure-grid curriculum's teaching elements; a Learning tabs one's tabs. */
  elements: z.array(element).max(20).default(['Learn', 'Practical', 'Practice', 'Test your skills', 'Assignment']),
  /** The steps a course on this curriculum is set up through, in the college's own order. */
  steps: z.array(stepInput).max(12).default(DEFAULT_STEPS),
  /** The programme outcomes a CO–PO mapping maps against. */
  programOutcomes: z.array(z.string().trim().min(1).max(80)).max(20).default(['PO1', 'PO2', 'PO3', 'PO4', 'PO5', 'PO6', 'PO7', 'PO8', 'PO9', 'PO10', 'PO11', 'PO12']),
  /** What a course's category may be — the college's own list (PCC, HSMC, ESC …). */
  categories: z.array(z.string().trim().min(1).max(40)).max(30).default(['HSMC', 'BSC', 'ESC', 'PCC', 'PEC', 'OEC', 'EEC']),
});

/** One course's syllabus, as the curriculum's steps ask for it. Nothing here is required: a step may be left for later. */
export const syllabusInput = z.object({
  category: z.string().trim().max(40).default(''),
  regulation: z.string().trim().max(40).default(''),
  /** Lecture, tutorial and practical periods a week, and the credits they come to. */
  ltpc: z.object({ l: z.coerce.number().min(0).max(40).default(0), t: z.coerce.number().min(0).max(40).default(0), p: z.coerce.number().min(0).max(40).default(0), c: z.coerce.number().min(0).max(40).default(0) }).default({ l: 0, t: 0, p: 0, c: 0 }),
  objectives: z.array(z.string().trim().max(500)).max(20).default([]),
  units: z.array(z.object({ title: z.string().trim().max(200).default(''), topics: z.string().trim().max(4000).default(''), periods: z.coerce.number().min(0).max(200).default(0) })).max(20).default([]),
  outcomes: z.array(z.string().trim().max(500)).max(20).default([]),
  books: z.object({ text: z.array(z.string().trim().max(300)).max(20).default([]), refs: z.array(z.string().trim().max(300)).max(20).default([]) }).default({ text: [], refs: [] }),
  /** Outcome by programme outcome: { "0": { "2": 3 } } — CO1 against PO3, strength 3. */
  mapping: z.record(z.string(), z.record(z.string(), z.coerce.number().int().min(0).max(3))).default({}),
});
export type Syllabus = z.infer<typeof syllabusInput>;
/** Whether one step of the curriculum has anything in it yet — what makes a course's setup “done”. */
export function stepFilled(step: CurriculumStep, s: Syllabus): boolean {
  switch (step.kind) {
    case 'details':
      return !!s.category || !!s.regulation || s.ltpc.l + s.ltpc.t + s.ltpc.p + s.ltpc.c > 0;
    case 'objectives':
      return s.objectives.some((x) => x.trim());
    case 'units':
      return s.units.some((u) => u.title.trim() || u.topics.trim());
    case 'outcomes':
      return s.outcomes.some((x) => x.trim());
    case 'books':
      return s.books.text.some((x) => x.trim()) || s.books.refs.some((x) => x.trim());
    default:
      return Object.values(s.mapping).some((row) => Object.values(row).some(Boolean));
  }
}
/** A course's syllabus is done when every step the college keeps switched on has been filled. */
export const syllabusDone = (c: { followsCurriculum: boolean; syllabus: unknown }, curriculum: Curriculum) =>
  !c.followsCurriculum || curriculum.steps.filter((x) => x.on).every((step) => stepFilled(step, syllabusOf(c.syllabus)));

export const syllabusOf = (v: unknown): Syllabus => read(syllabusInput, v ?? {}, syllabusInput.parse({}));
export type Curriculum = z.infer<typeof curriculumInput>;
export const DEFAULT_CURRICULUM: Curriculum = curriculumInput.parse({});
/** What a course following the curriculum is written with. */
export const curriculumData = (c: Curriculum) => ({
  layout: c.layout,
  levelNames: c.levelNames,
  tabs: c.layout === 'TABS' ? c.elements : [],
  pedagogy: (c.layout === 'GRID' ? { iDo: c.elements, weDo: [], youDo: [] } : { iDo: [], weDo: [], youDo: [] }) as unknown as Prisma.InputJsonValue,
});
export const pedagogyOf = (v: unknown): Pedagogy => (v ? read(pedagogyInput, v, DEFAULT_PEDAGOGY) : { iDo: [], weDo: [], youDo: [] });
export const resourceTypesOf = (v: unknown): ResourceTypes => read(resourceTypesInput, v ?? {}, resourceTypesInput.parse({}));
/**
 * Whether a resource (by its element — its tab) has MCQs: a Learning tabs course, when its tab is ticked for them; any
 * other course, when its MCQs are on at all. The resource list sends it as each one's `mcqOn` (content.ts).
 */
export const mcqRule = (course: { layout: string; resourceTypes: unknown }) => {
  const m = resourceTypesOf(course.resourceTypes).mcq;
  return (element: string | null | undefined) => !!m && (course.layout === 'TABS' ? !!element && m.tabs.includes(element) : m.all);
};

/**
 * Whether a Learning tabs course's tab (a resource's or exercise's element) takes this kind of thing. A tab of work
 * (Assignment, Assessment, Mock): its one kind. Any other: as its course form sets it — else everything — never
 * assignments or assessments when the course has a tab of their own for them. Not a Learning tabs course, or no tab:
 * yes. The client keeps the same rule (lib/lms.ts tabTakes).
 */
export function tabTakes(course: { layout: string; resourceTypes: unknown; tabs: string[] }, tab: string | null | undefined, what: TabAllow) {
  if (course.layout !== 'TABS' || !tab) return true;
  // The certification test's mark (a common assessment of the course's own, not a tab): an assessment, nothing else.
  if (tab === CERTIFICATION) return what === 'assessment';
  // A tab of work holds its one kind, always (Mock's assessments are its mock tests).
  const work = WORK_TABS[tab];
  if (work) return what === work;
  const set = resourceTypesOf(course.resourceTypes).tabs?.[tab];
  // A tab set to hold nothing but work is a tab of its own for it (Practical, Practice): it keeps what it takes.
  const workOnly = !!set && set.length > 0 && !set.some((k) => k !== 'assignment' && k !== 'assessment');
  if (workOnly) return set!.includes(what);
  // Work with a tab of its own isn't taken under any other.
  const tabs: readonly string[] = course.tabs.length ? course.tabs : USUAL_TABS;
  if (what === 'assignment' && tabs.includes('Assignment')) return false;
  if (what === 'assessment' && tabs.includes('Assessment')) return false;
  return set ? set.includes(what) : true;
}

/** Which I Do file kind a file name is (null: none of them). */
export function fileKindOf(name: string): FileKind | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return (Object.keys(FILE_KINDS) as FileKind[]).find((k) => (FILE_KINDS[k].exts as readonly string[]).includes(ext)) ?? null;
}

/** Planned hours by element, for each stage. */
const stageHours = z.record(z.string().trim().min(1).max(60), z.coerce.number().min(0).max(500)).default({});
export const hoursInput = z.object({ iDo: stageHours, weDo: stageHours, youDo: stageHours });
export type Hours = z.infer<typeof hoursInput>;
export const hoursOf = (v: unknown): Hours => read(hoursInput, v ?? {}, { iDo: {}, weDo: {}, youDo: {} });
export const totalHours = (h: Hours) => STAGES.reduce((n, s) => n + Object.values(h[s]).reduce((a, b) => a + b, 0), 0);

export const languagesInput = z.array(z.enum(TECH)).max(TECH.length).default([]);

/**
 * Which of the course's own tabs (teaching elements) an exercise is listed under in Grades and Reports — the tab it was
 * made under; one made without a tab (a common exercise, or one added on a module or topic) goes under the tab that
 * holds its kind: the work tab named for it (Assessment, Assignment), else one set to hold only work of that kind
 * (Test your skill, Practice), else any that takes it. So every assessment shows, however it was made.
 */
export function activityNamer(course: { layout: string; tabs: string[]; pedagogy: unknown; resourceTypes: unknown }) {
  const tabs = courseTabs(course);
  const set = resourceTypesOf(course.resourceTypes).tabs ?? {};
  const holder = (what: 'assignment' | 'assessment') =>
    tabs.find((t) => WORK_TABS[t] === what) ??
    tabs.find((t) => !!set[t]?.length && set[t]!.every((k) => k === 'assignment' || k === 'assessment') && set[t]!.includes(what)) ??
    tabs.find((t) => set[t]?.includes(what)) ??
    (what === 'assessment' ? 'Assessment' : 'Assignment');
  const name = (act: { element: string | null; kind: string }) => (act.element && tabs.includes(act.element) ? act.element : holder(act.kind === 'ASSESSMENT' ? 'assessment' : 'assignment'));
  /** The names in use, in the course's tab order (a fallback name last). */
  const order = (names: string[]) => [...new Set(names)].sort((a, b) => (tabs.indexOf(a) < 0 ? 999 : tabs.indexOf(a)) - (tabs.indexOf(b) < 0 ? 999 : tabs.indexOf(b)));
  return { name, order };
}
