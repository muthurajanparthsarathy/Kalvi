/**
 * The exporter: the worker renders a short project with narration through FFmpeg; the MP4 has H.264 + AAC, the exact
 * length, and the narration where the timeline puts it. Also: publishing respects a course's Resource types.
 * Skipped when FFmpeg isn't installed.
 */
import assert from 'node:assert/strict';
import { execFileSync, fork, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { anim, makeObject, newDoc, newScene } from '../engine/index.js';
import type { WorkerJob, WorkerMsg } from '../render/worker.js';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('worker renders an MP4 with synchronised narration', { skip: !hasFfmpeg && 'FFmpeg not installed', timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kalvi-render-test-'));
  try {
    const wav = join(dir, 'n.wav');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=1.5', '-ar', '22050', wav]);
    const doc = newDoc();
    doc.scenes = [newScene('One', 2000), newScene('Two', 2500)];
    doc.scenes[0]!.objects.push(makeObject('text', { x: 100, y: 100 }, { props: { text: 'Hello' }, anims: [anim('typewriter', 0, 1000)] }));
    doc.scenes[1]!.objects.push(makeObject('array', { x: 100, y: 300 }, { anims: [anim('stagger', 0, 1500)] }));
    doc.scenes[1]!.narration.push({ id: 'c', assetId: 'aud', start: 700, trim: 0, duration: 1500, volume: 1 });
    const job: WorkerJob = { doc, assets: { aud: { path: wav, kind: 'AUDIO' } }, out: join(dir, 'out.mp4'), width: 640, height: 360, fps: 24, ffmpeg: 'ffmpeg', video: 'libx264', audio: 'aac', threads: 1, preset: 'ultrafast', crf: 28 };
    const msg = await new Promise<WorkerMsg>((resolve) => {
      const child = fork(fileURLToPath(new URL('../render/worker.ts', import.meta.url)), [], { execArgv: process.execArgv.filter((a) => !a.startsWith('--test')), serialization: 'advanced' });
      child.on('message', (m: WorkerMsg) => m.type !== 'progress' && resolve(m));
      child.send({ type: 'start', job });
    });
    assert.equal(msg.type, 'done', msg.type === 'error' ? msg.message : '');
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', job.out]).toString());
    assert.equal(probe.streams.find((s: { codec_type: string }) => s.codec_type === 'video').codec_name, 'h264');
    assert.equal(probe.streams.find((s: { codec_type: string }) => s.codec_type === 'audio').codec_name, 'aac');
    assert.ok(Math.abs(Number(probe.format.duration) - 4.5) < 0.1, `duration ${probe.format.duration}`);
    const log = spawnSync('ffmpeg', ['-hide_banner', '-i', job.out, '-af', 'silencedetect=noise=-40dB:d=0.2', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const start = Number(/silence_end: ([\d.]+)/.exec(log)?.[1]);
    assert.ok(Math.abs(start - 2.7) < 0.05, `narration starts at ${start}s, timeline says 2.7s`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('publishing checks the course’s Resource types', async () => {
  const { videoAllowed } = await import('../../modules/lms/content.js');
  const course = (video: boolean, layout = 'GRID') => ({ layout, tabs: [], resourceTypes: { video: { on: video, maxMB: 50 } } }) as never;
  assert.throws(() => videoAllowed(course(false), null, 1000), /doesn’t take videos/);
  assert.throws(() => videoAllowed(course(true), null, 60 * 1048576), /limited to 50 MB/);
  assert.doesNotThrow(() => videoAllowed(course(true), null, 1000));
  assert.doesNotThrow(() => videoAllowed(course(false, 'TABS'), null, 1000), 'a Learning tabs course decides by its tabs');
});
