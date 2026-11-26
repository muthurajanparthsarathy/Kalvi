/**
 * The render worker — a child process of the API (queue.ts forks it), so a heavy export never blocks API requests and
 * can be stopped, time-limited and memory-capped on its own.
 *
 * It draws every frame with the same engine as the editor (engine/render.ts drawProject) on @napi-rs/canvas, and streams
 * raw RGBA frames straight into FFmpeg's stdin — no frame files on disk. Narration and music are mixed by FFmpeg from
 * the asset files the parent downloaded, placed by the same schedule the editor plays (timeline.ts audioSchedule).
 * Output: H.264 (yuv420p) + AAC in an MP4 with faststart.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas, GlobalFonts, loadImage, Path2D, type Image } from '@napi-rs/canvas';
import { audioSchedule, docDuration, drawProject, FONT_FILES, frameCount, frameTime, type AnimationDoc, type Ctx2D } from '../engine/index.js';

export type WorkerJob = {
  doc: AnimationDoc;
  /** asset id → local file (already downloaded and checked by the parent). */
  assets: Record<string, { path: string; kind: 'IMAGE' | 'AUDIO' }>;
  out: string;
  width: number;
  height: number;
  fps: number;
  ffmpeg: string;
  video: string;
  audio: string;
  threads: number;
  preset: string;
  crf: number;
};
export type WorkerMsg = { type: 'progress'; frame: number; total: number } | { type: 'done'; stats: Record<string, unknown> } | { type: 'error'; message: string };

const send = (m: WorkerMsg) => process.send?.(m);

let ffmpeg: ChildProcess | null = null;
let cancelled = false;

function registerFonts() {
  const req = createRequire(import.meta.url);
  for (const f of FONT_FILES) {
    const pkg = f.file.startsWith('jetbrains') ? '@fontsource/jetbrains-mono' : '@fontsource/instrument-sans';
    GlobalFonts.registerFromPath(join(dirname(req.resolve(`${pkg}/package.json`)), 'files', f.file), f.family);
  }
}

/**
 * Step 1 — the soundtrack: every clip trimmed, delayed to its place and mixed into one WAV exactly as long as the video.
 * (Done on its own: mixing while video frames stream in through the pipe makes FFmpeg stall on the pipe.)
 */
export function mixArgs(job: WorkerJob, clips: ReturnType<typeof audioSchedule>, totalSec: number, out: string): string[] | null {
  const usable = clips.filter((c) => job.assets[c.assetId]?.kind === 'AUDIO');
  if (!usable.length) return null;
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  for (const c of usable) args.push('-i', job.assets[c.assetId]!.path);
  const parts = usable.map((c, i) => `[${i}:a]atrim=start=${(c.trim / 1000).toFixed(3)}:duration=${(c.duration / 1000).toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${c.volume.toFixed(2)},adelay=delays=${Math.round(c.at)}:all=1[a${i}]`);
  const mix = usable.length > 1 ? `${usable.map((_, i) => `[a${i}]`).join('')}amix=inputs=${usable.length}:duration=longest:dropout_transition=0:normalize=0,apad[aout]` : '[a0]apad[aout]';
  args.push('-filter_complex', [...parts, mix].join(';'), '-map', '[aout]', '-t', totalSec.toFixed(3), '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', out);
  return args;
}

/** Step 2 — the video: raw RGBA frames on stdin, the soundtrack (or silence) beside them. */
export function ffmpegArgs(job: WorkerJob, soundtrack: string | null, totalSec: number): string[] {
  const args = ['-hide_banner', '-loglevel', 'info', '-nostats', '-benchmark', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${job.width}x${job.height}`, '-r', String(job.fps), '-i', 'pipe:0'];
  // A silent track when there's no audio, so every exported video has the same streams (some players expect audio).
  if (soundtrack) args.push('-i', soundtrack);
  else args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
  args.push('-map', '0:v', '-map', '1:a', '-c:v', job.video);
  if (job.video === 'libx264') args.push('-preset', job.preset, '-crf', String(job.crf), '-tune', 'animation');
  else args.push('-b:v', '2500k');
  args.push('-pix_fmt', 'yuv420p', '-r', String(job.fps), '-threads', String(job.threads), '-c:a', job.audio, '-b:a', '128k', '-ar', '48000', '-ac', '2', '-t', totalSec.toFixed(3), '-movflags', '+faststart', job.out);
  return args;
}

function runFfmpeg(bin: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    ffmpeg = p;
    let err = '';
    p.stderr!.on('data', (d) => (err.length < 20_000 ? (err += d) : null));
    p.on('error', reject);
    p.on('close', (code) => (cancelled ? reject(new Error('Cancelled')) : code === 0 ? resolve() : reject(new Error(`Mixing the audio failed: ${err.trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300)}`))));
  });
}

async function render(job: WorkerJob) {
  const t0 = Date.now();
  const cpu0 = process.cpuUsage();
  registerFonts();
  const images = new Map<string, Image>();
  for (const [id, a] of Object.entries(job.assets)) if (a.kind === 'IMAGE') images.set(id, await loadImage(a.path));
  const paths = new Map<string, Path2D>();
  const host = {
    path: (d: string) => {
      let p = paths.get(d);
      if (!p) paths.set(d, (p = new Path2D(d)));
      return p;
    },
    image: (id: string) => images.get(id) ?? null,
  };

  const doc = job.doc;
  const total = frameCount(doc, job.fps);
  const totalSec = docDuration(doc) / 1000;
  const clips = audioSchedule(doc);
  const canvas = createCanvas(job.width, job.height);
  const ctx = canvas.getContext('2d');
  const k = job.width / doc.width;

  const soundtrack = join(dirname(job.out), 'soundtrack.wav');
  const mix = mixArgs(job, clips, totalSec, soundtrack);
  const mixT0 = Date.now();
  if (mix) await runFfmpeg(job.ffmpeg, mix);
  const mixMs = Date.now() - mixT0;

  let stderr = '';
  ffmpeg = spawn(job.ffmpeg, ffmpegArgs(job, mix ? soundtrack : null, totalSec), { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  ffmpeg.stderr!.on('data', (d) => (stderr = (stderr + d).slice(-60_000)));
  const exited = new Promise<number | null>((resolve) => ffmpeg!.on('close', resolve));
  ffmpeg.on('error', (e) => send({ type: 'error', message: `FFmpeg could not start: ${e.message}` }));
  const stdin = ffmpeg.stdin!;
  let broken = false;
  stdin.on('error', () => (broken = true));

  let peakRss = 0;
  for (let f = 0; f < total; f++) {
    if (cancelled || broken) break;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(k, k);
    drawProject(ctx as unknown as Ctx2D, doc, frameTime(f, job.fps), host);
    const px = ctx.getImageData(0, 0, job.width, job.height).data;
    const ok = stdin.write(Buffer.from(px.buffer, px.byteOffset, px.byteLength));
    if (!ok) await new Promise<void>((r) => stdin.once('drain', r));
    if (f % job.fps === 0 || f === total - 1) {
      send({ type: 'progress', frame: f + 1, total });
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
    }
  }
  stdin.end();
  const code = await exited;
  if (cancelled) throw new Error('Cancelled');
  if (code !== 0) throw new Error(`FFmpeg stopped (${code}): ${stderr.split('\n').filter((l) => l && !l.startsWith('bench')).slice(-3).join(' ').slice(0, 400)}`);
  const cpu = process.cpuUsage(cpu0);
  const bench = /bench: utime=([\d.]+)s stime=([\d.]+)s rtime=([\d.]+)s/.exec(stderr);
  const maxrss = /bench: maxrss=(\d+)KiB/.exec(stderr);
  return {
    frames: total,
    seconds: totalSec,
    wallMs: Date.now() - t0,
    workerCpuMs: Math.round((cpu.user + cpu.system) / 1000),
    workerPeakRssMB: Math.round(Math.max(peakRss, process.memoryUsage().rss) / 1048576),
    ffmpegCpuMs: bench ? Math.round((Number(bench[1]) + Number(bench[2])) * 1000) : null,
    ffmpegPeakRssMB: maxrss ? Math.round(Number(maxrss[1]) / 1024) : null,
    audioClips: clips.length,
    audioMixMs: mix ? mixMs : 0,
    encoder: job.video,
    preset: job.preset,
    crf: job.crf,
    threads: job.threads,
    size: `${job.width}x${job.height}@${job.fps}`,
  };
}

function stop() {
  cancelled = true;
  try {
    ffmpeg?.stdin?.destroy();
    ffmpeg?.kill('SIGKILL');
  } catch {
    /* already gone */
  }
}

process.on('message', (m: { type: 'start'; job: WorkerJob } | { type: 'cancel' }) => {
  if (m.type === 'cancel') {
    stop();
    return;
  }
  render(m.job)
    .then((stats) => send({ type: 'done', stats }))
    .catch((e: Error) => send({ type: 'error', message: e.message }))
    .finally(() => setTimeout(() => process.exit(0), 50));
});
process.on('disconnect', () => {
  stop();
  process.exit(0);
});
