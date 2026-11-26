/**
 * Topic → editable animation, by rules (no AI service):
 *   1. analyse the title, description and script (analyze.ts);
 *   2. pick a template: the teacher's choice, else the best keyword match whose needs the text meets;
 *   3. the template builds a scene-by-scene storyboard of ordinary objects with animation presets;
 *   4. scene lengths are fitted towards the duration asked for (timings scale with them);
 *   5. no template fits → a basic storyboard of the teacher's own sentences, clearly labelled as such — or, when there's
 *      too little text to build even that, a request for an outline (NeedsOutline). Nothing is made up.
 */
import { newDoc } from '../factory.js';
import { themeOf } from '../themes.js';
import { docDuration } from '../timeline.js';
import type { AnimationDoc, Aspect, Scene, ThemeId } from '../types.js';
import { analyze, clean, keywordScore, programmingContext, type GenInput } from './analyze.js';
import { bulletScene, titleScene } from './compose.js';
import { getTemplate, listTemplates, type BuildContext } from './registry.js';
import { buildFromPlan, type ScenePlan } from './plan.js';
import { tracePython, type Trace } from './trace/python.js';
import { recipeFor, standardRecipe } from './trace/recipes.js';
import { traceScenes, type Picture, type ProgramInfo } from './trace/scenes.js';
import { loopSumOf } from './programming.js';
import './general.js';
// Data structures and algorithms, step by step from a short sentence (sorting, searching, stack, queue and linked list
// replace the older ones; trees, heaps, graphs and hashing are new).
import './dsa/arrays.js';
import './dsa/linear.js';
import './dsa/trees.js';
import './dsa/graphs.js';
import './dsa/weighted.js';
import './dsa/avl.js';

export class NeedsOutline extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NeedsOutline';
  }
}

export type GenerateOptions = GenInput & {
  aspect: Aspect;
  theme: ThemeId;
  fields?: Record<string, string>;
  maxSec?: number;
  /** Explanation steps drafted by the local AI: they become the lesson's explanation scenes. */
  explain?: string[];
  /** A scene-by-scene plan ("follow my description"): built as is, instead of a template. */
  plan?: ScenePlan;
  /** A program the AI wrote and the engine ran (trace/python.ts): its run, step by step, instead of a template. */
  program?: ProgramInfo & { trace: Trace; by?: 'rules'; id?: string };
  /** The teacher's pictures, by name: a program's list items with these names are drawn as the pictures. */
  pictures?: Picture[];
  /** The teacher asked for no code on screen ("no code", "code venam"): the steps are shown in boxes and words only. */
  noCode?: boolean;
};
export type GenerateResult = { doc: AnimationDoc; template: string; mode: 'rules' | 'basic' | 'llm'; notes: string[]; scores: Array<{ id: string; score: number }> };

/** Minimum keyword score for an automatic pick. */
const MATCH_MIN = 3;

export function pickTemplate(input: GenInput) {
  const a = analyze(input);
  const scores = listTemplates()
    .map((t) => {
      let score = t.ready && !t.ready(a, {}) ? 0 : (t.match?.(a, input) ?? 0);
      // A programming template explains programming: without signs the text is about it, its fit counts for half.
      // Specific terms ("binary search", "linked list") count again: one of them is a clear sign on its own.
      if (t.category === 'programming') score = programmingContext(a, input.title, t.strong) ? score + keywordScore(a, input.title, t.strong ?? []) + (a.code.length ? 0.5 : 0) : score / 2;
      return { id: t.id, score };
    })
    .sort((x, y) => y.score - x.score);
  // Adding up the teacher's own numbers in a loop: the loop template, which works out every pass (unless the text asks
  // for something else the rules can run — Fibonacci, an average …).
  const recipe = recipeFor(a.text);
  if (loopSumOf(a.text) && (!recipe || recipe.id === 'sum')) return { a, scores, best: 'for-loop' };
  return { a, scores, best: scores[0] && scores[0].score >= MATCH_MIN ? scores[0].id : null };
}

/** Stretch or shrink a scene, and every time inside it, by k. */
export function scaleScene(s: Scene, k: number): Scene {
  const r = (v: number) => Math.round(v * k);
  return {
    ...s,
    duration: r(s.duration),
    transition: { ...s.transition, duration: Math.min(s.transition.duration, r(s.duration) / 3) },
    // Its own step marks move with everything else.
    ...(s.steps ? { steps: s.steps.map(r) } : {}),
    objects: s.objects.map((o) => ({
      ...o,
      start: r(o.start),
      end: o.end == null ? null : r(o.end),
      anims: o.anims.map((a) => ({ ...a, at: r(a.at), delay: r(a.delay), duration: r(a.duration), params: a.params?.step ? { ...a.params, step: r(a.params.step) } : a.params })),
      keyframes: o.keyframes.map((x) => ({ ...x, t: r(x.t) })),
    })),
  };
}

export function fitDuration(scenes: Scene[], targetMs: number, maxMs: number): Scene[] {
  const total = scenes.reduce((n, s) => n + s.duration, 0) || 1;
  // Never squeeze reading time below 80 %, nor pad above 160 %.
  const k = Math.max(0.8, Math.min(1.6, targetMs / total));
  let out = scenes.map((s) => scaleScene(s, k));
  const after = out.reduce((n, s) => n + s.duration, 0);
  if (after > maxMs) out = out.map((s) => scaleScene(s, maxMs / after));
  return out;
}

export function generate(opts: GenerateOptions): GenerateResult {
  const notes: string[] = [];
  const input: GenInput = { ...opts, title: opts.title.trim(), topic: opts.topic.trim(), script: opts.script?.trim() || null };
  const doc = newDoc(opts.aspect, opts.theme);
  const { a, scores, best } = pickTemplate(input);
  const chosen = opts.template && opts.template !== 'auto' ? getTemplate(opts.template) : best ? getTemplate(best) : undefined;
  if (opts.template && opts.template !== 'auto' && !chosen) throw new NeedsOutline(`There is no template called “${opts.template}”.`);
  const fields = opts.fields ?? {};
  const ctx: BuildContext = { input, a, theme: themeOf(opts.theme), W: doc.width, H: doc.height, fields, note: (m) => notes.push(m) };
  const maxMs = (opts.maxSec ?? 300) * 1000;
  const target = Math.max(20, Math.min(opts.maxSec ?? 300, opts.durationSec)) * 1000;

  if (opts.program) {
    // Every value comes from running the program: its timing is kept (only capped to the longest video allowed).
    const scenes = traceScenes(ctx, opts.program, opts.program.trace, { code: !opts.noCode, pictures: opts.pictures });
    const total = scenes.reduce((n, s) => n + s.duration, 0);
    doc.scenes = total > maxMs ? scenes.map((s) => scaleScene(s, maxMs / total)) : scenes;
    const template = opts.program.by === 'rules' ? `program:${opts.program.id ?? 'rules'}` : 'program';
    const mode = opts.program.by === 'rules' ? ('rules' as const) : ('llm' as const);
    doc.meta = { generator: { template, mode, level: input.level, language: 'python', notes } };
    return { doc, template, mode, notes, scores: [] };
  }

  if (opts.plan) {
    // The teacher's own description, scene by scene: its timing is kept (only capped to the longest video allowed).
    const scenes = buildFromPlan(ctx, opts.noCode ? planWithoutCode(opts.plan) : opts.plan);
    const total = scenes.reduce((n, s) => n + s.duration, 0);
    doc.scenes = total > maxMs ? scenes.map((s) => scaleScene(s, maxMs / total)) : scenes;
    if (opts.noCode) doc.scenes = withoutCode(doc.scenes);
    doc.meta = { generator: { template: 'plan', mode: 'llm', level: input.level, language: input.codeLanguage, notes } };
    return { doc, template: 'plan', mode: 'llm', notes, scores: [] };
  }

  // Fibonacci, factorial, a times table, the largest / average of the teacher's numbers …: a program the rules write
  // from the request's values and run step by step — never a template's unrelated demo. (A template the teacher chose wins.)
  // Only where the rules had nothing fitting, or just the generic loop templates: a specific template (binary search,
  // recursion, sorting …) still wins.
  // Asked for no code, a programming template (all code boxes) gives way to a program shown in boxes and words.
  const generic = !best || best === 'for-loop' || best === 'while-loop' || (!!opts.noCode && getTemplate(best)?.category === 'programming');
  const recipe = (!opts.template || opts.template === 'auto') && generic ? standardRecipe(a.text) : null;
  if (recipe && (opts.noCode || !(recipe.id === 'sum' && chosen?.id === 'for-loop'))) {
    try {
      const trace = tracePython(recipe.code);
      const scenes = traceScenes(ctx, { title: input.title || recipe.title, summary: recipe.summary, code: recipe.code }, trace, { code: !opts.noCode });
      notes.push(`Recognised as “${recipe.title}”: the program was written from your values and run step by step.`);
      const total = scenes.reduce((n, s) => n + s.duration, 0);
      doc.scenes = total > maxMs ? scenes.map((s) => scaleScene(s, maxMs / total)) : scenes;
      doc.meta = { generator: { template: `program:${recipe.id}`, mode: 'rules', level: input.level, language: 'python', notes } };
      return { doc, template: `program:${recipe.id}`, mode: 'rules', notes, scores: scores.slice(0, 5) };
    } catch {
      // A recipe always runs; if one ever didn't, the templates below still do.
    }
  }

  if (chosen) {
    if (chosen.ready && !chosen.ready(a, fields)) {
      throw new NeedsOutline(`The ${chosen.name} template builds only from your own points. Add them to the script — ${chosen.fields.map((f) => f.label.toLowerCase()).join('; ')} — and generate again.`);
    }
    let scenes = chosen.build(ctx);
    // AI-drafted steps: a programming template's short overview becomes the full explanation, a few points a scene.
    if (opts.explain?.length) scenes = withExplanation(ctx, scenes, opts.explain);
    doc.scenes = fitDuration(opts.noCode ? withoutCode(scenes) : scenes, target, maxMs);
    doc.meta = { generator: { template: chosen.id, mode: 'rules', level: input.level, language: input.codeLanguage, notes } };
    return { doc, template: chosen.id, mode: 'rules', notes, scores: scores.slice(0, 5) };
  }

  // No template fits: the teacher's own sentences, a few to a scene — or ask for an outline.
  const sentences = a.steps.filter((s) => s !== input.title);
  if (a.wordCount < 12 || sentences.length < 2) {
    throw new NeedsOutline('This topic doesn’t match a template, and there isn’t enough text to build a storyboard from. Add a short outline — one point per line — or pick a template, and generate again.');
  }
  notes.push('No template matched this topic, so this is a basic storyboard made only from your own sentences. Add diagrams from the library, or pick a template and generate again.');
  const scenes: Scene[] = [titleScene(ctx, input.title, clean(sentences[0] ?? '', 160))];
  for (let i = 0; i < sentences.length && scenes.length < 12; i += 3) {
    const chunk = sentences.slice(i, i + 3);
    scenes.push(bulletScene(ctx, `Part ${scenes.length}`, scenes.length === 1 ? input.title : `${input.title} (${scenes.length})`, chunk, chunk.join(' ')));
  }
  doc.scenes = fitDuration(scenes, target, maxMs);
  doc.meta = { generator: { template: 'basic', mode: 'basic', level: input.level, language: input.codeLanguage, notes } };
  return { doc, template: 'basic', mode: 'basic', notes, scores: scores.slice(0, 5) };
}

export const durationOf = docDuration;

/** Every code box taken out (and arrows to it); a scene left with nothing but its heading goes too. */
export function withoutCode(scenes: Scene[]): Scene[] {
  return scenes
    .map((s) => {
      const gone = new Set(s.objects.filter((o) => o.type === 'code').map((o) => o.id));
      if (!gone.size) return s;
      return { ...s, objects: s.objects.filter((o) => !gone.has(o.id) && !(o.type === 'connector' && (gone.has(String(o.props.from)) || gone.has(String(o.props.to))))) };
    })
    .filter((s) => s.objects.some((o) => o.name !== 'Heading'));
}

/** A scene plan with its code items left out; arrows that pointed at them are dropped, the others re-pointed. */
function planWithoutCode(plan: ScenePlan): ScenePlan {
  return {
    ...plan,
    scenes: plan.scenes.map((s) => {
      const moved = new Map<number, number>();
      const items = s.items.filter((it, i) => {
        if (it.kind === 'code') return false;
        moved.set(i + 1, moved.size + 1);
        return true;
      });
      // An arrow item stays in the list (items are numbered), with no ends when one of them was code.
      return { ...s, items: items.map((it) => (it.kind === 'arrow' ? { ...it, from: it.from ? moved.get(it.from) : undefined, to: it.to ? moved.get(it.to) : undefined } : it)) };
    }),
  };
}

/** Replaces the Overview scene (or follows the title) with the explanation steps, up to four to a scene. */
function withExplanation(ctx: BuildContext, scenes: Scene[], steps: string[]): Scene[] {
  const lines = steps.map((x) => clean(x, 110)).filter(Boolean).slice(0, 12);
  const parts: Scene[] = [];
  for (let i = 0; i < lines.length; i += 4) parts.push(bulletScene(ctx, `Explanation ${parts.length + 1}`, parts.length ? `${ctx.input.title} (continued)` : ctx.input.title, lines.slice(i, i + 4), lines.slice(i, i + 4).join(' ')));
  const at = scenes.findIndex((x) => x.name === 'Overview');
  if (at >= 0) return [...scenes.slice(0, at), ...parts, ...scenes.slice(at + 1)];
  return [scenes[0]!, ...parts, ...scenes.slice(1)];
}
