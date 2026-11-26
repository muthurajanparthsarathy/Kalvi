/**
 * LMS — a We Do / You Do question: its types and what each takes — as the question form sends it (questionInput), as
 * stored (questionData) and as shown (questionView: staff see everything; students get no right answers, model answer,
 * solution or teacher-only hints until results are open, and an ordering's items and a matching's right-hand sides
 * come shuffled).
 *
 * Types: SINGLE (one right choice), MULTIPLE (several), DROPDOWN (one, picked from a list), TRUE_FALSE, SHORT (accepted
 * answers, or marked by hand), LONG (an essay — with a model answer for whoever marks it), NUMERIC (a number, ± a
 * tolerance), MATCHING (pairs to match), ORDERING (items to put in order), CODE (a program, with test cases — sample ones
 * shown as examples, hidden ones run but not shown) and FILE (files uploaded, of the kinds and sizes it allows). Any of
 * them may have a picture, and may be required.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { storage } from '../../services/storage.js';
import { optText } from './common.js';
import { DIFFICULTIES } from './plan.js';

export const QUESTION_TYPES = ['SINGLE', 'MULTIPLE', 'DROPDOWN', 'TRUE_FALSE', 'SHORT', 'LONG', 'NUMERIC', 'MATCHING', 'ORDERING', 'CODE', 'FILE'] as const;
export type QType = (typeof QUESTION_TYPES)[number];
import { LANGUAGES } from './setup.js';
export { LANGUAGES };
/** The kinds of file a FILE question may take, by extension. */
export const FILE_TYPES = {
  pdf: ['pdf'],
  docx: ['doc', 'docx'],
  xlsx: ['xls', 'xlsx', 'csv'],
  pptx: ['ppt', 'pptx'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
  zip: ['zip', 'rar', '7z'],
  txt: ['txt', 'md'],
  mp4: ['mp4', 'mov', 'webm'],
} as const;
export type FileType = keyof typeof FILE_TYPES;
const FILE_KEYS = Object.keys(FILE_TYPES) as [FileType, ...FileType[]];

const link = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => !v || /^https?:\/\/\S+$/i.test(v), 'Paste a full link, starting with https://');
/** A program's language — or `web`: a page in HTML, CSS and JavaScript, shown in a preview and marked by hand (SmartCliff LMS's frontend editor). */
export const CODE_LANGUAGES = [...LANGUAGES, 'web'] as const;
/** The types a function based question's contract can use (client lib/codefn.ts generates the starter from them). */
export const FN_TYPES = ['int', 'long', 'double', 'boolean', 'string', 'int[]', 'double[]', 'string[]'] as const;
const codeConfig = z.object({
  language: z.enum(CODE_LANGUAGES),
  starter: z.string().max(20000).default(''),
  /** What the program is given (stdin) and must print (stdout). Sample: shown as an example · hidden: run, not shown. */
  tests: z
    .array(
      z.object({
        input: z.string().max(5000).default(''),
        output: z.string().max(5000),
        sample: z.boolean().default(false),
        hidden: z.boolean().default(false),
        /** Why this case is here — shown with a sample, kept back with a hidden one. */
        note: z.string().trim().max(500).default(''),
      }),
    )
    .max(20, 'Up to 20 test cases')
    .default([]),
  title: z.string().trim().max(200).default(''),
  /** An example of the input and output, shown to students — never run or marked. */
  sampleInput: z.string().max(5000).default(''),
  sampleOutput: z.string().max(5000).default(''),
  /** How students' code is run: 'function' (they fill in a function) | 'starter' (they get the whole file). */
  mode: z.enum(['function', 'starter']).nullish(),
  /** Function based: the contract its starter is generated from (client lib/codefn.ts generates the file). */
  fn: z
    .object({
      name: z.string().trim().max(60).regex(/^[A-Za-z_]\w*$/, 'Letters, numbers and _ only, not starting with a number').or(z.literal('')),
      returns: z.enum(FN_TYPES),
      params: z
        .array(z.object({ name: z.string().trim().min(1).max(40).regex(/^[A-Za-z_]\w*$/, 'Letters, numbers and _ only'), type: z.enum(FN_TYPES) }))
        .max(8, 'Up to 8 parameters')
        .default([]),
    })
    .nullish(),
  constraints: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  /** `show`: students see it; otherwise it's the teacher's note. */
  hints: z.array(z.object({ text: z.string().trim().min(1).max(2000), show: z.boolean().default(true) })).max(10).default([]),
  /** The teacher's solution — never shown to students. */
  solution: z.string().max(20000).default(''),
  /** The problem on another site, opened from the question. */
  link: link.default(''),
});
export type CodeConfig = z.infer<typeof codeConfig>;
const both = 'Fill in both sides of every pair';
const matchingConfig = z.object({
  pairs: z
    .array(z.object({ id: z.string().trim().min(1).max(20), left: z.string().trim().min(1, both).max(500), right: z.string().trim().min(1, both).max(500) }))
    .min(2, 'Give at least two pairs')
    .max(12, 'Up to 12 pairs'),
});
const numericConfig = z.object({ tolerance: z.coerce.number().min(0).max(1e9).default(0) });
const essayConfig = z.object({ modelAnswer: z.string().trim().max(10000).default('') });
const fileConfig = z.object({
  file: z.object({
    multiple: z.boolean().default(false),
    maxFiles: z.coerce.number().int().min(1).max(10).default(1),
    maxMB: z.coerce.number().int().min(1).max(10).default(10),
    types: z.array(z.enum(FILE_KEYS)).min(1, 'Pick at least one kind of file').max(8),
  }),
});
export type FileRule = z.infer<typeof fileConfig>['file'];
const CONFIG: Partial<Record<QType, z.ZodTypeAny>> = { CODE: codeConfig, MATCHING: matchingConfig, NUMERIC: numericConfig, LONG: essayConfig, FILE: fileConfig };
const CHOICES: QType[] = ['SINGLE', 'MULTIPLE', 'DROPDOWN', 'ORDERING'];

/** A question's own fields, before its per-type checks (bank.ts extends these for a question kept outside an exercise). */
export const questionFields = z.object({
  type: z.enum(QUESTION_TYPES),
  // Written with a toolbar: the words are capped at 5,000 in the editor, the markup around them needs room too.
  prompt: z.string().trim().min(1, 'Write the question').max(20000),
  /** SINGLE / MULTIPLE / DROPDOWN: the choices · ORDERING: the items, in the right order. */
  options: z.array(z.object({ id: z.string().trim().min(1).max(20), text: z.string().trim().min(1, 'Fill in every choice').max(500) })).max(12).default([]),
  /** SINGLE / DROPDOWN / TRUE_FALSE: the right option's id · MULTIPLE: the right ids · SHORT: accepted answers (none = marked by hand) · NUMERIC: the number. */
  answer: z.union([z.string().trim().max(500), z.array(z.string().trim().max(500)).max(20)]).nullish(),
  marks: z.coerce.number().min(0).max(100).default(1),
  /** A level-based plan counts and marks questions by it. */
  difficulty: z.enum(DIFFICULTIES).nullish(),
  explanation: optText(2000),
  /** By type — CODE, MATCHING, NUMERIC, LONG, FILE (see CONFIG). */
  config: z.record(z.string(), z.unknown()).nullish(),
  /** Its picture's place and size (the picture itself is uploaded on its own). */
  image: z.object({ align: z.enum(['left', 'center', 'right']).default('center'), size: z.coerce.number().int().min(10).max(100).default(60) }).nullish(),
  /** It must be answered before the work is handed in. */
  required: z.boolean().default(false),
});
export type QuestionFields = z.infer<typeof questionFields>;

/** The per-type rules every question follows, wherever it is written (an exercise's, or the question bank's). */
export const checkQuestion = (v: QuestionFields, c: z.RefinementCtx) => {
  const ids = v.options.map((o) => o.id);
  if (CHOICES.includes(v.type) && v.options.length < 2) c.addIssue({ code: 'custom', path: ['options'], message: v.type === 'ORDERING' ? 'Give at least two items' : 'Give at least two choices' });
  if (new Set(ids).size !== ids.length) c.addIssue({ code: 'custom', path: ['options'], message: 'Choices repeat' });
  if ((v.type === 'SINGLE' || v.type === 'DROPDOWN') && (typeof v.answer !== 'string' || !ids.includes(v.answer))) c.addIssue({ code: 'custom', path: ['answer'], message: 'Mark the right answer' });
  // True / False has its own two choices (TF below), whatever comes in `options`.
  if (v.type === 'TRUE_FALSE' && v.answer !== 'T' && v.answer !== 'F') c.addIssue({ code: 'custom', path: ['answer'], message: 'Pick True or False' });
  if (v.type === 'MULTIPLE' && (!Array.isArray(v.answer) || !v.answer.length || v.answer.some((x) => !ids.includes(x)))) c.addIssue({ code: 'custom', path: ['answer'], message: 'Mark the right answers' });
  if (v.type === 'NUMERIC' && !(typeof v.answer === 'string' && v.answer.trim() !== '' && Number.isFinite(Number(v.answer)))) c.addIssue({ code: 'custom', path: ['answer'], message: 'Give the right number' });
  const schema = CONFIG[v.type];
  if (!schema) return;
  if (v.type === 'CODE' && !v.config) return c.addIssue({ code: 'custom', path: ['config'], message: 'Pick the language' });
  const r = schema.safeParse(v.config ?? {});
  if (!r.success) for (const i of r.error.issues) c.addIssue({ code: 'custom', path: ['config', ...i.path], message: i.message });
};

/** Its `config` filled in by its type's own schema (so every stored question has the same shape). */
export const withConfig = <T extends QuestionFields>(v: T) => {
  const schema = CONFIG[v.type];
  return { ...v, config: schema ? (schema.parse(v.config ?? {}) as Record<string, unknown>) : null };
};

export const questionInput = questionFields.superRefine(checkQuestion).transform(withConfig);
export type QuestionInput = z.infer<typeof questionInput>;

type Option = { id: string; text: string };
/** True / False always has the same two choices. */
const TF: Option[] = [
  { id: 'T', text: 'True' },
  { id: 'F', text: 'False' },
];

/** The question as stored (marks: the caller's — the plan may set them). */
export function questionData(v: QuestionInput) {
  const options = v.type === 'TRUE_FALSE' ? TF : CHOICES.includes(v.type) ? v.options : [];
  const answer =
    v.type === 'SHORT'
      ? (Array.isArray(v.answer) ? v.answer : v.answer ? [v.answer] : []).map((x) => x.trim()).filter(Boolean)
      : v.type === 'NUMERIC'
        ? String(Number(v.answer))
        : v.type === 'SINGLE' || v.type === 'DROPDOWN' || v.type === 'TRUE_FALSE' || v.type === 'MULTIPLE'
          ? (v.answer ?? null)
          : null;
  const config = { ...(v.config ?? {}), ...(v.image ? { image: v.image } : {}) };
  return {
    type: v.type,
    prompt: v.prompt,
    options: options as unknown as Prisma.InputJsonValue,
    answer: answer == null ? Prisma.DbNull : (answer as Prisma.InputJsonValue),
    marks: v.marks,
    difficulty: v.difficulty ?? null,
    explanation: v.explanation,
    config: Object.keys(config).length ? (config as Prisma.InputJsonValue) : Prisma.DbNull,
    required: v.required,
  };
}

/** The same shuffle every time for a question (so a student's page doesn't reorder), never the right order itself. */
export function shuffled<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  if (out.length > 1 && out.every((x, i) => x === items[i])) out.push(out.shift()!);
  return out;
}

type Stored = { id: string; type: string; prompt: string; options: unknown; answer: unknown; marks: number; difficulty: string | null; explanation: string | null; config: unknown; required: boolean; imageKey: string | null; imageName: string | null };
type Pair = { id: string; left: string; right: string };
export const configOf = (q: { config: unknown }) => (q.config ?? {}) as Record<string, unknown> & { pairs?: Pair[]; tolerance?: number; modelAnswer?: string; file?: FileRule; image?: { align: string; size: number } };

/** A question as shown — `withAnswers`: its right answers (staff, or a student once results are open); `staff`: everything. */
export async function questionView(q: Stored, { withAnswers, staff }: { withAnswers: boolean; staff: boolean }) {
  const cfg = configOf(q);
  const options = (q.options as Option[] | null) ?? [];
  const pairs = cfg.pairs ?? [];
  const code = q.type === 'CODE' ? (cfg as unknown as CodeConfig) : null;
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    // An ordering's items are its answer — students get them shuffled.
    options: q.type === 'ORDERING' && !staff ? shuffled(options, q.id) : options,
    marks: q.marks,
    difficulty: q.difficulty,
    required: q.required,
    image: q.imageKey ? { url: await storage.signedUrl(q.imageKey, 2 * 3600, q.imageName ?? undefined).catch(() => null), name: q.imageName, align: cfg.image?.align ?? 'center', size: cfg.image?.size ?? 60 } : null,
    /** CODE: language, starter code, test cases and the problem's extras — no solution or teacher-only hints for students. */
    // A hidden test's input and output stay here: programs run on the server (code.ts), which says only whether it passed.
    config: code ? (staff ? code : { language: code.language, starter: code.starter, tests: (code.tests ?? []).map((t) => (t.hidden ? { input: '', output: '', sample: false, hidden: true, note: '' } : t)), title: code.title ?? '', sampleInput: code.sampleInput ?? '', sampleOutput: code.sampleOutput ?? '', mode: code.mode ?? null, constraints: code.constraints ?? [], hints: (code.hints ?? []).filter((x) => x.show), link: code.link ?? '' }) : null,
    /** MATCHING: the left-hand sides (with their right ones when the answers show), and the right-hand sides shuffled. */
    pairs: q.type === 'MATCHING' ? (withAnswers ? pairs : pairs.map(({ id, left }) => ({ id, left, right: '' }))) : null,
    choices: q.type === 'MATCHING' ? shuffled(pairs.map((p) => ({ id: p.id, text: p.right })), q.id) : null,
    tolerance: q.type === 'NUMERIC' ? (cfg.tolerance ?? 0) : null,
    fileRule: q.type === 'FILE' ? (cfg.file ?? null) : null,
    ...(withAnswers
      ? {
          answer: q.type === 'ORDERING' ? options.map((o) => o.id) : (q.answer as string | string[] | null),
          explanation: q.explanation,
          modelAnswer: q.type === 'LONG' ? cfg.modelAnswer || null : null,
        }
      : {}),
  };
}

/** A hand-in's files for its FILE questions, with links to open them. */
export type StoredFile = { key: string; name: string; size: number };
export async function filesView(files: unknown) {
  const all = (files ?? {}) as Record<string, StoredFile[]>;
  const out: Record<string, Array<{ name: string; size: number; url: string | null }>> = {};
  for (const [qid, list] of Object.entries(all)) out[qid] = await Promise.all(list.map(async (f) => ({ name: f.name, size: f.size, url: await storage.signedUrl(f.key, 2 * 3600, f.name).catch(() => null) })));
  return out;
}

/** Whether a file is of the kinds a FILE question takes. */
export const fileAllowed = (rule: FileRule, name: string) => {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return rule.types.some((t) => (FILE_TYPES[t] as readonly string[]).includes(ext));
};
