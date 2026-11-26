'use client';

/**
 * Export in the browser — for when the server can't make the video (no FFmpeg there). The animation is played once on a
 * canvas at the export size by the same engine as the editor and the server (drawProject), its narration and music played
 * in step through Web Audio by the same schedule the server mixes from (audioSchedule), and the browser's own recorder
 * (MediaRecorder) records the two together: MP4 (H.264 + AAC) where the browser makes it (Chrome and Edge do), else WebM.
 * It takes as long as the animation runs, and its tab must stay open and in view (a hidden tab stops drawing).
 */
import { audioSchedule, docDuration, drawProject, type AnimationDoc } from '@motion/index';
import type { Asset } from '@/lib/studio';
import { BrowserHost, loadFonts } from './host';
import { toProgressiveMp4 } from './mp4';

/** What the browser can record, best first. */
const FORMATS = [
  { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
] as const;

export type BrowserFormat = (typeof FORMATS)[number];

/** The format this browser records in — null: it can't record video at all. */
export function browserFormat(): BrowserFormat | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null;
  return FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime)) ?? null;
}

export type BrowserExport = { done: Promise<{ blob: Blob; ext: string }>; cancel: () => void };

/** Plays and records the animation (`height` px tall at `fps`); `onProgress` gets 0 … 1 as it goes. */
export function exportInBrowser(doc: AnimationDoc, assets: Asset[], opts: { height: number; fps: number; onProgress: (p: number) => void }): BrowserExport {
  let stopped = false;
  let raf = 0;
  let rec: MediaRecorder | null = null;
  let ac: AudioContext | null = null;
  const cancel = () => {
    stopped = true;
    cancelAnimationFrame(raf);
    try {
      if (rec && rec.state !== 'inactive') rec.stop();
    } catch {
      // Already stopped.
    }
  };

  const done = (async () => {
    const fmt = browserFormat();
    if (!fmt) throw new Error('This browser can’t record video — open the studio in Chrome or Edge.');
    await loadFonts();

    // The canvas, at the export size (even width and height, as video encoders want).
    const height = Math.round(opts.height / 2) * 2;
    const width = Math.round(((doc.width / doc.height) * height) / 2) * 2;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser can’t draw the animation.');
    const host = new BrowserHost();
    host.setAssets(assets);
    await host.ready();
    const draw = (T: number) => {
      ctx.setTransform(width / doc.width, 0, 0, height / doc.height, 0, 0);
      drawProject(ctx as never, doc, T, host);
    };

    // The soundtrack: every clip, decoded, to be started at its place.
    const audioIds = new Set(assets.filter((a) => a.kind === 'AUDIO').map((a) => a.id));
    const clips = audioSchedule(doc).filter((c) => audioIds.has(c.assetId));
    ac = new AudioContext();
    const out = ac.createMediaStreamDestination();
    const buffers = new Map<string, AudioBuffer>();
    for (const id of new Set(clips.map((c) => c.assetId))) {
      const a = assets.find((x) => x.id === id)!;
      const res = await fetch(a.url);
      if (!res.ok) throw new Error(`Couldn’t load the sound “${a.fileName}”.`);
      buffers.set(id, await ac.decodeAudioData(await res.arrayBuffer()));
    }
    if (stopped) throw new Error('Cancelled');

    draw(0);
    const stream = canvas.captureStream(opts.fps);
    const tracks = [...stream.getVideoTracks(), ...(clips.length ? out.stream.getAudioTracks() : [])];
    rec = new MediaRecorder(new MediaStream(tracks), { mimeType: fmt.mime, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const stoppedRec = new Promise<void>((resolve) => {
      rec!.onstop = () => resolve();
    });

    // Go: the recorder, the sounds at their places, and the frames as the time runs.
    if (ac.state === 'suspended') await ac.resume();
    rec.start(1000);
    const lead = 0.08;
    const at0 = ac.currentTime + lead;
    for (const c of clips) {
      const src = ac.createBufferSource();
      src.buffer = buffers.get(c.assetId)!;
      const gain = ac.createGain();
      gain.gain.value = Math.max(0, Math.min(1, c.volume));
      src.connect(gain).connect(out);
      src.start(at0 + c.at / 1000, c.trim / 1000, c.duration / 1000);
    }
    const total = docDuration(doc);
    const t0 = performance.now() + lead * 1000;
    await new Promise<void>((resolve) => {
      const tick = () => {
        if (stopped) return resolve();
        const t = Math.max(0, performance.now() - t0);
        draw(Math.min(t, total));
        opts.onProgress(Math.min(1, t / Math.max(1, total)));
        // A moment on the last frame, so it isn't cut short.
        if (t >= total + 300) return resolve();
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    if (rec.state !== 'inactive') rec.stop();
    await stoppedRec;
    for (const t of tracks) t.stop();
    void ac.close();
    if (stopped) throw new Error('Cancelled');
    const recorded = new Blob(chunks, { type: fmt.mime.split(';')[0] });
    // Chrome's MP4 comes in pieces with its length unset: rewritten as an ordinary MP4 every player can show and seek.
    if (fmt.ext === 'mp4') {
      const whole = toProgressiveMp4(new Uint8Array(await recorded.arrayBuffer()));
      if (whole) return { blob: new Blob([whole], { type: 'video/mp4' }), ext: fmt.ext };
    }
    return { blob: recorded, ext: fmt.ext };
  })();

  // A failure part-way leaves nothing running.
  done.catch(() => {
    cancelAnimationFrame(raf);
    void ac?.close().catch(() => undefined);
  });
  return { done, cancel };
}
