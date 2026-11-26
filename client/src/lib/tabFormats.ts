/**
 * The formats of a Learning tabs course's ten tabs: which sections each tab's page has, and what kind each section is.
 * Staff fill them in (components/lms/TabPage.tsx, TabPageEditor); students read them, and answer the questions in them
 * for themselves — nothing they answer is kept. An empty section isn't shown. The server stores a page as its sections'
 * values (server/src/modules/lms/tabs.ts), so a section's key must not change once pages use it.
 *
 *   text      paragraphs (a blank line starts a new one)
 *   line      one line (Time: "O(n)", Challenge: the badge)
 *   points    one point a line: as highlighted cards, a ticked list or bullets
 *   code      a program: its language, the code, and a note under it
 *   examples  several programs, each with a line saying what it does
 *   versus    Before (words) and After (code)
 *   diagram   a drawing in plain text (boxes and arrows), kept as typed
 *   flow      steps from Start to End
 *   table     a table: the first row names the columns
 *   steps     numbered steps, each with a title, words and code (Deep: a level too)
 *   qa        questions and answers; `reveal`: the answer shows when tapped
 *   pitfalls  wrong way, right way, and why
 *   cards     flashcards: front, back and a level
 *   mcq       questions with four choices and a right one, a hint and the answer explained; `timed`: seconds each
 *   blanks    code with [1], [2] … to fill from a list of words
 *   animation an animation students play step by step, in a large window — a block of its own, made in the Animation
 *             studio and put on the page by its Publish to page; a page can have several ("animation", "animation2" …)
 *
 * Any part can also have an animation under it ("View animation"): the page's `_anim`, part key → the animation
 * (components/lms/TabPage.tsx). Keys starting with _ are the page's own (its order, its animations).
 */
import type { IconName } from './icons';

export type PointsLook = 'callout' | 'check' | 'bullets';
export type Section =
  | { key: string; title: string; kind: 'text' | 'line' | 'diagram' | 'flow' | 'cards' | 'blanks' | 'versus' | 'pitfalls' | 'examples' | 'tryit' | 'animation'; hint?: string }
  | { key: string; title: string; kind: 'points'; look: PointsLook; hint?: string }
  | { key: string; title: string; kind: 'code'; hint?: string }
  | { key: string; title: string; kind: 'table'; columns: string[]; hint?: string }
  | { key: string; title: string; kind: 'steps'; levels?: boolean; hint?: string }
  | { key: string; title: string; kind: 'qa'; reveal?: boolean; ask?: string; answer?: string; hint?: string }
  | { key: string; title: string; kind: 'mcq'; timed?: boolean; tries?: number; hint?: string };

export type TabFormat = { tab: string; title: string; icon: IconName; blurb: string; sections: Section[] };

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'] as const;
export type Level = (typeof LEVELS)[number];

// What each kind of section holds.
/** A program: its language, the code, what running it prints (optional — shown as Output under it) and a note. */
export type CodeValue = { lang: string; code: string; note: string; output?: string };
export type Example = { text: string; code: string };
/** Try it yourself (W3Schools' way): what to try, and code students open in an editor and run — in its own language, or the page's. */
export type TryItem = { task: string; lang: string; code: string };
export type Versus = { before: string; after: string };
export type Step = { title: string; text: string; code: string; level?: Level | '' };
export type Qa = { q: string; a: string };
export type Pitfall = { wrong: string; right: string; why: string };
export type Card = { front: string; back: string; level: Level | '' };
export type Mcq = { q: string; options: string[]; answer: number; hint: string; explain: string; level: Level | '' };
export type Blank = { ask: string; code: string; options: string[]; answers: string[]; hint: string };
export type TableValue = string[][];
/** An animation on a page: the studio's project, and its title (shown on the link). */
export type AnimationRef = { id: string; title: string };
export type PageContent = Record<string, unknown>;

export const TAB_FORMATS: TabFormat[] = [
  {
    tab: 'Learn',
    title: 'Learn',
    icon: 'book',
    blurb: 'The topic taught plainly: what it is, how it’s written, examples and a summary',
    sections: [
      { key: 'intro', title: 'Introduction', kind: 'text' },
      { key: 'useWhen', title: 'When to use it', kind: 'points', look: 'callout', hint: 'One a line, e.g. “When you want programs that run very fast.”' },
      { key: 'syntax', title: 'Syntax', kind: 'code' },
      { key: 'examples', title: 'Examples', kind: 'examples' },
      { key: 'sample', title: 'Sample program', kind: 'code' },
      { key: 'tryIt', title: 'Try it yourself', kind: 'tryit' },
      { key: 'notes', title: 'Important notes', kind: 'points', look: 'bullets' },
      { key: 'summary', title: 'Summary', kind: 'points', look: 'check' },
    ],
  },
  {
    tab: 'Why',
    title: 'Why it matters',
    icon: 'help',
    blurb: 'Why the topic exists: the problem it solves, before and after, and where it’s used',
    sections: [
      { key: 'bigIdea', title: 'The big idea', kind: 'text' },
      { key: 'scenario', title: 'The scenario', kind: 'text' },
      { key: 'problem', title: 'The problem', kind: 'text' },
      { key: 'solution', title: 'The solution', kind: 'text' },
      { key: 'versus', title: 'Before vs after', kind: 'versus' },
      { key: 'enables', title: 'What it enables', kind: 'text' },
      { key: 'realLife', title: 'Real-life example', kind: 'text' },
      { key: 'takeaways', title: 'Key takeaways', kind: 'points', look: 'check' },
    ],
  },
  {
    tab: 'Deep',
    title: 'Deep dive',
    icon: 'layers',
    blurb: 'The full picture: a mental model, a build-up from basics to expert, what’s under the hood, myths and pitfalls',
    sections: [
      { key: 'whatIs', title: 'What is it?', kind: 'text' },
      { key: 'whyMatters', title: 'Why it matters', kind: 'text' },
      { key: 'whereFits', title: 'Where it fits', kind: 'text' },
      { key: 'model', title: 'Mental model', kind: 'text', hint: 'The core idea, and “think of it like …”' },
      { key: 'modelDiagram', title: 'Mental model — diagram', kind: 'diagram' },
      { key: 'buildUp', title: 'Build-up', kind: 'steps', levels: true },
      { key: 'hood', title: 'Under the hood', kind: 'text', hint: 'Why it was designed this way' },
      { key: 'hoodDiagram', title: 'Under the hood — diagram', kind: 'diagram' },
      { key: 'myths', title: 'Myth busters', kind: 'qa', reveal: true, ask: 'Common belief', answer: 'Reality' },
      { key: 'expert', title: 'Expert zone', kind: 'points', look: 'bullets' },
      { key: 'whenNot', title: 'When not to use', kind: 'points', look: 'bullets' },
      { key: 'production', title: 'Production patterns', kind: 'points', look: 'bullets' },
      { key: 'connections', title: 'Connections', kind: 'points', look: 'bullets' },
      { key: 'pitfalls', title: 'Common pitfalls', kind: 'pitfalls' },
      { key: 'takeaways', title: 'Key takeaways', kind: 'points', look: 'check' },
    ],
  },
  {
    tab: 'Visual',
    title: 'Visual explanation',
    icon: 'image',
    blurb: 'The topic as pictures: a concept flow, a program run step by step, and a visual quiz',
    sections: [
      { key: 'flow', title: 'Concept flow', kind: 'flow' },
      { key: 'sample', title: 'Execution sample', kind: 'code' },
      { key: 'execution', title: 'Execution table', kind: 'table', columns: ['Step', 'Action', 'Explanation', 'Output'] },
      { key: 'tracker', title: 'Variable tracker', kind: 'table', columns: ['Variable', 'Start', 'After step 1', 'Final'] },
      { key: 'moments', title: 'Key moments', kind: 'qa' },
      { key: 'quiz', title: 'Visual quiz', kind: 'mcq' },
      { key: 'snapshot', title: 'Concept snapshot', kind: 'points', look: 'check' },
      { key: 'transcript', title: 'Full transcript', kind: 'text' },
    ],
  },
  {
    tab: 'Try',
    title: 'Try it',
    icon: 'code',
    blurb: 'Short tasks: fill the blanks in a program from a list of words, and check',
    sections: [{ key: 'tasks', title: 'Practice tasks', kind: 'blanks' }],
  },
  {
    tab: 'Challenge',
    title: 'Challenge',
    icon: 'trophy',
    blurb: 'Problems against the clock, two tries each — get them all right for the badge',
    sections: [
      { key: 'badge', title: 'Badge', kind: 'line', hint: 'What getting them all right earns, e.g. “C Language Mastery”' },
      { key: 'problems', title: 'Problems', kind: 'mcq', timed: true, tries: 2 },
    ],
  },
  {
    tab: 'Project',
    title: 'Hands-on project',
    icon: 'folder',
    blurb: 'Build something small, step by step: the scenario, the goal, and each step’s code',
    sections: [
      { key: 'scenario', title: 'Scenario', kind: 'text' },
      { key: 'goal', title: 'Goal', kind: 'text' },
      { key: 'learn', title: 'What you’ll learn', kind: 'points', look: 'check' },
      { key: 'realWorld', title: 'Why this matters — real world', kind: 'text' },
      { key: 'career', title: 'Why this matters — career', kind: 'text' },
      { key: 'steps', title: 'Steps', kind: 'steps' },
    ],
  },
  {
    tab: 'Recall',
    title: 'Recall & review',
    icon: 'brain',
    blurb: 'Quick revision: flashcards, a micro quiz and prompts to recall',
    sections: [
      { key: 'cards', title: 'Flashcards', kind: 'cards' },
      { key: 'quiz', title: 'Micro quiz', kind: 'mcq' },
      { key: 'prompts', title: 'Recall prompts', kind: 'points', look: 'bullets' },
    ],
  },
  {
    tab: 'Time',
    title: 'Time complexity',
    icon: 'clock',
    blurb: 'How the work grows with the input: the operations that repeat, a growth table and the final complexity',
    sections: [
      { key: 'bigO', title: 'Time complexity', kind: 'line', hint: 'e.g. O(n)' },
      { key: 'understanding', title: 'Understanding time complexity', kind: 'text' },
      { key: 'scenario', title: 'Scenario under consideration', kind: 'code' },
      { key: 'repeating', title: 'Identify repeating operations', kind: 'text' },
      { key: 'growth', title: 'How execution grows with input', kind: 'table', columns: ['Input size (n)', 'Approx. operations'] },
      { key: 'final', title: 'Final time complexity', kind: 'text' },
      { key: 'mistake', title: 'Common mistake', kind: 'pitfalls' },
      { key: 'interview', title: 'Interview connect', kind: 'text' },
      { key: 'selfCheck', title: 'Self-check', kind: 'text' },
    ],
  },
  {
    tab: 'Practice',
    title: 'Practice',
    icon: 'dumbbell',
    blurb: 'Questions to check yourself, one at a time, with the answer explained',
    sections: [{ key: 'questions', title: 'Practice questions', kind: 'mcq', tries: 3 }],
  },
  {
    // No page parts: its assignments are the work students hand in (element "Assignment") — + Assignment opens the form.
    tab: 'Assignment',
    title: 'Assignments',
    icon: 'edit',
    blurb: 'Work students hand in — questions, a written answer or a file, marked by the teacher',
    sections: [],
  },
  {
    // No page parts: its assessments are tests (element "Assessment") — + Assessment opens the form.
    tab: 'Assessment',
    title: 'Assessments',
    icon: 'circleCheck',
    blurb: 'Tests with marks and a time limit — MCQ, programs, or both',
    sections: [],
  },
  {
    // No page parts: its mock tests are assessments (element "Mock"), made with the usual exercise form — marks, time
    // limit, dates, security — then their questions added on the exercise's page.
    tab: 'Mock',
    title: 'Mock test',
    icon: 'clipboard',
    blurb: 'Tests like the real one — MCQ or programming, with marks, a time limit, dates and security',
    sections: [],
  },
];

/** A tab a course adds of its own: a plain page — its words, key points, an example and a summary. */
const OWN_TAB: Pick<TabFormat, 'icon' | 'blurb' | 'sections'> = {
  icon: 'tag',
  blurb: 'A tab of the course’s own: write its page, and add files and work to it',
  sections: [
    { key: 'intro', title: 'Introduction', kind: 'text' },
    { key: 'points', title: 'Key points', kind: 'points', look: 'bullets' },
    { key: 'example', title: 'Example', kind: 'code' },
    { key: 'summary', title: 'Summary', kind: 'points', look: 'check' },
  ],
};
export const isOwnTab = (tab: string) => !TAB_FORMATS.some((f) => f.tab === tab);
export const formatOf = (tab: string): TabFormat => TAB_FORMATS.find((f) => f.tab === tab) ?? { tab, title: tab, ...OWN_TAB };

/** Whether a section has anything in it (an empty one isn't shown, nor counted). */
export function filled(s: Section, v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === 'string') return v.trim().length > 0;
  if (Array.isArray(v)) return v.some((x) => (typeof x === 'string' ? x.trim() : Array.isArray(x) ? x.some((c) => String(c).trim()) : x && Object.values(x as object).some((y) => (Array.isArray(y) ? y.some((z) => String(z).trim()) : String(y ?? '').trim()))));
  if (s.kind === 'code') return !!(v as CodeValue).code?.trim();
  if (s.kind === 'animation') return !!(v as AnimationRef).id;
  if (s.kind === 'versus') return !!((v as Versus).before?.trim() || (v as Versus).after?.trim());
  return Object.values(v as object).some((y) => String(y ?? '').trim());
}
export const hasPage = (tab: string, content: PageContent | undefined) =>
  !!content && (formatOf(tab).sections.some((s) => filled(s, content[s.key])) || Object.keys(content).some((k) => /^animation\d*$/.test(k) && !!(content[k] as AnimationRef | null)?.id));
