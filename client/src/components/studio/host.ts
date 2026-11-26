'use client';

/**
 * The browser side of the shared renderer: the same font files the server registers (public/motion-fonts — the
 * @fontsource files), SVG paths, and project images. And the preview's audio: narration and music kept in step with the
 * timeline by the same schedule the exporter mixes from (engine audioSchedule).
 */
import { audioSchedule, FONT_FILES, type AnimationDoc, type RenderHost } from '@motion/index';
import type { Asset } from '@/lib/studio';

let fontsReady: Promise<void> | null = null;
export function loadFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  fontsReady ??= Promise.all(
    FONT_FILES.map(async (f) => {
      const face = new FontFace(f.family, `url(/motion-fonts/${f.file}) format('woff2')`, { weight: String(f.weight), style: 'normal' });
      document.fonts.add(await face.load());
    }),
  )
    .then(() => undefined)
    // A failed download (network blip) isn't remembered: the next call tries again; drawing goes on with fallback fonts.
    .catch(() => {
      fontsReady = null;
    });
  return fontsReady;
}

export class BrowserHost implements RenderHost {
  private paths = new Map<string, Path2D>();
  private images = new Map<string, HTMLImageElement>();
  onLoad: () => void = () => undefined;

  setAssets(assets: Asset[]) {
    for (const a of assets) {
      if (a.kind !== 'IMAGE' || this.images.has(a.id)) continue;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => this.onLoad();
      img.src = a.url;
      this.images.set(a.id, img);
    }
  }
  /** Once every image has loaded (or failed to — drawing goes on without it): for an export, which can't wait frame by frame. */
  ready(): Promise<void> {
    return Promise.all([...this.images.values()].map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined)))).then(() => undefined);
  }
  path(d: string) {
    let p = this.paths.get(d);
    if (!p) this.paths.set(d, (p = new Path2D(d)));
    return p;
  }
  image(id: string) {
    const img = this.images.get(id);
    return img && img.complete && img.naturalWidth ? img : null;
  }
}

/** Plays a project's audio clips in step with the playhead (resyncs if it drifts more than 0.25 s). */
export class AudioSync {
  private els = new Map<string, HTMLAudioElement>();
  private urls = new Map<string, string>();
  constructor(assets: Asset[]) {
    this.setAssets(assets);
  }
  setAssets(assets: Asset[]) {
    for (const a of assets) if (a.kind === 'AUDIO') this.urls.set(a.id, a.url);
  }
  /** T: project time (ms); playing: whether the timeline is running. */
  update(doc: AnimationDoc, T: number, playing: boolean, offset = 0) {
    const live = new Set<string>();
    for (const c of audioSchedule(doc)) {
      const at = c.at - offset;
      const inside = playing && T >= at && T < at + c.duration;
      const url = this.urls.get(c.assetId);
      if (!url) continue;
      let el = this.els.get(c.id);
      if (!el && inside) {
        el = new Audio(url);
        el.preload = 'auto';
        this.els.set(c.id, el);
      }
      if (!el) continue;
      if (inside) {
        live.add(c.id);
        const want = (c.trim + (T - at)) / 1000;
        el.volume = Math.max(0, Math.min(1, c.volume));
        if (el.paused) {
          el.currentTime = want;
          void el.play().catch(() => undefined);
        } else if (Math.abs(el.currentTime - want) > 0.25) el.currentTime = want;
      }
    }
    for (const [id, el] of this.els) if (!live.has(id) && !el.paused) el.pause();
  }
  stop() {
    for (const el of this.els.values()) el.pause();
  }
  dispose() {
    this.stop();
    this.els.clear();
  }
}
