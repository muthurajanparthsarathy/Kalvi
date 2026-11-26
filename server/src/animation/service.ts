/**
 * Animation studio — projects on a course, their assets, exports and publishing.
 *
 * Who: the course's own resource rules (modules/lms/common.ts courseAccess). Creating and editing a project needs "add" or
 * "edit resources" in its course; deleting one needs "delete resources". Students never reach any of this — they see the
 * published video as an ordinary I Do resource, with its course's visibility (batch, section) and progress.
 *
 * Tenancy: every row carries college_id and is always looked up with it; a project's assets are its own rows, checked
 * again when a render downloads them.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env.js';
import { audit } from '../core/audit.js';
import { prisma } from '../db/prisma.js';
import { AppError, errors } from '../lib/errors.js';
import { storage, tenantKey } from '../services/storage.js';
import { actor, courseAccess, optText, type Ctx, type UploadedFile } from '../modules/lms/common.js';
import { nextResourceOrder, placeOf, videoAllowed } from '../modules/lms/content.js';
import { placeAnimation } from '../modules/lms/tabs.js';
import { removeUnused } from '../modules/lms/files.js';
import { resourceTypesOf } from '../modules/lms/setup.js';
import { algoOf, asksForProgram, cloneScene, loopSumOf, recipeFor, standardRecipe, tracePython, wantsNoCode, docDuration, generate, listTemplates, NeedsOutline, newDoc, pickTemplate, type AnimationDoc, type Picture, type ScenePlan } from './engine/index.js';
import { randomUUID } from 'node:crypto';
import { aiDown, draftOutline, draftProgram, draftScenePlan, draftStoryboard, llmReachable, llmStatus, namePicture, narrationProviders, pictureForAi, pictureName, tidyProgram, type AiProgram } from './adapters.js';
import { AUDIO_EXT, encoders, IMAGE_EXT, probe, sniff } from './media.js';
import { exportSize, settleProject } from './render/queue.js';
import { assetIdsOf, checkDoc } from './schema.js';

// ───────────── Access ─────────────

type Need = 'use' | 'delete';
async function studio(ctx: Ctx, courseId: string, need: Need = 'use') {
  const a = await courseAccess(ctx, courseId);
  const can = { create: a.can.addResources, edit: a.can.addResources || a.can.editResources, publish: a.can.addResources || a.can.editResources, delete: a.can.deleteResources };
  if (!a.can.staff || !can.edit) throw errors.forbidden('Only the course’s staff who add resources can use the animation studio');
  if (need === 'delete' && !can.delete) throw errors.forbidden('You can’t remove this course’s resources');
  return { ...a, studio: can };
}

async function projectOr404(ctx: Ctx, id: string) {
  const p = await prisma.lmsAnimation.findFirst({ where: { id, collegeId: ctx.collegeId } });
  if (!p) throw errors.notFound('Animation');
  return p;
}

async function project(ctx: Ctx, id: string, need: Need = 'use') {
  const p = await projectOr404(ctx, id);
  const a = await studio(ctx, p.courseId, need);
  return { p, a };
}

// ───────────── Views ─────────────

const statusOf = (p: { status: string; resourceId: string | null; outputKey: string | null }) => (p.status === 'PUBLISHED' && !p.resourceId ? (p.outputKey ? 'READY' : 'DRAFT') : p.status);

function head(p: Awaited<ReturnType<typeof projectOr404>>) {
  return {
    id: p.id,
    courseId: p.courseId,
    title: p.title,
    method: p.method,
    status: statusOf(p),
    aspect: p.aspect,
    durationMs: p.durationMs,
    revision: p.revision,
    outputRevision: p.outputRevision,
    resourceId: p.resourceId,
    nodeId: p.nodeId,
    element: p.element,
    folderId: p.folderId,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function renderView(r: Prisma.LmsAnimationRenderGetPayload<object>) {
  return { id: r.id, status: r.status, progress: r.progress, revision: r.revision, error: r.error, outputSize: r.outputSize, durationMs: r.durationMs, width: r.width, height: r.height, fps: r.fps, stats: r.stats, cancelRequested: r.cancelRequested, createdAt: r.createdAt.toISOString(), startedAt: r.startedAt?.toISOString() ?? null, finishedAt: r.finishedAt?.toISOString() ?? null };
}

export async function listProjects(ctx: Ctx, courseId: string) {
  const a = await studio(ctx, courseId);
  const rows = await prisma.lmsAnimation.findMany({ where: { courseId, collegeId: ctx.collegeId }, orderBy: { updatedAt: 'desc' } });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById).filter((x): x is string => !!x))] } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  return {
    course: { id: a.course.id, code: a.course.code, title: a.course.title, layout: a.course.layout, tabs: a.course.tabs, pedagogy: a.course.pedagogy, levelNames: a.course.levelNames, resourceTypes: a.course.resourceTypes, status: a.course.status },
    can: a.studio,
    items: rows.map((r) => ({ ...head(r), by: r.createdById ? (names.get(r.createdById) ?? null) : null })),
  };
}

export async function getProject(ctx: Ctx, id: string) {
  const { p, a } = await project(ctx, id);
  const [assets, renders, outline, folders] = await Promise.all([
    prisma.lmsAnimationAsset.findMany({ where: { animationId: p.id, collegeId: ctx.collegeId }, orderBy: { createdAt: 'asc' } }),
    prisma.lmsAnimationRender.findMany({ where: { animationId: p.id }, orderBy: { createdAt: 'desc' }, take: 5 }),
    prisma.lmsOutlineNode.findMany({ where: { courseId: p.courseId }, orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }], select: { id: true, parentId: true, level: true, title: true, sortOrder: true } }),
    prisma.lmsResourceFolder.findMany({ where: { courseId: p.courseId }, select: { id: true, name: true, parentId: true, nodeId: true, element: true } }),
  ]);
  const checked = checkDoc(p.doc, env.ANIMATION_MAX_SECONDS);
  return {
    project: { ...head(p), generator: p.generator },
    // A doc that no longer passes (an old version that can't be lifted) is still returned, so nothing is lost.
    doc: checked.ok ? checked.doc : p.doc,
    docIssues: checked.ok ? [] : checked.issues,
    assets: await Promise.all(assets.map(async (x) => ({ id: x.id, kind: x.kind, fileName: x.fileName, mimeType: x.mimeType, size: x.size, durationMs: x.durationMs, width: x.width, height: x.height, source: x.source, url: await storage.signedUrl(x.fileKey, 6 * 3600) }))),
    renders: renders.map(renderView),
    output: p.outputKey ? { url: await storage.signedUrl(p.outputKey, 2 * 3600), revision: p.outputRevision, size: p.outputSize } : null,
    course: { id: a.course.id, code: a.course.code, title: a.course.title, layout: a.course.layout, tabs: a.course.tabs, pedagogy: a.course.pedagogy, levelNames: a.course.levelNames, status: a.course.status, video: a.course.layout === 'TABS' || resourceTypesOf(a.course.resourceTypes).video.on },
    outline,
    folders,
    can: a.studio,
  };
}

// ───────────── Create, save, duplicate, delete ─────────────

const aspect = z.enum(['16:9', '4:3', '1:1', '9:16']).default('16:9');
const theme = z.enum(['paper', 'slate', 'chalk', 'ocean', 'contrast']).default('paper');
const place = { nodeId: z.string().min(1).nullish(), element: optText(60), folderId: z.string().min(1).nullish() };
export const generatorInput = z.object({
  topic: z.string().trim().max(6000).default(''),
  script: optText(20000),
  template: z.string().trim().max(60).nullish(),
  level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).default('BEGINNER'),
  codeLanguage: z.enum(['python', 'javascript', 'c', 'cpp', 'java']).default('python'),
  durationSec: z.coerce.number().int().min(20).max(1200).default(90),
  fields: z.record(z.string().max(40), z.string().max(4000)).optional(),
  /** Let the local AI draft the storyboard (template, steps, examples) — when it's switched on and ready. */
  useAi: z.boolean().default(false),
  /** describe: follow the teacher's description scene by scene · template: pick a template and fill it. */
  aiMode: z.enum(['describe', 'template']).default('describe'),
  /** A program to animate exactly as written (a Notion page's code part): run step by step — no AI — when it's Python. */
  code: z.string().max(20000).nullish(),
});
export const createInput = z.object({
  title: z.string().trim().min(2, 'Give it a title').max(160),
  method: z.enum(['MANUAL', 'AUTO']),
  aspect,
  theme,
  ...place,
  generator: generatorInput.optional(),
});

// ───────────── Generating with the AI: a background job (it can take minutes on a CPU server) ─────────────

type GenJob = { id: string; collegeId: string; userId: string; courseId: string; status: 'running' | 'done' | 'failed'; stage: string; projectId?: string; notes?: string[]; error?: string; fields?: Record<string, string>; scenes?: unknown[]; at: number };
const genJobs = new Map<string, GenJob>();
function sweepJobs() {
  for (const [id, j] of genJobs) if (Date.now() - j.at > 3600_000) genJobs.delete(id);
}

export async function createProject(ctx: Ctx, courseId: string, v: z.infer<typeof createInput>) {
  const a = await studio(ctx, courseId);
  if (!a.studio.create) throw errors.forbidden('You can’t add resources to this course');
  await placeOf(courseId, v);
  // A data-structures / algorithms topic, or a loop adding up the teacher's numbers, is built straight from the steps
  // themselves (exact) — no AI, no waiting.
  if (v.method !== 'AUTO' || !v.generator?.useAi || !llmStatus().enabled || dsaTopic(v.title, v.generator) || loopTopic(v.title, v.generator) || standardTopic(v.title, v.generator) || ownProgram(v.generator.code)) return createNow(ctx, courseId, v);
  if (!v.generator.topic && !v.generator.script) throw errors.validation('Some fields need attention', [{ path: 'generator.topic', message: 'Describe what the animation should show' }]);
  // "Follow my description" needs the AI to read it. Not answering: say so, and build nothing — a template's demo
  // would be a different animation from the one described.
  const down = await llmReachable();
  if (down && v.generator.aiMode === 'describe') {
    if (standardRecipe([v.title, v.generator.topic, v.generator.script ?? ''].join('\n'))) return createNow(ctx, courseId, { ...v, generator: { ...v.generator, useAi: false } });
    throw errors.unavailable(`${down} Nothing was created — try again once it’s back.`);
  }
  sweepJobs();
  const mine = [...genJobs.values()].find((j) => j.userId === ctx.userId && j.status === 'running');
  if (mine) return { jobId: mine.id };
  const job: GenJob = { id: randomUUID(), collegeId: ctx.collegeId, userId: ctx.userId, courseId, status: 'running', stage: 'The AI is reading your description…', at: Date.now() };
  genJobs.set(job.id, job);
  void createNow(ctx, courseId, v, (stage) => (job.stage = stage))
    .then((r) => Object.assign(job, { status: 'done', projectId: r.id, notes: r.notes, stage: 'Done' }))
    .catch((e) => {
      const err = e as { message: string; details?: Array<{ path: string; message: string }> };
      Object.assign(job, { status: 'failed', error: err.message, fields: Object.fromEntries((err.details ?? []).map((d) => [d.path, d.message])) });
    });
  return { jobId: job.id };
}

export async function generationStatus(ctx: Ctx, jobId: string) {
  const j = genJobs.get(jobId);
  if (!j || j.collegeId !== ctx.collegeId || j.userId !== ctx.userId) throw errors.notFound('Generation');
  return { status: j.status, stage: j.stage, projectId: j.projectId ?? null, notes: j.notes ?? [], error: j.error ?? null, fields: j.fields ?? {}, scenes: j.scenes ?? null, seconds: Math.round((Date.now() - j.at) / 1000) };
}

/** AI inside the editor: scenes from a description, for an open project. Returned, not saved — the editor inserts them (undoable). */
export const aiScenesInput = z.object({
  description: z.string().trim().min(5, 'Describe the scenes you want').max(6000),
  level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).default('BEGINNER'),
  codeLanguage: z.enum(['python', 'javascript', 'c', 'cpp', 'java']).default('python'),
  durationSec: z.coerce.number().int().min(10).max(600).default(45),
  /** The project's pictures to show it with, each with the name the program uses for it ('': the AI looks and names it). */
  pictures: z.array(z.object({ assetId: z.string().min(1), name: z.string().trim().max(60).default('') })).max(12).default([]),
});

/**
 * The pictures the teacher picked, each with the name its program uses: the teacher's (tidied), or what the AI sees in one
 * left unnamed — the file's own name when it can't tell. One picture per name. `named`: the ones the AI named, for a note.
 */
async function picturesFor(ctx: Ctx, animationId: string, wanted: Array<{ assetId: string; name: string }>, stage: (s: string) => void): Promise<{ pictures: Picture[]; named: string[] }> {
  if (!wanted.length) return { pictures: [], named: [] };
  const rows = await prisma.lmsAnimationAsset.findMany({ where: { animationId, collegeId: ctx.collegeId, kind: 'IMAGE', id: { in: wanted.map((w) => w.assetId) } } });
  const pictures: Picture[] = [];
  const named: string[] = [];
  for (const w of wanted) {
    const a = rows.find((r) => r.id === w.assetId);
    if (!a) continue;
    let name = pictureName(w.name);
    if (!name) {
      stage(`The AI is looking at ${a.fileName}…`);
      name = await storage
        .get(a.fileKey)
        .then(pictureForAi)
        .then(namePicture)
        .catch(() => '');
      if (name) named.push(`${a.fileName} as “${name}”`);
      else name = pictureName(a.fileName);
    }
    if (name && !pictures.some((x) => x.name === name)) pictures.push({ name, assetId: a.id, w: a.width, h: a.height });
  }
  return { pictures, named };
}

export async function startAiScenes(ctx: Ctx, id: string, v: z.infer<typeof aiScenesInput>) {
  const { p } = await project(ctx, id);
  const st = llmStatus();
  if (!st.enabled) throw errors.unavailable(st.reason ?? 'The local AI is off');
  sweepJobs();
  const mine = [...genJobs.values()].find((j) => j.userId === ctx.userId && j.status === 'running');
  if (mine) return { jobId: mine.id };
  const checked = checkDoc(p.doc, env.ANIMATION_MAX_SECONDS);
  const base = checked.ok ? checked.doc : newDoc();
  const job: GenJob = { id: randomUUID(), collegeId: ctx.collegeId, userId: ctx.userId, courseId: p.courseId, status: 'running', stage: 'The AI is planning your scenes…', at: Date.now() };
  genJobs.set(job.id, job);
  void (async () => {
    const stage = (s: string) => (job.stage = s);
    const { pictures, named } = await picturesFor(ctx, p.id, v.pictures, stage);
    // Pictures always move by a program, run in Python: asked for another language, it runs behind the scenes, no code shown.
    const noCode = wantsNoCode(v.description) || (pictures.length > 0 && v.codeLanguage !== 'python');
    const standard = pictures.length ? null : standardRecipe(v.description);
    const program: AiProgram | null = standard
      ? { ok: true, code: standard.code, title: standard.title, summary: standard.summary, trace: tracePython(standard.code), tries: 0, ms: 0, corrected: null }
      : await programFor(p.title, v.description, v.level, v.codeLanguage, stage, noCode, pictures.map((x) => x.name));
    // With pictures it's their program or nothing: scenes without the pictures aren't what was asked, and a program that
    // broke the request's own rules (lost a thing, wrong number of places) was already turned down.
    if (pictures.length && !program?.ok) {
      const why = program && !program.ok && program.reason ? ` — ${program.reason}` : '';
      throw new Error(`The AI couldn’t work this out with your pictures${why}. Try saying it more simply: what is in each place at the start, then what happens, step by step.`);
    }
    const plan = program?.ok ? null : await draftScenePlan({ title: p.title, description: v.description, level: v.level, codeLanguage: v.codeLanguage, durationSec: v.durationSec, noCode });
    job.stage = 'Building the scenes…';
    const r = generate({ title: p.title, topic: '', level: v.level, codeLanguage: v.codeLanguage, durationSec: v.durationSec, aspect: base.aspect, theme: base.theme, plan: plan ?? undefined, program: program?.ok ? program : undefined, pictures, noCode, maxSec: env.ANIMATION_MAX_SECONDS });
    // The plan's own title scene is left out: these scenes go into a lesson that has one.
    const scenes = r.doc.scenes.slice(1);
    const test = checkDoc({ ...base, scenes }, env.ANIMATION_MAX_SECONDS * 4);
    if (!test.ok) throw new Error(`The scenes didn’t pass their checks: ${test.issues[0]?.message}`);
    const ms = (program?.ms ?? 0) + (plan?.ms ?? 0);
    const note = program?.ok
      ? `${scenes.length} scene${scenes.length === 1 ? '' : 's'}: the local AI wrote the program in ${Math.round(ms / 1000)} s, and every value comes from running it — check the program does what you asked.`
      : `${scenes.length} scene${scenes.length === 1 ? '' : 's'} planned by the local AI in ${Math.round(ms / 1000)} s — check them before publishing.`;
    const notes = [note];
    if (named.length) notes.push(`The AI named ${named.join(', ')} — rename a picture before generating if that’s wrong.`);
    Object.assign(job, { status: 'done', stage: 'Done', scenes, notes });
  })().catch((e) => Object.assign(job, { status: 'failed', error: (e as Error).message }));
  return { jobId: job.id };
}

async function createNow(ctx: Ctx, courseId: string, v: z.infer<typeof createInput>, stage: (s: string) => void = () => undefined) {
  const a = await studio(ctx, courseId);
  const at = await placeOf(courseId, v);
  let doc: AnimationDoc = newDoc(v.aspect, v.theme, env.ANIMATION_FPS);
  let notes: string[] = [];
  let generator: Prisma.InputJsonValue | undefined;
  if (v.method === 'AUTO') {
    const g = v.generator ?? generatorInput.parse({});
    if (!g.topic && !g.script && !g.code) throw errors.validation('Some fields need attention', [{ path: 'generator.topic', message: 'Describe the topic, or paste a script' }]);
    // The teacher's own program (a page's code part): run exactly as written — every value from running it. One that
    // doesn't run here (another language) is shown by what it does, with no code on screen — never as different code.
    const own = ownProgram(g.code);
    if (g.code && !g.topic.trim()) g.topic = g.code;
    // 1. The local AI drafts the storyboard (when asked and ready); any failure falls back to the rules, with a note.
    let ai: Awaited<ReturnType<typeof draftStoryboard>> | null = null;
    let plan: (ScenePlan & { ms: number }) | null = null;
    const aiNotes: string[] = [];
    // "Bubble sort with 5 numbers", "BFS from A" …: the algorithm itself makes every step, so they're always right — a
    // small model would only guess them. The AI is skipped for these, whichever way it is set.
    const loop = own ? null : loopTopic(v.title, g);
    const dsa = own ? 'own' : (dsaTopic(v.title, g) ?? (loop ? 'loop' : null));
    if (own) aiNotes.push('Your program was run exactly as written, one step at a time — every value comes from running it.');
    if (dsa && dsa !== 'own' && g.useAi) aiNotes.push(loop ? `Recognised as a loop adding up your numbers (${loop.join(', ')}): every pass and running total is worked out from them, so the AI wasn’t needed.` : 'Recognised as a data structures / algorithms topic: every step comes from running the algorithm itself, so the AI wasn’t needed.');
    // Something to work out ("multiply 5, 2, 1, 4", "factorial of 5"): the AI writes the program, the engine runs it — every
    // value shown is computed. A concept with nothing to compute, or a program that didn't run, goes on the usual way.
    let program: AiProgram | null = null;
    // What the rules can write and run themselves (Fibonacci, factorial, an average …): used when the AI can't.
    // Only a built-in program that answers exactly this request may stand in when the AI can't (not "largest" for
    // "second largest").
    const recipe = standardRecipe([v.title, g.topic, g.script ?? ''].join('\n'));
    // A standard request ("Fibonacci, first 8 terms"): the rules' own program, exact and instant — no AI needed.
    const standard = !dsa ? standardTopic(v.title, g) : null;
    if (standard) aiNotes.push(`Recognised as “${standard.title}”: the program was written from your values and run step by step, so the AI wasn’t needed.`);
    // "No code" / "code venam": the steps in boxes and words only — the program (if any) runs behind the scenes.
    const noCode = wantsNoCode([v.title, g.topic, g.script ?? ''].join('\n')) || (!!g.code && !own);
    if (noCode) aiNotes.push('No code is shown, as asked: the steps appear as boxes and words.');
    if (g.useAi && !dsa && !standard) {
      try {
        program = await programFor(v.title, [g.topic, g.script].filter(Boolean).join('\n'), g.level, g.codeLanguage, stage, noCode);
      } catch (e) {
        if (aiDown(e) && g.aiMode === 'describe' && !recipe) throw errors.unavailable(`${(e as Error).message} Nothing was created — try again once it’s back.`);
        aiNotes.push(`The local AI couldn’t write a program for this (${(e as Error).message})${recipe ? `, so the rules’ own “${recipe.title}” program was run instead` : ''}.`);
      }
      if (program?.ok) aiNotes.push(`The local AI (${env.ANIMATION_LLM_MODEL}, ${Math.round(program.ms / 1000)} s) wrote the program${program.tries > 1 ? ' on its second try' : ''}${program.corrected ? `, checked its output and corrected it (${program.corrected.replace(/\.$/, '')})` : ''}; every value in the animation comes from running it. Check the program does what you asked.`);
      else if (program?.reason) aiNotes.push(`The local AI wrote a program, but ${program.reason}; the scenes were planned the usual way instead.`);
    }
    const ran = program?.ok ? program : null;
    if (g.useAi && g.aiMode === 'describe' && !dsa && !ran && !recipe && !standard) {
      try {
        stage('The AI is planning your scenes from the description…');
        plan = await draftScenePlan({ title: v.title, description: [g.topic, g.script].filter(Boolean).join('\n'), level: g.level, codeLanguage: g.codeLanguage, durationSec: g.durationSec, noCode });
        aiNotes.push(`Planned by the local AI (${env.ANIMATION_LLM_MODEL}, ${Math.round(plan.ms / 1000)} s) from your description: ${plan.scenes.length} scene${plan.scenes.length === 1 ? '' : 's'}. A small model can miss or change details — check every scene before publishing.`);
      } catch (e) {
        if (aiDown(e)) throw errors.unavailable(`${(e as Error).message} Nothing was created — try again once it’s back.`);
        aiNotes.push(`The local AI couldn’t plan scenes from the description (${(e as Error).message}); a template was used instead.`);
      }
    }
    if (g.useAi && !plan && !dsa && !ran && !recipe && !standard) {
      try {
        stage('The AI is drafting the storyboard…');
        ai = await draftStoryboard({ title: v.title, topic: g.topic, script: g.script, level: g.level, codeLanguage: g.codeLanguage, durationSec: g.durationSec }, templates());
        aiNotes.push(`Drafted by the local AI (${env.ANIMATION_LLM_MODEL}, ${Math.round(ai.ms / 1000)} s)${ai.template ? ` with the “${templates().find((t) => t.id === ai!.template)?.name}” template` : ''}. A small model can be wrong — read every scene before publishing.`);
      } catch (e) {
        aiNotes.push(`The local AI couldn’t help this time (${(e as Error).message}), so the storyboard was built by the rules.`);
      }
    }
    // 2. The engine builds the scenes — from the AI's draft plus the teacher's own text, or from the teacher's text alone.
    try {
      const script = ai ? [g.script, ai.steps.join('\n'), ai.code ? `\`\`\`\n${ai.code}\n\`\`\`` : ''].filter(Boolean).join('\n') : g.script;
      const r = generate({
        title: v.title,
        topic: ai ? [g.topic, ai.summary].filter(Boolean).join(' ') : g.topic,
        script,
        // The teacher's own template choice wins over the AI's.
        template: g.template || (ai ? (pickTemplate({ title: v.title, topic: g.topic, script: g.script, level: g.level, codeLanguage: g.codeLanguage, durationSec: g.durationSec }).best ?? ai.template) : null) || null,
        level: g.level,
        codeLanguage: g.codeLanguage,
        durationSec: g.durationSec,
        aspect: v.aspect,
        theme: v.theme,
        fields: { ...(ai?.fields ?? {}), ...(g.fields ?? {}) },
        explain: ai?.steps,
        plan: plan ?? undefined,
        program:
          ran ??
          (own
            ? { title: v.title, summary: 'The program, run one line at a time.', code: own.code, trace: own.trace, by: 'rules' as const, id: 'given' }
            : standard
              ? { title: v.title || standard.title, summary: standard.summary, code: standard.code, trace: tracePython(standard.code), by: 'rules' as const, id: standard.id }
              : undefined),
        noCode,
        maxSec: env.ANIMATION_MAX_SECONDS,
      });
      stage('Building the scenes…');
      const mode = ai || plan || ran ? 'llm' : r.mode;
      const all = [...aiNotes, ...r.notes].map((n) => (n.length > 400 ? `${n.slice(0, 399)}…` : n));
      doc = { ...r.doc, fps: env.ANIMATION_FPS, meta: { generator: { ...(r.doc.meta?.generator ?? { template: r.template }), mode, notes: all.slice(0, 20) } } };
      notes = all;
      generator = { input: g, template: r.template, mode, notes, scores: r.scores, ai: ai ? { model: env.ANIMATION_LLM_MODEL, ms: ai.ms, template: ai.template, summary: ai.summary, steps: ai.steps, code: ai.code } : null, plan: plan ? { model: env.ANIMATION_LLM_MODEL, ms: plan.ms, scenes: plan.scenes } : null, program: ran ? { model: env.ANIMATION_LLM_MODEL, ms: ran.ms, tries: ran.tries, title: ran.title, summary: ran.summary, code: ran.code, steps: ran.trace.steps.length, output: ran.trace.output.slice(0, 20) } : null } as Prisma.InputJsonValue;
    } catch (e) {
      if (e instanceof NeedsOutline) throw errors.validation(e.message, [{ path: 'generator.script', message: e.message }]);
      throw e;
    }
  }
  const checked = checkDoc(doc, env.ANIMATION_MAX_SECONDS);
  if (!checked.ok) throw errors.validation('The generated animation didn’t pass its checks', checked.issues);
  const p = await prisma.lmsAnimation.create({
    data: { collegeId: ctx.collegeId, courseId, ...at, title: v.title, method: v.method, aspect: v.aspect, doc: checked.doc as unknown as Prisma.InputJsonValue, durationMs: docDuration(checked.doc), generator, createdById: ctx.userId, updatedById: ctx.userId },
  });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_animation', entityId: p.id, summary: `${v.method === 'AUTO' ? 'generated' : 'started'} the animation “${p.title}” in ${a.course.code}` });
  return { id: p.id, notes };
}

export const saveInput = z.object({ revision: z.number().int().min(1), doc: z.unknown(), title: z.string().trim().min(2).max(160).optional() });

export async function saveProject(ctx: Ctx, id: string, v: z.infer<typeof saveInput>) {
  const { p } = await project(ctx, id);
  const checked = checkDoc(v.doc, env.ANIMATION_MAX_SECONDS);
  if (!checked.ok) throw errors.validation('The animation has something it can’t save', checked.issues);
  // Images and audio must be this project's own.
  const used = [...assetIdsOf(checked.doc)];
  if (used.length) {
    const own = await prisma.lmsAnimationAsset.count({ where: { id: { in: used }, animationId: p.id, collegeId: ctx.collegeId } });
    if (own !== used.length) throw errors.validation('Some pictures or audio aren’t part of this project', [{ path: 'doc', message: 'Unknown asset' }]);
  }
  // Only the revision it was opened at may be saved over (another tab or person may have saved since).
  const r = await prisma.lmsAnimation.updateMany({
    where: { id: p.id, collegeId: ctx.collegeId, revision: v.revision },
    data: { doc: checked.doc as unknown as Prisma.InputJsonValue, durationMs: docDuration(checked.doc), aspect: checked.doc.aspect, revision: { increment: 1 }, updatedById: ctx.userId, ...(v.title ? { title: v.title } : {}) },
  });
  if (!r.count) throw errors.conflict('This animation was changed in another window since you opened it. Reload it to get the latest version.');
  return { revision: v.revision + 1, durationMs: docDuration(checked.doc) };
}

export const duplicateInput = z.object({ courseId: z.string().min(1), title: z.string().trim().min(2).max(160).optional() });

/** A copy in this or another course of the same college, its assets sharing the stored files. */
export async function duplicateProject(ctx: Ctx, id: string, v: z.infer<typeof duplicateInput>) {
  const { p } = await project(ctx, id);
  const target = await studio(ctx, v.courseId);
  if (!target.studio.create) throw errors.forbidden('You can’t add resources to that course');
  const assets = await prisma.lmsAnimationAsset.findMany({ where: { animationId: p.id, collegeId: ctx.collegeId } });
  const doc = structuredClone(p.doc) as unknown as AnimationDoc;
  const copy = await prisma.$transaction(async (tx) => {
    const c = await tx.lmsAnimation.create({
      data: { collegeId: ctx.collegeId, courseId: v.courseId, title: v.title ?? `${p.title} (copy)`.slice(0, 160), method: p.method, aspect: p.aspect, doc: {}, durationMs: p.durationMs, generator: p.generator ?? undefined, sourceId: p.id, createdById: ctx.userId, updatedById: ctx.userId },
    });
    const map = new Map<string, string>();
    for (const x of assets) {
      const n = await tx.lmsAnimationAsset.create({ data: { collegeId: ctx.collegeId, animationId: c.id, kind: x.kind, fileKey: x.fileKey, fileName: x.fileName, mimeType: x.mimeType, size: x.size, durationMs: x.durationMs, width: x.width, height: x.height, source: x.source, createdById: ctx.userId } });
      map.set(x.id, n.id);
    }
    // New ids for scenes and objects; asset ids pointed at the copies.
    doc.scenes = doc.scenes.map((s) => {
      const k = cloneScene(s);
      k.objects.forEach((o) => o.props.assetId && (o.props.assetId = map.get(o.props.assetId) ?? o.props.assetId));
      k.narration.forEach((n) => (n.assetId = map.get(n.assetId) ?? n.assetId));
      return k;
    });
    doc.music = doc.music.map((m) => ({ ...m, assetId: map.get(m.assetId) ?? m.assetId }));
    await tx.lmsAnimation.update({ where: { id: c.id }, data: { doc: doc as unknown as Prisma.InputJsonValue } });
    return c;
  });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_animation', entityId: copy.id, summary: `copied the animation “${p.title}” to ${target.course.code}` });
  return { id: copy.id };
}

/** A stored file goes once nothing uses it — another project's copy, a course's resource, a duplicated course (lms/files.ts). */
const removeIfUnused = (key: string | null) => removeUnused([key]);

export const deleteQuery = z.object({ resource: z.enum(['true', 'false']).default('false') });

/** The project, its renders and assets — and, if asked, the lesson video published from it. */
export async function deleteProject(ctx: Ctx, id: string, withResource: boolean) {
  const { p, a } = await project(ctx, id, 'delete');
  const busy = await prisma.lmsAnimationRender.count({ where: { animationId: p.id, status: 'RUNNING' } });
  if (busy) throw errors.conflict('An export of this animation is running. Cancel it first.');
  const [assets, renders, resource] = await Promise.all([
    prisma.lmsAnimationAsset.findMany({ where: { animationId: p.id }, select: { fileKey: true } }),
    prisma.lmsAnimationRender.findMany({ where: { animationId: p.id }, select: { outputKey: true } }),
    p.resourceId ? prisma.lmsResource.findUnique({ where: { id: p.resourceId }, select: { id: true, title: true } }) : null,
  ]);
  await prisma.$transaction([...(withResource && resource ? [prisma.lmsResource.delete({ where: { id: resource.id } })] : []), prisma.lmsAnimation.delete({ where: { id: p.id } })]);
  for (const k of new Set([...assets.map((x) => x.fileKey), ...renders.map((r) => r.outputKey), p.outputKey])) await removeIfUnused(k ?? null);
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_animation', entityId: p.id, summary: `removed the animation “${p.title}”${withResource && resource ? ' and its lesson video' : ''} from ${a.course.code}` });
  return { ok: true };
}

// ───────────── Assets: pictures and audio ─────────────

export const assetInput = z.object({ source: z.enum(['UPLOAD', 'RECORDING']).default('UPLOAD') });

export async function addAsset(ctx: Ctx, id: string, file: UploadedFile | undefined, v: z.infer<typeof assetInput>) {
  const { p } = await project(ctx, id);
  if (!file) throw errors.badRequest('Choose a file');
  if (file.size > env.ANIMATION_MAX_ASSET_MB * 1048576) throw errors.badRequest(`Keep pictures and audio under ${env.ANIMATION_MAX_ASSET_MB} MB`);
  const count = await prisma.lmsAnimationAsset.count({ where: { animationId: p.id } });
  if (count >= 200) throw errors.badRequest('This project has 200 files already — remove some first');
  const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
  const kind = sniff(file.buffer);
  const image = kind === 'png' || kind === 'jpg' || kind === 'webp';
  if (image && !(IMAGE_EXT as readonly string[]).includes(ext)) throw errors.badRequest('Pictures can be PNG, JPG or WebP');
  if (!image && (kind !== 'audio' || !(AUDIO_EXT as readonly string[]).includes(ext))) throw errors.badRequest('Upload a PNG, JPG or WebP picture, or MP3, WAV, M4A, OGG or WebM audio');
  const mime = image ? `image/${kind === 'jpg' ? 'jpeg' : kind}` : file.mimetype.startsWith('audio/') || file.mimetype.startsWith('video/webm') ? file.mimetype.replace('video/', 'audio/') : 'audio/mpeg';
  let durationMs: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  // Read its facts with ffprobe — this also proves the file is real media.
  const dir = await mkdtemp(join(tmpdir(), 'kalvi-asset-'));
  try {
    const path = join(dir, `f.${ext}`);
    await writeFile(path, file.buffer);
    const facts = await probe(path);
    if (!image) {
      if (!facts?.audio || facts.durationMs <= 0) throw errors.badRequest('That audio file can’t be read');
      durationMs = facts.durationMs;
      if (durationMs > env.ANIMATION_MAX_SECONDS * 1000) throw errors.badRequest(`Keep audio under ${Math.round(env.ANIMATION_MAX_SECONDS / 60)} minutes`);
    } else if (facts?.video) {
      width = facts.video.width;
      height = facts.video.height;
      if (width * height > 40_000_000) throw errors.badRequest('That picture is too large — keep it under 40 megapixels');
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
  const key = tenantKey(ctx.collegeId, 'lms', file.originalname);
  await storage.put(key, file.buffer, mime);
  const a = await prisma.lmsAnimationAsset.create({ data: { collegeId: ctx.collegeId, animationId: p.id, kind: image ? 'IMAGE' : 'AUDIO', fileKey: key, fileName: file.originalname.slice(0, 200), mimeType: mime, size: file.size, durationMs, width, height, source: v.source, createdById: ctx.userId } });
  return { id: a.id, kind: a.kind, fileName: a.fileName, mimeType: a.mimeType, size: a.size, durationMs, width, height, source: a.source, url: await storage.signedUrl(key, 6 * 3600) };
}

export async function removeAsset(ctx: Ctx, id: string, assetId: string) {
  const { p } = await project(ctx, id);
  const x = await prisma.lmsAnimationAsset.findFirst({ where: { id: assetId, animationId: p.id, collegeId: ctx.collegeId } });
  if (!x) throw errors.notFound('File');
  const checked = checkDoc(p.doc, env.ANIMATION_MAX_SECONDS);
  if (checked.ok && assetIdsOf(checked.doc).has(x.id)) throw errors.conflict('This file is still used in the animation. Remove it from the scenes first, and save.');
  await prisma.lmsAnimationAsset.delete({ where: { id: x.id } });
  await removeIfUnused(x.fileKey);
  return { ok: true };
}

export const ttsInput = z.object({ text: z.string().trim().min(1).max(2000), voice: z.string().trim().min(1).max(120), provider: z.string().default('piper') });

export async function speak(ctx: Ctx, id: string, v: z.infer<typeof ttsInput>) {
  const { p } = await project(ctx, id);
  const provider = narrationProviders.find((x) => x.id === v.provider);
  if (!provider || !(await provider.voices()).length) throw errors.badRequest('Text-to-speech isn’t set up on this server');
  const wav = await provider.synthesize(v.text, v.voice).catch((e: Error) => {
    throw errors.badRequest(e.message);
  });
  return addAsset(ctx, p.id, { buffer: wav, mimetype: 'audio/wav', originalname: `narration-${Date.now()}.wav`, size: wav.length }, { source: 'UPLOAD' }).then(async (a) => {
    await prisma.lmsAnimationAsset.update({ where: { id: a.id }, data: { source: 'TTS' } });
    return { ...a, source: 'TTS' };
  });
}

// ───────────── Export (render queue) ─────────────

export async function exportVideo(ctx: Ctx, id: string) {
  const { p } = await project(ctx, id);
  const enc = await encoders();
  if (!enc.ok) throw errors.unavailable(enc.error ?? 'Video export isn’t available on this server');
  if (env.ANIMATION_RENDER_CONCURRENCY <= 0) throw errors.unavailable('Video export is switched off on this server');
  const checked = checkDoc(p.doc, env.ANIMATION_MAX_SECONDS);
  if (!checked.ok) throw errors.validation('Fix these before exporting', checked.issues);
  // One at a time per project: a waiting or running export is returned, not doubled.
  const open = await prisma.lmsAnimationRender.findFirst({ where: { animationId: p.id, status: { in: ['QUEUED', 'RUNNING'] } }, orderBy: { createdAt: 'desc' } });
  if (open) return { render: renderView(open), reused: true };
  // This exact revision was already exported: nothing to do.
  if (p.outputKey && p.outputRevision === p.revision) {
    const done = await prisma.lmsAnimationRender.findFirst({ where: { animationId: p.id, status: 'DONE', revision: p.revision }, orderBy: { createdAt: 'desc' } });
    if (done) return { render: renderView(done), reused: true };
  }
  const [queued, mine] = await Promise.all([
    prisma.lmsAnimationRender.count({ where: { collegeId: ctx.collegeId, status: { in: ['QUEUED', 'RUNNING'] } } }),
    prisma.lmsAnimationRender.count({ where: { requestedById: ctx.userId, createdAt: { gte: new Date(Date.now() - 3600_000) } } }),
  ]);
  if (queued >= env.ANIMATION_MAX_QUEUED_PER_COLLEGE) throw errors.conflict(`${queued} exports from your college are already waiting. Try again when one finishes.`);
  if (mine >= env.ANIMATION_EXPORTS_PER_HOUR) throw new AppError('RATE_LIMITED', `You can export ${env.ANIMATION_EXPORTS_PER_HOUR} videos an hour. Try again later.`);
  const r = await prisma.lmsAnimationRender.create({ data: { collegeId: ctx.collegeId, animationId: p.id, revision: p.revision, requestedById: ctx.userId, ...exportSize(checked.doc.aspect), fps: env.ANIMATION_FPS } });
  await settleProject(p.id);
  const ahead = await prisma.lmsAnimationRender.count({ where: { status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { lt: r.createdAt } } });
  return { render: renderView(r), reused: false, ahead };
}

export async function renderStatus(ctx: Ctx, id: string, renderId: string) {
  const { p } = await project(ctx, id);
  const r = await prisma.lmsAnimationRender.findFirst({ where: { id: renderId, animationId: p.id } });
  if (!r) throw errors.notFound('Export');
  const ahead = r.status === 'QUEUED' ? await prisma.lmsAnimationRender.count({ where: { status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { lt: r.createdAt } } }) : 0;
  return { render: renderView(r), ahead, output: r.status === 'DONE' && r.outputKey ? { url: await storage.signedUrl(r.outputKey, 2 * 3600) } : null };
}

export async function cancelRender(ctx: Ctx, id: string, renderId: string) {
  const { p } = await project(ctx, id);
  const r = await prisma.lmsAnimationRender.findFirst({ where: { id: renderId, animationId: p.id } });
  if (!r) throw errors.notFound('Export');
  if (r.status === 'QUEUED') {
    await prisma.lmsAnimationRender.updateMany({ where: { id: r.id, status: 'QUEUED' }, data: { status: 'CANCELLED', cancelRequested: true, finishedAt: new Date() } });
    await settleProject(p.id);
  } else if (r.status === 'RUNNING') await prisma.lmsAnimationRender.update({ where: { id: r.id }, data: { cancelRequested: true } });
  return { ok: true };
}

/** A failed or cancelled export, tried again (a new queue row, so the history stays). */
export async function retryRender(ctx: Ctx, id: string) {
  return exportVideo(ctx, id);
}

export async function downloadUrl(ctx: Ctx, id: string) {
  const { p } = await project(ctx, id);
  if (!p.outputKey) throw errors.notFound('Video');
  const name = `${p.title.replace(/[^\w .-]+/g, '').trim() || 'animation'}.mp4`;
  return storage.signedUrl(p.outputKey, 600, name);
}

// ───────────── Publishing to a lesson ─────────────

export const publishInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: optText(2000),
  ...place,
  visible: z.boolean().default(true),
  /** STEPS: students step through it (Next / Back), the video one click away · VIDEO: students watch the video only. */
  studentView: z.enum(['STEPS', 'VIDEO']).default('STEPS'),
});

/**
 * Publishes the animation as an ordinary I Do video resource at the place picked. With an export, the resource plays
 * the newest render itself (no copy of the file) and — Step by step — the step-through player too. Without one it's
 * published all the same: the lesson plays the animation itself — the step-through player, drawn live in the browser
 * (Next, Back, Play all) — so no video file, and no FFmpeg, is needed. Students' progress on an existing resource is kept.
 */
export async function publish(ctx: Ctx, id: string, v: z.infer<typeof publishInput>) {
  const { p, a } = await project(ctx, id);
  const video = !!(p.outputKey && p.outputSize);
  const snap = checkDoc(p.doc, env.ANIMATION_MAX_SECONDS);
  // With no video, the animation itself is what students play: it has to be one the player can draw.
  if (!video && !snap.ok) throw errors.badRequest(`It can’t be published yet — ${snap.issues[0]?.message ?? 'the animation has a problem'}`);
  const at = await placeOf(p.courseId, v);
  videoAllowed(a.course, at.element, p.outputSize ?? 0);
  const fileName = `${p.title.replace(/[^\w .-]+/g, '').trim().slice(0, 150) || 'animation'}.mp4`;
  // The video file, when there is one; else none — the lesson's viewer still takes it as a video, played by the step player.
  const file = { fileKey: video ? p.outputKey : null, fileName, fileSize: video ? p.outputSize : null, mimeType: 'video/mp4' };
  const existing = p.resourceId ? await prisma.lmsResource.findFirst({ where: { id: p.resourceId, courseId: p.courseId } }) : null;
  let resourceId: string;
  if (existing) {
    if (!a.can.editResources && !a.studio.create) throw errors.forbidden('You can’t change this course’s resources');
    const oldKey = existing.fileKey;
    await prisma.lmsResource.update({ where: { id: existing.id }, data: { title: v.title, description: v.description, ...at, visible: v.visible, ...file, download: video ? (existing.fileKey ? existing.download : true) : false } });
    resourceId = existing.id;
    if (oldKey && oldKey !== file.fileKey) await removeIfUnused(oldKey);
  } else {
    if (!a.studio.create) throw errors.forbidden('You can’t add resources to this course');
    const r = await prisma.lmsResource.create({ data: { collegeId: ctx.collegeId, courseId: p.courseId, ...at, kind: 'FILE', title: v.title, description: v.description, ...file, visible: v.visible, download: video, tags: ['Animation'], sortOrder: await nextResourceOrder(p.courseId), createdById: ctx.userId } });
    resourceId = r.id;
  }
  // Students step through this copy (the step-through player) until it's published again — always, with no video.
  await prisma.lmsAnimation.update({ where: { id: p.id }, data: { resourceId, status: 'PUBLISHED', ...at, ...((v.studentView === 'STEPS' || !video) && snap.ok ? { publishedDoc: snap.doc as unknown as Prisma.InputJsonValue, publishedAt: new Date() } : { publishedDoc: Prisma.DbNull, publishedAt: null }) } });
  await audit(actor(ctx), { action: existing ? 'update' : 'create', entityType: 'lms_resource', entityId: resourceId, summary: `${existing ? 'updated the video of' : 'published'} the animation “${v.title}” in ${a.course.code}${video ? '' : ' (played as an animation, no video file)'}` });
  return { resourceId, updated: !!existing, video };
}

// ───────────── Students: the step-through player ─────────────

/**
 * The published animation behind a lesson video, for the step-through player — with the course's own rules: whoever may
 * open the resource may play it (a hidden one: staff only). Students get the published copy, never the draft.
 */
export async function playerData(ctx: Ctx, courseId: string, resourceId: string) {
  const a = await courseAccess(ctx, courseId);
  const r = await prisma.lmsResource.findFirst({ where: { id: resourceId, courseId, collegeId: ctx.collegeId }, include: { animation: true } });
  if (!r || (!r.visible && !a.can.staff) || !r.animation?.publishedDoc) throw errors.notFound('Animation');
  const checked = checkDoc(r.animation.publishedDoc, env.ANIMATION_MAX_SECONDS);
  if (!checked.ok) throw errors.notFound('Animation');
  const ids = [...assetIdsOf(checked.doc)];
  const assets = ids.length ? await prisma.lmsAnimationAsset.findMany({ where: { id: { in: ids }, animationId: r.animation.id, collegeId: ctx.collegeId } }) : [];
  return {
    title: r.title,
    doc: checked.doc,
    publishedAt: r.animation.publishedAt?.toISOString() ?? null,
    assets: await Promise.all(assets.map(async (x) => ({ id: x.id, kind: x.kind, fileName: x.fileName, mimeType: x.mimeType, size: x.size, durationMs: x.durationMs, width: x.width, height: x.height, source: x.source, url: await storage.signedUrl(x.fileKey, 6 * 3600) }))),
  };
}

// ───────────── Notion pages: animations placed on a page ─────────────

/**
 * An animation placed on a Notion page — a part of its own, or under a part ("View animated video"). Whoever may read
 * the page may play it, but only one the page really holds; staff may preview any of the course's. A page goes live
 * when it's saved, so its animations do too: the latest saved version plays.
 */
export async function pageAnimation(ctx: Ctx, courseId: string, key: string, tab: string, animationId: string) {
  const a = await courseAccess(ctx, courseId);
  if (!a.can.staff) {
    const nodeId = key === 'course' ? null : key;
    const page = await prisma.lmsTabPage.findFirst({ where: { courseId, nodeId, tab }, select: { content: true } });
    const c = (page?.content ?? {}) as Record<string, unknown>;
    const under = c._anim && typeof c._anim === 'object' ? Object.values(c._anim as Record<string, unknown>) : [];
    const blocks = Object.keys(c).filter((k) => /^animation\d*$/.test(k)).map((k) => c[k]);
    const ids = [...blocks, ...under].map((x) => (x && typeof x === 'object' ? (x as { id?: unknown }).id : null));
    if (!ids.includes(animationId)) throw errors.notFound('Animation');
  }
  const p = await prisma.lmsAnimation.findFirst({ where: { id: animationId, courseId, collegeId: ctx.collegeId } });
  // Students play the copy published to the page; staff may look at one not published yet.
  const source = p?.publishedDoc ?? (a.can.staff ? p?.doc : null);
  if (!p || !source) throw errors.notFound('Animation');
  const checked = checkDoc(source, env.ANIMATION_MAX_SECONDS);
  if (!checked.ok) throw errors.notFound('Animation');
  const assetIds = [...assetIdsOf(checked.doc)];
  const assets = assetIds.length ? await prisma.lmsAnimationAsset.findMany({ where: { id: { in: assetIds }, animationId: p.id, collegeId: ctx.collegeId } }) : [];
  return {
    title: p.title,
    doc: checked.doc,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    assets: await Promise.all(assets.map(async (x) => ({ id: x.id, kind: x.kind, fileName: x.fileName, mimeType: x.mimeType, size: x.size, durationMs: x.durationMs, width: x.width, height: x.height, source: x.source, url: await storage.signedUrl(x.fileKey, 6 * 3600) }))),
  };
}

export const publishPageInput = z.object({
  title: z.string().trim().min(1, 'Give it a title').max(160),
  /** Under this part ("View animation") — or, none, a block of its own. */
  part: z.string().trim().max(60).nullish(),
  /** A new block: after this part. */
  after: z.string().trim().max(60).nullish(),
});

/**
 * Publish to page: the animation goes on its own topic and tab's Notion page — a block of its own, or under a part as
 * "View animation" — and students play the copy taken now (later edits reach them when it's published again).
 */
export async function publishToPage(ctx: Ctx, id: string, v: z.infer<typeof publishPageInput>) {
  const { p, a } = await project(ctx, id);
  if (!p.element) throw errors.badRequest('This animation isn’t meant for a Notion page — start it from the page’s Animate');
  const snap = checkDoc(p.doc, env.ANIMATION_MAX_SECONDS);
  if (!snap.ok) throw errors.badRequest(`It can’t be published yet — ${snap.issues[0]?.message ?? 'the animation has a problem'}`);
  const placed = await placeAnimation(ctx, p.courseId, p.nodeId, p.element, { id: p.id, title: v.title }, { part: v.part ?? null, after: v.after ?? null });
  await prisma.lmsAnimation.update({ where: { id: p.id }, data: { title: v.title, status: 'PUBLISHED', publishedDoc: snap.doc as unknown as Prisma.InputJsonValue, publishedAt: new Date() } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_animation', entityId: p.id, summary: `published the animation “${v.title}” to a Notion page in ${a.course.code}` });
  return { key: placed.key };
}

/** A program that runs here as written (Python), with steps to show: it is animated exactly; null otherwise. */
function ownProgram(code: string | null | undefined) {
  if (!code?.trim()) return null;
  const tidy = tidyProgram(code);
  try {
    const trace = tracePython(tidy);
    return trace.steps.length ? { code: tidy, trace } : null;
  } catch {
    return null;
  }
}

// ───────────── Generator helpers and capabilities ─────────────

export function templates() {
  return listTemplates().map((t) => ({ id: t.id, name: t.name, category: t.category, description: t.description, fields: t.fields }));
}

/** The step-by-step data structures / algorithms templates (generator/dsa). */
const DSA_TEMPLATES = ['sorting', 'searching', 'stack', 'queue', 'linked-list', 'hashing', 'bst', 'heap', 'graph-search', 'dijkstra', 'mst', 'topological-sort', 'avl', 'circular-queue', 'two-pointers'];
/**
 * The DSA topic the trainer's text names — "Explain bubble sort with 5 numbers", "BFS from A" — built by running the
 * algorithm itself; null when it names none, or when the trainer picked a template of another kind.
 */
function dsaTopic(title: string, g: { topic?: string | null; script?: string | null; template?: string | null }) {
  if (g.template && !DSA_TEMPLATES.includes(g.template)) return null;
  return algoOf([title, g.topic ?? '', g.script ?? ''].join('\n'));
}
/**
 * A request with something to work out, in Python: the AI writes the program and the engine runs it (null: not such a
 * request, or the AI is off). Other languages keep the usual path — the step-by-step run is Python's.
 */
async function programFor(title: string, description: string, level: string, codeLanguage: string, stage: (s: string) => void, noCode = false, pictures: string[] = []): Promise<AiProgram | null> {
  // With no code on screen the language doesn't matter: the program only runs behind the scenes. With the teacher's
  // pictures there's always something to show: the pictures, moved by the program.
  if ((codeLanguage !== 'python' && !noCode) || !description.trim() || (!pictures.length && !asksForProgram(`${title}\n${description}`)) || !llmStatus().enabled) return null;
  // "Scene 1: … Scene 2: …": the teacher planned the scenes themselves — those are followed, not replaced by a run.
  if (!pictures.length && (description.match(/(?:^|\n|[.!?]\s+)\s*(?:scene|slide)\s*\d+\s*[:.)-]/gi) ?? []).length >= 2) return null;
  stage(pictures.length ? 'The AI is writing the program for your pictures…' : 'The AI is writing the program…');
  const r = await draftProgram({ title, description, level, noCode, pictures });
  if (r.ok) stage('Running it step by step…');
  return r;
}

/** A standard request the rules' own program does exactly (Fibonacci, factorial, the largest of the teacher's numbers …). */
function standardTopic(title: string, g: { topic?: string | null; script?: string | null; template?: string | null }) {
  if (g.template && g.template !== 'auto') return null;
  return standardRecipe([title, g.topic ?? '', g.script ?? ''].join('\n'));
}

/** "Iterate 5, 2, 1, 4 and sum each step": the numbers a loop adds up (the for-loop template); null when it isn't that. */
function loopTopic(title: string, g: { topic?: string | null; script?: string | null; template?: string | null }) {
  if (g.template && g.template !== 'for-loop') return null;
  const text = [title, g.topic ?? '', g.script ?? ''].join('\n');
  // Asking for something other than a sum (an average, a product …), or for no code, it isn't the sum template's.
  if (wantsNoCode(text)) return null;
  const recipe = recipeFor(text);
  if (recipe && recipe.id !== 'sum') return null;
  return loopSumOf(text);
}

export const outlineInput = z.object({ title: z.string().trim().min(2).max(160), topic: z.string().trim().min(5).max(4000), level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).default('BEGINNER') });

export async function outline(ctx: Ctx, courseId: string, v: z.infer<typeof outlineInput>) {
  await studio(ctx, courseId);
  try {
    return { steps: await draftOutline(v.title, v.topic, v.level), source: 'local-llm' };
  } catch (e) {
    throw errors.unavailable((e as Error).message);
  }
}

export async function capabilities(ctx: Ctx, courseId: string) {
  await studio(ctx, courseId);
  const [enc, voices] = await Promise.all([encoders(), Promise.all(narrationProviders.map(async (n) => ({ provider: n.id, voices: await n.voices().catch(() => []) })))]);
  return {
    export: { ok: enc.ok && env.ANIMATION_RENDER_CONCURRENCY > 0, error: enc.ok ? (env.ANIMATION_RENDER_CONCURRENCY > 0 ? null : 'Export is switched off on this server') : enc.error, encoder: enc.video, fps: env.ANIMATION_FPS, height: env.ANIMATION_EXPORT_HEIGHT, maxSeconds: env.ANIMATION_MAX_SECONDS },
    assets: { maxMB: env.ANIMATION_MAX_ASSET_MB },
    tts: voices.filter((v) => v.voices.length),
    llm: await (async () => {
      const st = llmStatus();
      const down = st.enabled ? await llmReachable() : null;
      return down ? { ...st, enabled: false, reason: down } : st;
    })(),
  };
}
