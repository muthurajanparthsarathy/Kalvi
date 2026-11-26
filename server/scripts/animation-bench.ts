/**
 * Animation export benchmark — run it on the server that will render (e.g. the Hostinger VPS) before turning exports on:
 *
 *   npm run animation:bench -w server                       # one 3-minute export at the .env settings
 *   npm run animation:bench -w server -- --seconds 300 --parallel 2
 *
 * It needs FFmpeg only (no database): it builds a real generated project (several templates back to back) with a
 * narration track, renders it with the production worker, and reports wall time, CPU time, peak memory, file size and
 * the speed against real time — the numbers to choose ANIMATION_RENDER_CONCURRENCY, ANIMATION_FFMPEG_THREADS,
 * ANIMATION_X264_PRESET and ANIMATION_RENDER_MAX_MEMORY_MB from.
 */
import { execFileSync, fork } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { cpus, freemem, loadavg, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docDuration, generate, type AnimationDoc } from '../src/animation/engine/index.js';
import type { WorkerJob, WorkerMsg } from '../src/animation/render/worker.js';

const arg = (k: string, d: number) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const seconds = arg('seconds', 180);
const parallel = arg('parallel', 1);
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const height = Number(process.env.ANIMATION_EXPORT_HEIGHT || 720);
const fps = Number(process.env.ANIMATION_FPS || 24);
const threads = Number(process.env.ANIMATION_FFMPEG_THREADS || 2);
const preset = process.env.ANIMATION_X264_PRESET || 'veryfast';
const crf = Number(process.env.ANIMATION_X264_CRF || 23);
const maxMem = Number(process.env.ANIMATION_RENDER_MAX_MEMORY_MB || 1024);

function project(): AnimationDoc {
  const parts = [
    { title: 'How Python Variables Work', topic: 'How variables refer to values and what an assignment does.', level: 'ADVANCED' as const },
    { title: 'Bubble sort', topic: 'Sort [9, 4, 7, 1, 8, 2, 6] with bubble sort.', level: 'ADVANCED' as const },
    { title: 'Binary search', topic: 'Binary search for 31 in 3, 8, 12, 20, 25, 31, 40, 44, 51', level: 'ADVANCED' as const },
    { title: 'Recursion', topic: 'factorial(5) with a base case, the call stack', level: 'ADVANCED' as const },
    { title: 'For loops in Python', topic: 'A for loop summing [3, 5, 2, 8, 6]', level: 'INTERMEDIATE' as const },
  ];
  const doc = generate({ ...parts[0]!, codeLanguage: 'python', durationSec: 60, aspect: '16:9', theme: 'paper' }).doc;
  doc.fps = fps;
  for (let i = 1; docDuration(doc) < seconds * 1000; i++) doc.scenes.push(...generate({ ...parts[i % parts.length]!, codeLanguage: 'python', durationSec: 60, aspect: '16:9', theme: 'paper' }).doc.scenes);
  // Trim to the length asked for.
  let total = 0;
  doc.scenes = doc.scenes.filter((s) => (total += s.duration) - s.duration < seconds * 1000);
  const over = docDuration(doc) - seconds * 1000;
  if (over > 0) doc.scenes[doc.scenes.length - 1]!.duration = Math.max(1000, doc.scenes[doc.scenes.length - 1]!.duration - over);
  // Narration: a clip in every other scene.
  doc.scenes.forEach((s, i) => i % 2 === 0 && s.narration.push({ id: `n${i}`, assetId: 'voice', start: 500, trim: 0, duration: Math.min(8000, s.duration - 600), volume: 1 }));
  return doc;
}

function render(dir: string, n: number, doc: AnimationDoc, voice: string) {
  const job: WorkerJob = { doc, assets: { voice: { path: voice, kind: 'AUDIO' } }, out: join(dir, `out-${n}.mp4`), width: Math.round((height * 16) / 9 / 2) * 2, height, fps, ffmpeg, video: 'libx264', audio: 'aac', threads, preset, crf };
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const execArgv = [...process.execArgv, `--max-old-space-size=${maxMem}`];
    const child = fork(fileURLToPath(new URL('../src/animation/render/worker.ts', import.meta.url)), [], { execArgv, serialization: 'advanced' });
    child.on('message', (m: WorkerMsg) => {
      if (m.type === 'progress' && m.frame % (fps * 30) === 1) process.stdout.write(`  [${n}] ${Math.round((m.frame / m.total) * 100)}%\n`);
      if (m.type === 'done') resolve({ ...m.stats, bytes: statSync(job.out).size });
      if (m.type === 'error') reject(new Error(m.message));
    });
    child.send({ type: 'start', job });
  });
}

const dir = mkdtempSync(join(tmpdir(), 'kalvi-bench-'));
try {
  const voice = join(dir, 'voice.wav');
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=8', '-ar', '22050', voice]);
  const doc = project();
  console.log(`Machine: ${cpus().length} × ${cpus()[0]?.model.trim()} · ${Math.round(totalmem() / 1073741824)} GB RAM (${Math.round(freemem() / 1048576)} MB free) · ${platform()} ${release()} · load ${loadavg().map((x) => x.toFixed(2)).join(' ')}`);
  console.log(`Project: ${doc.scenes.length} scenes, ${(docDuration(doc) / 1000).toFixed(1)} s · export ${height}p@${fps} · x264 ${preset} crf ${crf} · ${threads} FFmpeg threads · ${parallel} at once\n`);
  const t0 = Date.now();
  const stats = await Promise.all(Array.from({ length: parallel }, (_, i) => render(dir, i + 1, doc, voice)));
  const wall = Date.now() - t0;
  for (const [i, s] of stats.entries()) {
    const v = s as { seconds: number; wallMs: number; workerCpuMs: number; workerPeakRssMB: number; ffmpegCpuMs: number | null; ffmpegPeakRssMB: number | null; bytes: number };
    console.log(`Export ${i + 1}: ${(v.wallMs / 1000).toFixed(1)} s for ${v.seconds.toFixed(0)} s of video (${(v.seconds / (v.wallMs / 1000)).toFixed(1)}× real time) · renderer CPU ${(v.workerCpuMs / 1000).toFixed(1)} s, peak ${v.workerPeakRssMB} MB · FFmpeg CPU ${v.ffmpegCpuMs != null ? (v.ffmpegCpuMs / 1000).toFixed(1) : '?'} s, peak ${v.ffmpegPeakRssMB ?? '?'} MB · ${(v.bytes / 1048576).toFixed(1)} MB`);
  }
  console.log(`\nAll ${parallel}: ${(wall / 1000).toFixed(1)} s wall.`);
  console.log('Memory per running export ≈ renderer peak + FFmpeg peak. Keep (that × ANIMATION_RENDER_CONCURRENCY) well under the RAM the LMS, database pooler and OS leave free.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
