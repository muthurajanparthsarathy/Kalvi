/**
 * The export queue. lms_animation_renders is the queue (it survives restarts); this loop in the API process claims the
 * oldest QUEUED row when a slot is free (ANIMATION_RENDER_CONCURRENCY, default 1), and works it in a forked worker:
 *
 *   validate the saved project → download its assets to a private temp folder → fork worker.ts (heap-capped) → watch
 *   progress, the time limit and cancel requests → check the MP4 with ffprobe → store it → update project and render.
 *
 * A failure never touches the project document. A render whose process vanished (server restart) is retried once, then
 * failed. Temp folders are removed after every run and swept hourly.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { logger } from '../../lib/logger.js';
import { storage, tenantKey } from '../../services/storage.js';
import { removeUnused } from '../../modules/lms/files.js';
import { STAGE, docDuration } from '../engine/index.js';
import { encoders, ffmpegBin, probe } from '../media.js';
import { assetIdsOf, checkDoc } from '../schema.js';
import type { WorkerJob, WorkerMsg } from './worker.js';

export const tempRoot = () => resolve(env.ANIMATION_TEMP_DIR || join(tmpdir(), 'kalvi-render'));
const here = dirname(fileURLToPath(import.meta.url));
const workerFile = () => [join(here, 'worker.js'), join(here, 'worker.ts')].find((p) => existsSync(p))!;

/** Export size for an aspect at the configured height (even numbers, as H.264 needs). */
export function exportSize(aspect: keyof typeof STAGE) {
  const st = STAGE[aspect];
  // The short side is the configured size: 16:9 → 1280×720, 9:16 → 720×1280, 1:1 → 720×720 at 720.
  const k = env.ANIMATION_EXPORT_HEIGHT / Math.min(st.w, st.h);
  const even = (v: number) => Math.round(v / 2) * 2;
  return { width: even(st.w * k), height: even(st.h * k) };
}

const running = new Map<string, { child: ChildProcess | null; cancel: () => void }>();
let timer: NodeJS.Timeout | null = null;
let sweeper: NodeJS.Timeout | null = null;
let ticking = false;

export const activeRenders = () => running.size;

class RenderError extends Error {}

export function startRenderQueue() {
  if (timer || env.ANIMATION_RENDER_CONCURRENCY <= 0) return;
  void recover().catch((err) => logger.error({ err }, 'render recovery failed'));
  timer = setInterval(() => void tick(), 3000);
  sweeper = setInterval(() => void sweep(), 3600_000);
  void sweep();
  logger.info({ concurrency: env.ANIMATION_RENDER_CONCURRENCY }, 'animation render queue started');
}

export function stopRenderQueue() {
  if (timer) clearInterval(timer);
  if (sweeper) clearInterval(sweeper);
  timer = sweeper = null;
  for (const r of running.values()) r.cancel();
}

/** Renders left RUNNING by a process that's gone: try once more, then fail. */
async function recover() {
  const stale = new Date(Date.now() - 90_000);
  const rows = await prisma.lmsAnimationRender.findMany({ where: { status: 'RUNNING', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: stale } }] } });
  for (const r of rows) {
    if (running.has(r.id)) continue;
    const again = r.attempts < 2;
    await prisma.lmsAnimationRender.update({ where: { id: r.id }, data: again ? { status: 'QUEUED', progress: 0 } : { status: 'FAILED', error: 'The server stopped during the export. Export again.', finishedAt: new Date() } });
    if (!again) await settleProject(r.animationId);
  }
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    await recover();
    while (running.size < env.ANIMATION_RENDER_CONCURRENCY) {
      const next = await prisma.lmsAnimationRender.findFirst({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' } });
      if (!next) break;
      if (next.cancelRequested) {
        await prisma.lmsAnimationRender.update({ where: { id: next.id }, data: { status: 'CANCELLED', finishedAt: new Date() } });
        await settleProject(next.animationId);
        continue;
      }
      const claimed = await prisma.lmsAnimationRender.updateMany({ where: { id: next.id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: new Date(), heartbeatAt: new Date(), attempts: { increment: 1 }, progress: 0, error: null } });
      if (!claimed.count) continue;
      running.set(next.id, { child: null, cancel: () => undefined });
      void work(next.id).finally(() => running.delete(next.id));
    }
  } catch (err) {
    logger.error({ err }, 'render queue tick failed');
  } finally {
    ticking = false;
  }
}

/** A project's status after its render ends or is dropped: RENDERING only while one is waiting or running. */
export async function settleProject(animationId: string) {
  const a = await prisma.lmsAnimation.findUnique({ where: { id: animationId }, select: { resourceId: true, outputKey: true } });
  if (!a) return;
  const busy = await prisma.lmsAnimationRender.count({ where: { animationId, status: { in: ['QUEUED', 'RUNNING'] } } });
  await prisma.lmsAnimation.update({ where: { id: animationId }, data: { status: busy ? 'RENDERING' : a.resourceId ? 'PUBLISHED' : a.outputKey ? 'READY' : 'DRAFT' } });
}

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

async function work(renderId: string) {
  const dir = join(tempRoot(), renderId.replace(/[^A-Za-z0-9_-]/g, ''));
  const started = Date.now();
  let lastBeat = 0;
  try {
    const r = await prisma.lmsAnimationRender.findUnique({ where: { id: renderId } });
    if (!r) return;
    const a = await prisma.lmsAnimation.findFirst({ where: { id: r.animationId, collegeId: r.collegeId } });
    if (!a) throw new RenderError('The project was deleted.');
    const enc = await encoders();
    if (!enc.ok) throw new RenderError(enc.error ?? 'FFmpeg is not available on this server.');
    // 1. The saved project, checked as on save.
    const checked = checkDoc(a.doc, env.ANIMATION_MAX_SECONDS);
    if (!checked.ok) throw new RenderError(`The project has a problem: ${checked.issues[0]?.message ?? 'invalid'} (${checked.issues[0]?.path ?? ''})`);
    const doc = checked.doc;
    if (docDuration(doc) < 500) throw new RenderError('The animation is shorter than half a second.');
    // 2. Its assets — only this project's own, in this college.
    const need = [...assetIdsOf(doc)];
    const rows = need.length ? await prisma.lmsAnimationAsset.findMany({ where: { id: { in: need }, animationId: a.id, collegeId: a.collegeId } }) : [];
    const missing = need.filter((id) => !rows.some((x) => x.id === id));
    if (missing.length) throw new RenderError(`${missing.length} picture or audio file${missing.length === 1 ? ' it uses was' : 's it uses were'} removed. Replace ${missing.length === 1 ? 'it' : 'them'} in the editor and export again.`);
    await mkdir(dir, { recursive: true });
    const assets: WorkerJob['assets'] = {};
    for (const x of rows) {
      const ext = x.kind === 'IMAGE' ? (EXT[x.mimeType] ?? 'img') : 'audio';
      const p = join(dir, `${x.id.replace(/[^A-Za-z0-9_-]/g, '')}.${ext}`);
      await writeFile(p, await storage.get(x.fileKey));
      assets[x.id] = { path: p, kind: x.kind === 'IMAGE' ? 'IMAGE' : 'AUDIO' };
    }
    // 3. Render.
    const size = exportSize(doc.aspect);
    const out = join(dir, 'out.mp4');
    const job: WorkerJob = { doc, assets, out, ...size, fps: env.ANIMATION_FPS, ffmpeg: ffmpegBin(), video: enc.video!, audio: enc.audio!, threads: env.ANIMATION_FFMPEG_THREADS, preset: env.ANIMATION_X264_PRESET, crf: env.ANIMATION_X264_CRF };
    await prisma.lmsAnimationRender.update({ where: { id: renderId }, data: { revision: a.revision, width: size.width, height: size.height, fps: env.ANIMATION_FPS } });
    const stats = await runWorker(renderId, job, async (frame, total) => {
      const now = Date.now();
      if (now - lastBeat < 2000 && frame < total) return;
      lastBeat = now;
      const row = await prisma.lmsAnimationRender.update({ where: { id: renderId }, data: { progress: Math.min(0.99, frame / total), heartbeatAt: new Date() }, select: { cancelRequested: true } });
      if (row.cancelRequested) running.get(renderId)?.cancel();
    });
    // 4. Check what came out.
    const facts = await probe(out);
    const expect = docDuration(doc);
    if (!facts || !facts.video || !facts.audio) throw new RenderError('The video file came out incomplete.');
    if (Math.abs(facts.durationMs - expect) > 600) throw new RenderError(`The video is ${(facts.durationMs / 1000).toFixed(1)} s long, not ${(expect / 1000).toFixed(1)} s.`);
    const bytes = (await stat(out)).size;
    if (bytes > env.ANIMATION_MAX_OUTPUT_MB * 1048576) throw new RenderError(`The video is ${Math.round(bytes / 1048576)} MB — over the ${env.ANIMATION_MAX_OUTPUT_MB} MB limit. Shorten it or lower the export settings.`);
    // 5. Store it, and point the project at it.
    const key = tenantKey(a.collegeId, 'lms', `${a.title.slice(0, 60)}.mp4`);
    await storage.putFile(key, out, 'video/mp4');
    const fresh = await prisma.lmsAnimationRender.findUnique({ where: { id: renderId }, select: { cancelRequested: true } });
    if (fresh?.cancelRequested) {
      await storage.remove(key).catch(() => null);
      throw new RenderError('Cancelled');
    }
    const finalStats = { ...stats, totalWallMs: Date.now() - started, bytes, ffmpeg: enc.version };
    await prisma.$transaction([
      prisma.lmsAnimationRender.update({ where: { id: renderId }, data: { status: 'DONE', progress: 1, outputKey: key, outputSize: bytes, durationMs: facts.durationMs, stats: finalStats, finishedAt: new Date(), heartbeatAt: new Date() } }),
      prisma.lmsAnimation.update({ where: { id: a.id }, data: { outputKey: key, outputSize: bytes, outputRevision: a.revision } }),
    ]);
    await dropOldOutputs(a.id, key);
    await settleProject(a.id);
    logger.info({ renderId, animationId: a.id, ...finalStats }, 'animation exported');
  } catch (err) {
    const cancelled = (err as Error).message === 'Cancelled';
    const message = err instanceof RenderError || cancelled ? (err as Error).message : `The export failed: ${(err as Error).message}`.slice(0, 500);
    if (!(err instanceof RenderError) && !cancelled) logger.error({ err, renderId }, 'animation export failed');
    const r = await prisma.lmsAnimationRender.update({ where: { id: renderId }, data: { status: cancelled ? 'CANCELLED' : 'FAILED', error: cancelled ? null : message, finishedAt: new Date() } }).catch(() => null);
    if (r) await settleProject(r.animationId).catch(() => null);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}

function runWorker(renderId: string, job: WorkerJob, onProgress: (frame: number, total: number) => Promise<void>): Promise<Record<string, unknown>> {
  return new Promise((resolvePromise, reject) => {
    const execArgv = [...process.execArgv.filter((a) => !a.startsWith('--inspect') && !a.startsWith('--max-old-space-size')), `--max-old-space-size=${env.ANIMATION_RENDER_MAX_MEMORY_MB}`];
    const child = fork(workerFile(), [], { execArgv, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced' });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      fn();
      setTimeout(() => child.kill('SIGKILL'), 3000).unref();
    };
    const cancel = () => {
      child.send?.({ type: 'cancel' });
      setTimeout(() => (child.kill('SIGKILL'), finish(() => reject(new Error('Cancelled')))), 3000).unref();
    };
    running.set(renderId, { child, cancel });
    const limit = setTimeout(() => {
      cancel();
      finish(() => reject(new RenderError(`The export took longer than the ${Math.round(env.ANIMATION_RENDER_TIMEOUT_SEC / 60)} minute limit.`)));
    }, env.ANIMATION_RENDER_TIMEOUT_SEC * 1000);
    child.on('message', (m: WorkerMsg) => {
      if (m.type === 'progress') void onProgress(m.frame, m.total).catch(() => null);
      else if (m.type === 'done') finish(() => resolvePromise(m.stats));
      else if (m.type === 'error') finish(() => reject(m.message === 'Cancelled' ? new Error('Cancelled') : new RenderError(m.message)));
    });
    child.on('exit', (code) => finish(() => reject(new RenderError(code === null || code === 134 ? 'The renderer ran out of memory or was stopped.' : `The renderer stopped unexpectedly (${code}).`))));
    child.on('error', (e) => finish(() => reject(e)));
    child.send({ type: 'start', job });
  });
}

/** Older videos of this project, unless a lesson still plays one — or a duplicated course's copy of this project
 * (removeUnused keeps a file any row still uses). */
async function dropOldOutputs(animationId: string, keep: string) {
  const a = await prisma.lmsAnimation.findUnique({ where: { id: animationId }, select: { resource: { select: { fileKey: true } } } });
  const old = await prisma.lmsAnimationRender.findMany({ where: { animationId, status: 'DONE', outputKey: { not: null } }, select: { id: true, outputKey: true } });
  for (const r of old) {
    if (r.outputKey === keep || r.outputKey === a?.resource?.fileKey) continue;
    if (await prisma.lmsResource.count({ where: { fileKey: r.outputKey! } })) continue;
    await prisma.lmsAnimationRender.update({ where: { id: r.id }, data: { outputKey: null } });
    await removeUnused([r.outputKey]);
  }
}

/** Hourly: temp folders of runs that are no longer running (crash leftovers) older than an hour. */
export async function sweep() {
  const root = tempRoot();
  const names = await readdir(root).catch(() => [] as string[]);
  for (const n of names) {
    if (running.has(n)) continue;
    const p = join(root, n);
    const s = await stat(p).catch(() => null);
    if (s && Date.now() - s.mtimeMs > 3600_000) await rm(p, { recursive: true, force: true }).catch(() => null);
  }
}
