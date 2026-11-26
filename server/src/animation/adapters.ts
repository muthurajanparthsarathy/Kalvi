/**
 * Optional, self-hosted helpers — both off unless configured, and neither is ever started by the LMS.
 *
 * Local LLM (ANIMATION_LLM_PROVIDER=ollama): drafts the storyboard (template, explanation steps, example data) and the
 * engine builds the animation from it — or an outline for the teacher to edit. It only answers when an Ollama server is already running
 * at ANIMATION_LLM_URL with ANIMATION_LLM_MODEL pulled, at least ANIMATION_LLM_MIN_FREE_MB of RAM is free, and no
 * export is rendering. It never loads a model by itself on production unless an admin configured it.
 *
 * Text-to-speech (PIPER_PATH + PIPER_VOICES_DIR): Piper, run as a program on the scene's notes → a WAV narration asset.
 * Narration services are behind `NarrationProvider`, so another engine can be added beside it.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { z } from 'zod';
import { env } from '../config/env.js';
import { activeRenders } from './render/queue.js';
import { backgroundIn, onlyColour, PLAN_CATALOGUE, PLAN_KINDS, PyError, repairScene, scenePlan, splitDescription, tracePython, type ScenePlan, type Trace } from './engine/index.js';
import { HOLDER, pictureChecker } from './pictureCheck.js';

// ───────────── Local LLM ─────────────

export function llmStatus() {
  const freeMB = Math.round(freemem() / 1048576);
  const base = { provider: env.ANIMATION_LLM_PROVIDER, model: env.ANIMATION_LLM_MODEL || null, totalMB: Math.round(totalmem() / 1048576), freeMB, cpus: cpus().length, minFreeMB: env.ANIMATION_LLM_MIN_FREE_MB, rendering: activeRenders() };
  if (env.ANIMATION_LLM_PROVIDER === 'off') return { ...base, enabled: false, reason: 'Off. An administrator can turn on a local model (ANIMATION_LLM_PROVIDER=ollama) after checking the server can carry it.' };
  if (!env.ANIMATION_LLM_MODEL) return { ...base, enabled: false, reason: 'No model is set (ANIMATION_LLM_MODEL).' };
  // 0: the model runs on another machine — this one's free memory isn't the model's.
  if (env.ANIMATION_LLM_MIN_FREE_MB > 0 && freeMB < env.ANIMATION_LLM_MIN_FREE_MB) return { ...base, enabled: false, reason: `Only ${freeMB} MB of memory is free; ${env.ANIMATION_LLM_MIN_FREE_MB} MB is needed.` };
  if (activeRenders() > 0 && env.ANIMATION_LLM_PAUSE_WHILE_RENDERING) return { ...base, enabled: false, reason: 'An export is rendering — try again when it finishes.' };
  return { ...base, enabled: true, reason: null };
}

let reach: { at: number; error: string | null } | null = null;
const unreachable = () => `The local AI isn’t reachable at ${env.ANIMATION_LLM_URL} — is Ollama (or the tunnel to it) running?`;

/** Whether the model answers right now (asked at most every 15 s): null when it does, else why not. */
export async function llmReachable(): Promise<string | null> {
  const st = llmStatus();
  if (!st.enabled) return st.reason ?? 'The local AI is off';
  if (reach && Date.now() - reach.at < 15_000) return reach.error;
  let error: string | null = null;
  try {
    const res = await fetch(`${env.ANIMATION_LLM_URL.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) error = `The local AI answered ${res.status}`;
  } catch {
    error = unreachable();
  }
  reach = { at: Date.now(), error };
  return error;
}
/** An error from the model that means it isn't there (not a bad answer). */
export const aiDown = (e: unknown) => /isn’t reachable|took longer than/.test((e as Error)?.message ?? '');

/** One request at a time: a small model on a CPU server can't usefully run two, and memory stays predictable. */
let llmBusy = false;
async function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  if (llmBusy) throw new Error('The AI is writing another storyboard — try again in a minute');
  llmBusy = true;
  try {
    return await job();
  } finally {
    llmBusy = false;
  }
}

/**
 * Calls Ollama with a JSON schema for the answer. The model unloads after ANIMATION_LLM_KEEP_ALIVE idle (frees its RAM).
 * `images`: pictures for it to look at (base64) — a model that can see (qwen3.5 can).
 */
async function ollama(prompt: string, schema: object, maxTokens: number, timeoutSec = env.ANIMATION_LLM_TIMEOUT_SEC, images?: string[]): Promise<unknown> {
  const st = llmStatus();
  if (!st.enabled) throw new Error(st.reason ?? 'The local AI is off');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutSec * 1000);
  try {
    const res = await fetch(`${env.ANIMATION_LLM_URL.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.ANIMATION_LLM_MODEL,
        prompt,
        ...(images?.length ? { images } : {}),
        format: schema,
        stream: false,
        think: false,
        keep_alive: env.ANIMATION_LLM_KEEP_ALIVE,
        options: { num_ctx: 4096, num_predict: maxTokens, temperature: 0.2, ...(env.ANIMATION_LLM_THREADS ? { num_thread: env.ANIMATION_LLM_THREADS } : {}) },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`The local AI answered ${res.status} — is the model "${env.ANIMATION_LLM_MODEL}" pulled?`);
    const body = (await res.json()) as { response?: string };
    return JSON.parse(body.response ?? '{}');
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error(`The local AI took longer than ${timeoutSec} s`);
    if (/fetch failed|ECONNREFUSED/.test((e as Error).message)) {
      reach = { at: Date.now(), error: unreachable() };
      throw new Error(unreachable());
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ───────────── Pictures ─────────────

/** A picture's name as programs use it: lowercase words only, at most three ("red apple", "basket"); '' when there's none. */
export function pictureName(raw: string): string {
  const words = raw
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/, '')
    .replace(/[^a-z\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !/^(img|image|dsc|pic|photo|screenshot|whatsapp|copy|png|jpe?g|webp|final|new|untitled)$/.test(w));
  return words.slice(0, 3).join(' ');
}

/** A small PNG of a picture (base64, at most 384 px a side) — what the model looks at, quick even on a CPU server. */
export async function pictureForAi(data: Buffer): Promise<string> {
  const img = await loadImage(data);
  const k = Math.min(1, 384 / Math.max(img.width, img.height));
  const c = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toBuffer('image/png').toString('base64');
}

const nameOut = z.object({ name: z.string().max(60).default('') });

/** What a picture the teacher didn't name shows, in a word or two ("apple", "basket", "red car"); '' if it can't tell. */
export async function namePicture(png: string): Promise<string> {
  return oneAtATime(async () => {
    const prompt = 'Look at the picture. Say what it shows in one or two simple English words, lowercase — the thing itself, for example "apple", "basket", "red car", "glass of water". Answer JSON {"name": "..."}.';
    const out = nameOut.safeParse(await ollama(prompt, { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, 30, env.ANIMATION_LLM_PLAN_TIMEOUT_SEC, [png]));
    return out.success ? pictureName(out.data.name) : '';
  });
}

const outlineOut = z.object({ steps: z.array(z.string().trim().min(3).max(200)).min(2).max(12) });

/** An outline for the teacher to review — never shown to students as is. */
export async function draftOutline(title: string, topic: string, level: string): Promise<string[]> {
  return oneAtATime(async () => {
    const prompt = `You help a teacher plan a short educational animation. Topic: "${title}". Teacher's description: "${topic}". Level: ${level}.\nReturn JSON {"steps": [...]} with 4 to 8 short, factually careful explanation steps, one sentence each, in teaching order. If you are not sure of a fact, leave it out.`;
    const parsed = outlineOut.safeParse(await ollama(prompt, { type: 'object', properties: { steps: { type: 'array', items: { type: 'string' } } }, required: ['steps'] }, 600));
    if (!parsed.success) throw new Error('The local AI’s answer wasn’t a usable outline');
    return parsed.data.steps;
  });
}

export type AiStoryboard = { template: string | null; summary: string; steps: string[]; code: string | null; fields: Record<string, string>; ms: number };
type TemplateInfo = { id: string; name: string; category: string; description: string; fields: Array<{ key: string; label: string; hint?: string }> };

/**
 * The AI drafts what rules can't: which template fits, the explanation steps, and example data (code, numbers, the
 * template's fields). The engine still builds the animation from it — so the result is always valid, editable data —
 * and every value is checked here first. The teacher reviews it in the editor before publishing.
 */
export async function draftStoryboard(input: { title: string; topic: string; script?: string | null; level: string; codeLanguage: string; durationSec: number }, templates: TemplateInfo[]): Promise<AiStoryboard> {
  return oneAtATime(async () => {
    const t0 = Date.now();
    const count = Math.max(4, Math.min(8, Math.round(input.durationSec / 15)));
    const catalogue = templates
      .map((t) => `- ${t.id} (${t.category}): ${t.name} — ${t.description}${t.fields.length ? ` [fields: ${t.fields.map((f) => `${f.key} = ${f.label}${f.hint ? ` (e.g. ${f.hint.replace(/\n/g, ' / ')})` : ''}`).join('; ')}]` : ''}`)
      .join('\n');
    const prompt = [
      'You plan a short animated lesson for college students. Be factually careful: leave out anything you are not sure of. Use simple, clear English.',
      `Title: ${input.title}`,
      `Teacher's description: ${input.topic || '(none)'}`,
      input.script ? `Teacher's notes:\n${input.script.slice(0, 3000)}` : '',
      `Level: ${input.level.toLowerCase()}. If — and only if — the topic is about programming, code examples are in ${input.codeLanguage}; for any other subject, never mention code or programming.`,
      `Templates:\n${catalogue}`,
      [
        'Answer JSON with:',
        '- "template": the id of the template whose description fits the topic best (a programming template only for programming topics), or "none" if none fits well',
        '- "summary": one sentence saying what the lesson shows',
        `- "steps": ${count} explanation steps in teaching order, each one sentence under 20 words`,
        `- "code": a short ${input.codeLanguage} example (at most 10 lines) only if the topic is programming, else ""`,
        '- "fields": values for the chosen template\'s fields, as strings (put each list item on its own line), else {}',
      ].join('\n'),
    ]
      .filter(Boolean)
      .join('\n\n');
    const schema = {
      type: 'object',
      properties: { template: { type: 'string' }, summary: { type: 'string' }, steps: { type: 'array', items: { type: 'string' } }, code: { type: 'string' }, fields: { type: 'object', additionalProperties: { type: 'string' } } },
      required: ['template', 'summary', 'steps', 'code', 'fields'],
    };
    const out = z
      .object({
        template: z.string().max(60).default('none'),
        summary: z.string().max(400).default(''),
        steps: z.array(z.string().trim().min(3).max(240)).min(2).max(14),
        code: z.string().max(2000).default(''),
        fields: z.record(z.string(), z.unknown()).default({}),
      })
      .safeParse(await ollama(prompt, schema, 900));
    if (!out.success) throw new Error('The local AI’s answer wasn’t a usable storyboard');
    const chosen = templates.find((t) => t.id === out.data.template.trim());
    // Only the chosen template's own fields, as text.
    const fields: Record<string, string> = {};
    if (chosen)
      for (const f of chosen.fields) {
        const v = out.data.fields[f.key];
        if (typeof v === 'string' && v.trim()) fields[f.key] = v.slice(0, 4000);
        else if (Array.isArray(v)) fields[f.key] = v.map(String).join('\n').slice(0, 4000);
      }
    const code = out.data.code.trim().replace(/^```\w*\n?|```$/g, '').trim();
    return { template: chosen?.id ?? null, summary: out.data.summary.trim(), steps: out.data.steps.map((s) => s.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean), code: code || null, fields, ms: Date.now() - t0 };
  });
}

/**
 * "Follow my description": the teacher describes the animation (English, Tamil or Tanglish — typed); the AI turns it into a
 * scene-by-scene plan of items from a fixed vocabulary (PLAN_CATALOGUE). The engine lays it out (engine/generator/plan.ts),
 * so whatever comes back becomes a valid, editable project.
 */
export async function draftScenePlan(input: { title: string; description: string; level: string; codeLanguage: string; durationSec: number; noCode?: boolean }): Promise<ScenePlan & { ms: number }> {
  return oneAtATime(async () => {
    const t0 = Date.now();
    const maxScenes = Math.max(2, Math.min(10, Math.round(input.durationSec / 12)));
    const lang = input.noCode
      ? 'The teacher wants no code on screen: never use the code item — show everything with boxes, arrays, arrows, flowcharts and short text.'
      : `If the topic is programming, code is in ${input.codeLanguage}; for any other subject, use no code.`;
    const words = 'The teacher may write in English, Tamil or Tanglish (Tamil in English letters). Understand it; write everything in simple, clear English.';

    // 1. The teacher's scenes: their own markers / lines — or, for one flowing paragraph, the AI splits it.
    // A line that only sets the colour ("Background blue.") applies to the whole animation, not a scene of its own.
    const raw = splitDescription(input.description);
    const colourLines = raw.filter(onlyColour);
    let chunks = raw.filter((c) => !onlyColour(c)).slice(0, maxScenes);
    if (!chunks.length) chunks = raw.slice(0, 1);
    if (chunks.length === 1 && chunks[0]!.split(/\s+/).length > 35) {
      const split = z.object({ scenes: z.array(z.string().min(3).max(1200)).min(1).max(maxScenes) }).safeParse(
        await ollama(
          [words, `Split this description of an animation into its scenes, in order (at most ${maxScenes}). For each scene, restate in English exactly what the teacher wants shown in it — keep every name, value, code and list exactly as written.`, `Description:\n${input.description.slice(0, 6000)}`, 'Answer JSON: {"scenes": ["...", "..."]}'].join('\n\n'),
          { type: 'object', properties: { scenes: { type: 'array', items: { type: 'string' } } }, required: ['scenes'] },
          1200,
          env.ANIMATION_LLM_PLAN_TIMEOUT_SEC,
        ),
      );
      if (split.success) chunks = split.data.scenes;
    }

    // 2. One small request per scene, with a worked example of the format.
    const example = JSON.stringify({ title: 'Changing a variable', narration: 'We store 21 in a variable called age, then change it to 22.', items: [{ kind: 'code', code: 'age = 21\nage = 22', highlight: [1, 2] }, { kind: 'variable', name: 'age', value: '21', then: '22' }, { kind: 'arrow', from: 1, to: 2 }] });
    const itemSchema = {
      type: 'object',
      properties: { kind: { type: 'string', enum: [...PLAN_KINDS] }, text: { type: 'string' }, items: { type: 'array', items: { type: 'string' } }, code: { type: 'string' }, name: { type: 'string' }, value: { type: 'string' }, then: { type: 'string' }, label: { type: 'string' }, rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } }, data: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'number' } }, required: ['label', 'value'] } }, from: { type: 'integer' }, to: { type: 'integer' }, highlight: { type: 'array', items: { type: 'integer' } }, color: { type: 'string' } },
      required: ['kind'],
    };
    const sceneSchema = { type: 'object', properties: { title: { type: 'string' }, narration: { type: 'string' }, background: { type: 'string' }, items: { type: 'array', items: itemSchema } }, required: ['title', 'narration', 'items'] };
    const one = scenePlan.shape.scenes.element;
    const scenes: ScenePlan['scenes'] = [];
    for (const [i, chunk] of chunks.entries()) {
      const prompt = [
        `You design one scene of an educational animation called "${input.title}" for college students. ${words} ${lang}`,
        `Items a scene can show (kind: what it is — its fields):\n${PLAN_CATALOGUE.map((x) => `- ${x}`).join('\n')}`,
        `Example. Teacher: "show a box named age with value 21 and the code age = 21, then age becomes 22"\nAnswer: ${example}`,
        `Scene ${i + 1} of ${chunks.length}. Teacher: "${chunk.slice(0, 1500)}"`,
        'Show exactly what the teacher asks for in this scene, using the items above (2 to 6 items; prefer real diagrams — variable, array, code, flowchart — over plain text). Copy names, values, code and lists exactly. "narration" is 1-2 sentences the teacher would say. Answer JSON like the example.',
      ].join('\n\n');
      try {
        const got = one.safeParse(await ollama(prompt, sceneSchema, 700, env.ANIMATION_LLM_PLAN_TIMEOUT_SEC));
        scenes.push(repairScene(got.success ? got.data : { title: `Scene ${i + 1}`, narration: undefined, items: [] }, chunk));
      } catch (e) {
        if (!scenes.length && i === 0) throw e;
        // A scene the AI couldn't do still gets what the teacher literally wrote.
        scenes.push(repairScene({ title: `Scene ${i + 1}`, narration: undefined, items: [] }, chunk));
      }
    }
    // A background asked for once, for the whole animation ("background blue"), goes on every scene.
    const wide = colourLines.length ? backgroundIn(colourLines[colourLines.length - 1]!) : !chunks.some((c) => backgroundIn(c)) ? backgroundIn(input.description) : undefined;
    if (wide) for (const [i, s] of scenes.entries()) if (!backgroundIn(chunks[i] ?? '')) s.background = wide;
    // 3. Anything still empty shows the teacher's words for it, so nothing they described is lost.
    const final = scenes.map((s, i) => (s.items.length ? s : { ...s, items: [{ kind: 'callout' as const, text: chunks[i]!.slice(0, 400) }] }));
    return { title: input.title, summary: final[0]?.narration ?? '', scenes: final, ms: Date.now() - t0 };
  });
}

// ───────────── A program to run, step by step ─────────────

export type AiProgram = { ok: true; code: string; title: string; summary: string; trace: Trace; tries: number; ms: number; corrected: string | null } | { ok: false; reason: string | null; ms: number };

const programOut = z.object({
  kind: z.string().default('program'),
  title: z.string().max(200).default(''),
  summary: z.string().max(600).default(''),
  code: z.string().max(4000).default(''),
});

/** The program as the model wrote it, made ready to run: no code fences, tabs as spaces, no `if __name__ == "__main__":` wrapper. */
export function tidyProgram(raw: string): string {
  const lines = raw
    .replace(/^\s*```[a-zA-Z]*\s*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .replace(/\t/g, '    ')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''));
  const out: string[] = [];
  let unwrap = false;
  for (const l of lines) {
    if (/^if\s+__name__\s*==\s*['"]__main__['"]\s*:\s*$/.test(l)) {
      unwrap = true;
      continue;
    }
    out.push(unwrap && l.startsWith('    ') ? l.slice(4) : l);
  }
  while (out.length && !out[0]!.trim()) out.shift();
  while (out.length && !out[out.length - 1]!.trim()) out.pop();
  return out.join('\n');
}

/** The values a request lists ("5, 2, 1, 4") — not counts ("5 numbers"). */
function valuesIn(text: string): string[] {
  const t = text.replace(/(?<![\d.,]\s*)\b\d{1,2}\s*(?:numbers?|elements?|values?|items?|integers?|times|terms?)\b/gi, ' ');
  return [...new Set([...t.matchAll(/(?<![\w.])-?\d+(?:\.\d+)?(?![\w.])/g)].map((m) => m[0]))];
}

/**
 * "Multiply 5, 2, 1, 4 step by step", "factorial of 5", "count the vowels in 'education'": the AI only writes the short
 * Python program for it; the engine runs that program itself (engine/generator/trace), so every value the animation
 * shows is computed, never guessed. A program that doesn't run — or leaves out the teacher's values — goes back to the
 * model once with the exact problem. Not ok: the request is a concept with nothing to compute (reason null), or no
 * program ran (reason) — the caller then builds the scenes the usual way.
 */
export async function draftProgram(input: { title: string; description: string; level: string; noCode?: boolean; pictures?: string[] }): Promise<AiProgram> {
  return oneAtATime(async () => {
    const t0 = Date.now();
    const request = [input.title, input.description].filter(Boolean).join('. ').slice(0, 2000);
    // The teacher's pictures: the program's lists hold their names, and the animation draws each as its picture. A
    // holder (basket, box, plate …) is drawn as a list's places — never an item in one.
    const pics = [...new Set((input.pictures ?? []).filter(Boolean))];
    const picSet = new Set(pics);
    const holders = pics.filter((p) => HOLDER.test(p));
    const things = pics.filter((p) => !holders.includes(p));
    const usesPictures = (t: Trace) => !picSet.size || t.steps.some((s) => s.vars.some((v) => v.kind === 'list' && (v.values ?? []).some((x) => picSet.has(x))));
    const holderInside = (t: Trace) => holders.find((h) => t.steps.some((s) => s.vars.some((v) => v.kind === 'list' && (v.values ?? []).includes(h)))) ?? null;
    // What the request says about the pictures, checked on each run (pictureCheck.ts).
    const pictureProblem = pictureChecker(request, pics);
    // With pictures there's more to get right: a third try.
    const maxTries = pics.length ? 3 : 2;
    const q = (xs: string[]) => xs.map((p) => `'${p}'`).join(', ');
    const quoted = q(pics);
    const pictureRules = pics.length
      ? [
          'The teacher uploaded pictures for this animation. Show the request with them, so answer "kind": "program".',
          ...(holders.length ? [`Holders: ${holders.join(', ')}. A list named after a holder in the plural (${holders.map((h) => `${h.split(' ').pop()}s`).join(', ')}) is drawn as a row of them, each place holding one thing. Never put a holder's name inside a list.`] : []),
          `Things — the items in your lists, written exactly like this: ${q(things.length ? things : pics)}. Each is drawn as its picture.`,
          'Rules:',
          "- Use exactly as many places as the request says (\"5 baskets\" is 5). Put a thing in every place, unless the request says a place is empty or adds things one by one — an empty place is '' (an empty string). Use the things the request names, and others from the list for the rest. A thing may be used more than once: with more places than things, repeat some (two baskets can both hold an apple).",
          "- Take a thing out and leave its place empty: x[i] = ''. Put one in an empty place: assign its name. Move a thing from place a to place b: x[b] = x[a] then x[a] = ''. Swap two places: x[i], x[j] = x[j], x[i].",
          "- Put a new thing at a place, moving the others one place to the right: x.insert(place, 'thing'). Take a thing out and close the gap, the others moving left: x.pop(place). The animation shows every thing move.",
          "- Adding things over the steps (\"each iteration add one balloon\", \"1 to 4, one more each time\"): start with every place empty ('') — nothing is there before the first step — and fill the next place on each turn of the loop, so each step shows one more.",
          '- Places are counted from 1 in words and from 0 in code: "the 3rd basket" is baskets[2], "the first" is [0], "the last" is [len(...) - 1].',
          '- Go through the places with for i in range(len(...)) and use the index, so each step shows which place is being looked at.',
          '- Do only what the request asks, in as few lines as it needs.',
          'Tamil / Tanglish for pictures: eduthu podu, eduthudu, edu, neekku, veliya edu = take out (remove); podu, vai, vaiyi, seru = put in; maathu, idam maathu = swap / move; paaru, check pannu = look at; irundha, irunthaal = if it is there; ella = all; mudhal = first; kadaisi = last; ethana = how many.',
        ].join('\n')
      : '';
    const pictureExample = pics.length
      ? [
          `Examples with pictures (other pictures than this teacher's — use the teacher's own names in your answer).`,
          `Pictures 'plate', 'laddu', 'cake', 'jalebi'. Request: "4 plates with one sweet each, go through them and take away every laddu"\nAnswer: ${JSON.stringify({ kind: 'program', title: 'Take away the laddus', summary: 'Looks at each plate in turn and takes the laddu off when it finds one.', code: "plates = ['laddu', 'cake', 'laddu', 'jalebi']\nfor i in range(len(plates)):\n    if plates[i] == 'laddu':\n        plates[i] = ''\nprint(plates)" })}`,
          `Pictures 'box', 'pen', 'ruler', 'eraser', 'pencil'. Request: "put a pencil in the 2nd box, moving the others one place to the right"\nAnswer: ${JSON.stringify({ kind: 'program', title: 'Make room for the pencil', summary: 'Puts the pencil in the second box; the ruler and eraser each move one box to the right.', code: "boxes = ['pen', 'ruler', 'eraser']\nboxes.insert(1, 'pencil')\nprint(boxes)" })}`,
          `Pictures 'cup', 'tea', 'coffee', 'milk'. Request: "swap the first and the last cup"\nAnswer: ${JSON.stringify({ kind: 'program', title: 'Swap the first and last cups', summary: 'Swaps what is in the first cup with what is in the last cup.', code: "cups = ['tea', 'coffee', 'milk']\nlast = len(cups) - 1\ncups[0], cups[last] = cups[last], cups[0]\nprint(cups)" })}`,
          `Pictures 'shelf', 'book', 'globe', 'clock'. Request: "move the globe from the 1st shelf to the empty 3rd shelf"\nAnswer: ${JSON.stringify({ kind: 'program', title: 'Move the globe', summary: 'Puts the globe on the third shelf and empties the first.', code: "shelves = ['globe', 'book', '', 'clock']\nshelves[2] = shelves[0]\nshelves[0] = ''\nprint(shelves)" })}`,
          `Pictures 'star'. Request: "1 to 3, each time add one star"\nAnswer: ${JSON.stringify({ kind: 'program', title: 'One more star each time', summary: 'Starts with three empty places and puts a star in the next one on each turn, until all three hold a star.', code: "places = ['', '', '']\nfor i in range(len(places)):\n    places[i] = 'star'\nprint(places)" })}`,
        ].join('\n\n')
      : '';
    const example = JSON.stringify({
      kind: 'program',
      title: 'Largest number',
      summary: 'Goes through the list once, keeping the largest value seen so far.',
      code: "nums = [3, 7, 1, 9]\nlargest = nums[0]\nfor n in nums:\n    if n > largest:\n        largest = n\nprint('Largest:', largest)",
    });
    const prompt = [
      'You write a short Python program for a teaching animation. The animation runs your program one line at a time and shows every value as it changes, so students see how the answer is worked out.',
      'The teacher may write in English, Tamil or Tanglish (Tamil in English letters). Understand it; write the title and summary in simple English.',
      'Tamil / Tanglish words: kootu, koottu, kooti = add (sum); kazhi = subtract; perukku, perukki = multiply (product); vaghu, vagu = divide; periya = largest; siriya = smallest; sarasari = average; ennu, ennikkai = count; thalaikeezh = reverse; ovvoru, oru oru = each, one by one; kandupidi = find; varisai = list / order.',
      `Teacher's request: "${request}"`,
      `Level: ${input.level.toLowerCase()}.`,
      [
        'If the request is about working something out — a loop over numbers, a sum, product, largest, smallest, average, count, factorial, a times table, a string task, searching or sorting a list, a pattern — answer "kind": "program" and write the program. If it only asks to explain an idea, with nothing to work out, answer "kind": "concept" and leave "code" empty.',
        'Rules for the program:',
        '- Plain Python 3, at most 15 lines, beginner style, clear variable names.',
        '- Use exactly the values in the request. If it gives none, choose small example values (3 to 6 items).',
        '- Show the work step by step with a loop or a few lines, the way a teacher explains it — do not hide it inside one built-in such as sum(), max(), min() or math.prod().',
        '- Use only variables, numbers, strings, lists, dicts, if / elif / else, for, while, range, len, print, f-strings and def. No import, no input(), no classes, no try / except, no lambda.',
        '- Keep printing simple: print the values themselves. If a line shows a number such as a term or step, take it from the loop variable so it is always right.',
        '- End by printing the answer.',
        ...(input.noCode
          ? ['- Students will not see this code — only the values in boxes as they change, and one line of words per step. So use clear English variable names (they become the labels: total, largest, next_term) and print short plain sentences.']
          : []),
      ].join('\n'),
      ...(pictureRules ? [pictureRules] : []),
      `Example. Request: "find the largest of 3, 7, 1, 9"\nAnswer: ${example}`,
      ...(pictureExample ? [pictureExample] : []),
      'Answer JSON: {"kind": "program" or "concept", "title": "...", "summary": "one sentence: what the program does", "code": "..."}',
    ].join('\n\n');
    const schema = { type: 'object', properties: { kind: { type: 'string', enum: ['program', 'concept'] }, title: { type: 'string' }, summary: { type: 'string' }, code: { type: 'string' } }, required: ['kind', 'title', 'summary', 'code'] };
    const wanted = valuesIn(input.description);
    let feedback = '';
    let last = 'its answer wasn’t usable';
    for (let tries = 1; tries <= maxTries; tries++) {
      const out = programOut.safeParse(await ollama(prompt + feedback, schema, 900, env.ANIMATION_LLM_PLAN_TIMEOUT_SEC));
      if (!out.success) {
        feedback = '\n\nYour last answer wasn’t valid JSON in the format asked for. Answer again.';
        continue;
      }
      const code = tidyProgram(out.data.code);
      if ((out.data.kind === 'concept' && !pics.length) || !code) {
        if (pics.length && tries < maxTries) {
          last = 'it wrote no program for the pictures';
          feedback = `\n\nYou wrote no program. The teacher gave pictures (${quoted}), so write a program whose lists hold those names.`;
          continue;
        }
        return { ok: false, reason: pics.length ? last : null, ms: Date.now() - t0 };
      }
      try {
        const trace = tracePython(code);
        // The teacher's own values must be in it (when they listed some) — else the model changed the question.
        const missing = wanted.length >= 2 ? wanted.filter((n) => !new RegExp(`(?<![\\w.])${n.replace('.', '\\.')}(?![\\w.])`).test(code)) : [];
        if (missing.length && tries === 1) {
          last = `it left out the values ${missing.join(', ')}`;
          feedback = `\n\nYour last program:\n${code}\n\nIt doesn't use these values from the request: ${missing.join(', ')}. Write it again using exactly the values the teacher gave.`;
          continue;
        }
        if (!trace.steps.length) {
          last = 'its program did nothing to show';
          feedback = `\n\nYour last program:\n${code}\n\nIt does nothing step by step. Write it again so the work happens in variables and a loop.`;
          continue;
        }
        // With pictures, a program that still breaks these after its last try isn't used: a wrong animation would teach
        // the wrong thing — better to say so, and let the teacher put it more simply.
        const inside = holderInside(trace);
        const problem = pics.length ? pictureProblem(trace, code) : null;
        const fault = !usesPictures(trace)
          ? { why: 'its program didn’t use the pictures', tell: `Its lists don't hold the picture names, so no picture would show. Write it again with lists whose items are exactly these strings: ${q(things.length ? things : pics)}.` }
          : inside
            ? { why: `its program put the ${inside} inside a list`, tell: `'${inside}' is a holder: it can't be an item in a list. Name the list after it (${inside.split(' ').pop()}s = [...]) and put only the things in it: ${q(things)}.` }
            : problem
              ? { why: problem.replace(/^The request/, 'the request').replace(/^At /, 'at ').replace(/\.$/, ''), tell: `${problem} Write it again.` }
              : null;
        if (fault) {
          last = fault.why;
          if (tries < maxTries) {
            feedback = `\n\nYour last program:\n${code}\n\n${fault.tell}`;
            continue;
          }
          return { ok: false, reason: last, ms: Date.now() - t0 };
        }
        // The model checks its own run: the real output against the request (counts, values, the answer printed). Not
        // for pictures — its "corrections" there mostly broke right programs; the checks above hold those to the request.
        const checked = pics.length ? null : await selfCheck(request, code, trace);
        const used = checked && usesPictures(checked.trace) && !holderInside(checked.trace) ? checked : null;
        const final = used ?? { code, trace };
        return { ok: true, code: final.code, title: out.data.title.trim().slice(0, 80), summary: out.data.summary.trim().slice(0, 240), trace: final.trace, tries, ms: Date.now() - t0, corrected: used?.problem ?? null };
      } catch (e) {
        if (!(e instanceof PyError)) throw e;
        last = `its program didn’t run (${e.message})`;
        feedback = `\n\nYour last program:\n${code}\n\nIt didn't run: ${e.message}. Write it again so it runs, using only what the rules allow.`;
      }
    }
    return { ok: false, reason: last, ms: Date.now() - t0 };
  });
}

const checkOut = z.object({ ok: z.boolean().default(true), problem: z.string().max(400).default(''), code: z.string().max(4000).default('') });

/**
 * After a program runs, the model sees the request, the program and what it really printed, and says whether that is
 * exactly what was asked (a small model often gets a count or the final print wrong). A correction is used only if it
 * runs too. Returns the corrected program, or null to keep the first one (fine, or no usable correction).
 */
async function selfCheck(request: string, code: string, trace: Trace): Promise<{ code: string; trace: Trace; problem: string } | null> {
  const printed = trace.output.slice(0, 40).join('\n') || '(nothing)';
  const prompt = [
    `A teacher asked for a teaching animation: "${request}"`,
    `This Python program was written for it:\n${code}`,
    `Running it printed:\n${printed}`,
    'Judge only the printed output above, for this request: are the values right, is the number of items, terms or steps what was asked, are the teacher’s own values used, and is the final answer printed? Printing extra steps along the way is good — the animation is meant to show the working. Do not imagine other inputs or edge cases, and do not change a program whose output is already right.',
    'If it is right, answer {"ok": true, "problem": "", "code": ""}. If it is wrong, answer {"ok": false, "problem": "<one short sentence>", "code": "<the corrected program>"} — plain Python 3, at most 15 lines, still working step by step with a loop (not one built-in such as sum(), max() or a list comprehension), only variables, numbers, strings, lists, dicts, if / elif / else, for, while, range, len, print, f-strings and def; no import or input().',
  ].join('\n\n');
  let got: z.infer<typeof checkOut>;
  try {
    const parsed = checkOut.safeParse(await ollama(prompt, { type: 'object', properties: { ok: { type: 'boolean' }, problem: { type: 'string' }, code: { type: 'string' } }, required: ['ok', 'problem', 'code'] }, 700, env.ANIMATION_LLM_PLAN_TIMEOUT_SEC));
    if (!parsed.success) return null;
    got = parsed.data;
  } catch {
    return null;
  }
  const fixed = tidyProgram(got.code);
  if (got.ok || !fixed || fixed === code) return null;
  try {
    const t = tracePython(fixed);
    // A "correction" that hides the working (far fewer steps) isn't one.
    if (!t.steps.length || t.steps.length < trace.steps.length * 0.6) return null;
    const problem = (got.problem.trim() || 'its first program didn’t quite match the request').replace(/\s+/g, ' ');
    return { code: fixed, trace: t, problem: problem.length > 160 ? `${problem.slice(0, 159)}…` : problem };
  } catch {
    return null;
  }
}

// ───────────── Narration (text-to-speech) ─────────────

export interface NarrationProvider {
  id: string;
  voices(): Promise<Array<{ id: string; label: string; language: string }>>;
  synthesize(text: string, voice: string): Promise<Buffer>;
}

const piper: NarrationProvider = {
  id: 'piper',
  async voices() {
    if (!env.PIPER_PATH || !env.PIPER_VOICES_DIR || !existsSync(env.PIPER_VOICES_DIR)) return [];
    const files = (await readdir(env.PIPER_VOICES_DIR)).filter((f) => f.endsWith('.onnx') && existsSync(join(env.PIPER_VOICES_DIR, `${f}.json`)));
    return Promise.all(
      files.map(async (f) => {
        const meta = JSON.parse(await readFile(join(env.PIPER_VOICES_DIR, `${f}.json`), 'utf8').catch(() => '{}')) as { language?: { name_english?: string; code?: string } };
        return { id: f.replace(/\.onnx$/, ''), label: f.replace(/\.onnx$/, '').replace(/[_-]/g, ' '), language: meta.language?.name_english ?? meta.language?.code ?? '' };
      }),
    );
  },
  async synthesize(text, voice) {
    const list = await this.voices();
    if (!list.some((v) => v.id === voice)) throw new Error('That voice isn’t installed');
    return new Promise((resolve, reject) => {
      // Raw 16-bit mono PCM on stdout; wrapped as WAV below. No files, no shell.
      const child = spawn(env.PIPER_PATH, ['--model', join(env.PIPER_VOICES_DIR, `${voice}.onnx`), '--output_raw'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const chunks: Buffer[] = [];
      let size = 0;
      child.stdout.on('data', (d: Buffer) => {
        size += d.length;
        if (size > 60 * 1048576) child.kill('SIGKILL');
        else chunks.push(d);
      });
      const timer = setTimeout(() => child.kill('SIGKILL'), 120_000);
      child.on('error', (e) => (clearTimeout(timer), reject(e)));
      child.on('close', async (code) => {
        clearTimeout(timer);
        if (code !== 0 || !size) return reject(new Error('Piper could not speak this text'));
        const meta = JSON.parse(await readFile(join(env.PIPER_VOICES_DIR, `${voice}.onnx.json`), 'utf8').catch(() => '{}')) as { audio?: { sample_rate?: number } };
        resolve(wav(Buffer.concat(chunks), meta.audio?.sample_rate ?? 22050));
      });
      child.stdin.end(text);
    });
  },
};

export const narrationProviders: NarrationProvider[] = [piper];

function wav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
