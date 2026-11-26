/**
 * Timing rules — the one place that decides where every object is at a given millisecond. The editor's preview and the
 * server's exporter both call `evaluate`, so the video can't drift from what the teacher saw.
 *
 * Order: the object's own values → keyframes (per property, interpolated) → animation presets (enter presets hold their
 * "from" state before they start, exit presets hold their "to" state after they end) → visibility window.
 */
import type { AnimationDoc, Anim, Easing, KeyProp, Scene, SceneObject } from './types.js';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export const EASINGS: Easing[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'backOut', 'bounceOut', 'elasticOut', 'step'];

export function ease(e: Easing, t: number): number {
  const x = clamp01(t);
  switch (e) {
    case 'linear':
      return x;
    case 'easeIn':
      return x * x * x;
    case 'easeOut':
      return 1 - Math.pow(1 - x, 3);
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'backOut': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'bounceOut': {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) return n1 * (x - 1.5 / d1) ** 2 + 0.75;
      if (x < 2.5 / d1) return n1 * (x - 2.25 / d1) ** 2 + 0.9375;
      return n1 * (x - 2.625 / d1) ** 2 + 0.984375;
    }
    case 'elasticOut':
      return x === 0 || x === 1 ? x : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    case 'step':
      return x < 1 ? 0 : 1;
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Presets that bring an object in (hidden / away before they start) and those that take it out (after they end). */
export const ENTER = new Set(['fadeIn', 'slideIn', 'zoomIn', 'typewriter', 'reveal', 'draw', 'stagger']);
export const EXIT = new Set(['fadeOut', 'slideOut', 'zoomOut']);

/** An object's state at one moment — what the renderer draws. */
export type Frame = {
  visible: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  scaleX: number;
  scaleY: number;
  /** 0..1 how much of the text is typed (typewriter). */
  typed: number;
  /** 0..1 wipe reveal and its direction. */
  reveal: number;
  revealDir: 'left' | 'right' | 'up' | 'down';
  /** 0..1 how much of a line / arrow / connector / outline is drawn. */
  drawn: number;
  /** 0..1 strength of a highlight, its colour and part. */
  highlight: number;
  highlightColor: string | null;
  /** Part highlights (cell / line / step index → 0..1) — several at once, e.g. the two cells being compared. */
  partHl: Record<number, number>;
  /** Multi-part objects (array cells, list nodes, steps, bars …): per-part 0..1, null = all shown. */
  parts: ((i: number) => number) | null;
  fill: string | null;
};

const startOf = (a: Anim) => a.at + (a.delay || 0);
/** 0 before the animation starts, 1 after it ends, eased in between. */
export function progress(a: Anim, t: number): number {
  const s = startOf(a);
  if (a.duration <= 0) return t >= s ? 1 : 0;
  return ease(a.easing, (t - s) / a.duration);
}

function keyValue(obj: SceneObject, prop: KeyProp, base: number, t: number): number {
  const ks = obj.keyframes.filter((k) => k.prop === prop).sort((a, b) => a.t - b.t);
  if (!ks.length) return base;
  const first = ks[0]!;
  if (t <= first.t) return first.value;
  for (let i = 1; i < ks.length; i++) {
    const k = ks[i]!;
    const p = ks[i - 1]!;
    if (t <= k.t) return lerp(p.value, k.value, ease(k.easing, (t - p.t) / Math.max(1, k.t - p.t)));
  }
  return ks[ks.length - 1]!.value;
}

/** Along a polyline of points, fraction f (0..1) of its length. */
function alongPath(points: Array<{ x: number; y: number }>, f: number) {
  const pts = [{ x: 0, y: 0 }, ...points];
  if (pts.length < 2) return { x: 0, y: 0 };
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    seg.push(d);
    total += d;
  }
  let want = f * total;
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i]! || i === seg.length - 1) {
      const k = seg[i]! ? want / seg[i]! : 1;
      return { x: lerp(pts[i]!.x, pts[i + 1]!.x, clamp01(k)), y: lerp(pts[i]!.y, pts[i + 1]!.y, clamp01(k)) };
    }
    want -= seg[i]!;
  }
  return pts[pts.length - 1]!;
}

export function objectEnd(obj: SceneObject, scene: Scene) {
  return obj.end == null ? scene.duration : Math.min(obj.end, scene.duration);
}

/** How many parts an object has (for stagger). */
export function partCount(obj: SceneObject): number {
  const p = obj.props;
  switch (obj.type) {
    case 'array':
    case 'linkedlist':
    case 'stack':
    case 'queue':
      return p.values?.length ?? 0;
    case 'steps':
    case 'timeline':
      return p.items?.length ?? 0;
    case 'chart':
      return p.data?.length ?? 0;
    case 'table':
      return p.rows?.length ?? 0;
    case 'code':
      return (p.code ?? '').split('\n').length;
    case 'tree':
      return p.values?.length ?? 0;
    default:
      return 0;
  }
}

export function evaluate(obj: SceneObject, scene: Scene, stageW: number, stageH: number, t: number): Frame {
  const f: Frame = {
    visible: !obj.hidden && t >= obj.start && t < objectEnd(obj, scene) + (t >= scene.duration ? 1 : 0),
    x: keyValue(obj, 'x', obj.x, t),
    y: keyValue(obj, 'y', obj.y, t),
    w: keyValue(obj, 'w', obj.w, t),
    h: keyValue(obj, 'h', obj.h, t),
    rotation: keyValue(obj, 'rotation', obj.rotation, t),
    opacity: keyValue(obj, 'opacity', obj.opacity, t),
    scaleX: 1,
    scaleY: 1,
    typed: 1,
    reveal: 1,
    revealDir: 'right',
    drawn: 1,
    highlight: 0,
    highlightColor: null,
    partHl: {},
    parts: null,
    fill: null,
  };
  const s = keyValue(obj, 'scale', 1, t);
  f.scaleX = s;
  f.scaleY = s;

  // Presets in the order they start, so a later one builds on an earlier one.
  const anims = [...obj.anims].sort((a, b) => startOf(a) - startOf(b));
  for (const a of anims) {
    const p = progress(a, t);
    const prm = a.params ?? {};
    const dir = prm.direction ?? 'left';
    const dist = prm.distance ?? Math.max(stageW, stageH) * 0.25;
    const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
    const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
    switch (a.preset) {
      case 'fadeIn':
        f.opacity *= p;
        break;
      case 'fadeOut':
        f.opacity *= 1 - p;
        break;
      case 'slideIn':
        // Comes in from `direction`.
        f.x += dx * dist * (1 - p);
        f.y += dy * dist * (1 - p);
        f.opacity *= Math.min(1, p * 3);
        break;
      case 'slideOut':
        f.x += dx * dist * p;
        f.y += dy * dist * p;
        f.opacity *= 1 - Math.max(0, p * 3 - 2);
        break;
      case 'zoomIn': {
        const from = prm.factor ?? 0.2;
        const k = lerp(from, 1, p);
        f.scaleX *= k;
        f.scaleY *= k;
        f.opacity *= Math.min(1, p * 2);
        break;
      }
      case 'zoomOut': {
        const to = prm.factor ?? 0.2;
        const k = lerp(1, to, p);
        f.scaleX *= k;
        f.scaleY *= k;
        f.opacity *= 1 - p;
        break;
      }
      case 'scale': {
        const k = lerp(1, prm.factor ?? 1.2, p);
        f.scaleX *= k;
        f.scaleY *= k;
        break;
      }
      case 'pulse': {
        // Up and back within its duration.
        const raw = clamp01((t - startOf(a)) / Math.max(1, a.duration));
        const k = 1 + ((prm.factor ?? 1.12) - 1) * Math.sin(Math.PI * raw);
        f.scaleX *= k;
        f.scaleY *= k;
        break;
      }
      case 'rotate':
        f.rotation += (prm.degrees ?? 360) * p;
        break;
      case 'bounce': {
        // Drops in from above and settles with bounces.
        const raw = clamp01((t - startOf(a)) / Math.max(1, a.duration));
        f.y -= (prm.distance ?? 120) * (1 - ease('bounceOut', raw));
        if (t < startOf(a)) f.opacity = 0;
        break;
      }
      case 'movePath': {
        const pt = alongPath(prm.points ?? [], p);
        f.x += pt.x;
        f.y += pt.y;
        break;
      }
      case 'typewriter':
        f.typed = Math.min(f.typed, p);
        break;
      case 'reveal':
        f.reveal = Math.min(f.reveal, p);
        // The direction the wipe travels.
        f.revealDir = prm.direction ?? 'right';
        break;
      case 'draw':
        f.drawn = Math.min(f.drawn, p);
        break;
      case 'highlight': {
        // Glows up, holds, and fades at the end of its duration.
        const raw = (t - startOf(a)) / Math.max(1, a.duration);
        const on = raw < 0 || raw > 1 ? 0 : raw < 0.15 ? raw / 0.15 : raw > 0.85 ? (1 - raw) / 0.15 : 1;
        if (prm.index != null) f.partHl[prm.index] = Math.max(f.partHl[prm.index] ?? 0, on);
        else if (on > f.highlight) {
          f.highlight = on;
          f.highlightColor = prm.color ?? null;
        }
        break;
      }
      case 'transform': {
        const to = prm.to ?? {};
        if (to.x != null) f.x = lerp(f.x, to.x, p);
        if (to.y != null) f.y = lerp(f.y, to.y, p);
        if (to.w != null) f.w = lerp(f.w, to.w, p);
        if (to.h != null) f.h = lerp(f.h, to.h, p);
        if (to.rotation != null) f.rotation = lerp(f.rotation, to.rotation, p);
        if (to.opacity != null) f.opacity = lerp(f.opacity, to.opacity, p);
        if (to.fill && p > 0) f.fill = p >= 1 ? to.fill : mixColor(obj.style.fill ?? '#ffffff', to.fill, p);
        break;
      }
      case 'stagger': {
        const n = Math.max(1, partCount(obj));
        const step = prm.step ?? Math.max(60, a.duration / n);
        const each = Math.max(1, a.duration - step * (n - 1));
        const s0 = startOf(a);
        const prev = f.parts;
        f.parts = (i: number) => Math.min(prev ? prev(i) : 1, ease(a.easing, (t - s0 - i * step) / each));
        break;
      }
    }
  }
  f.opacity = clamp01(f.opacity);
  return f;
}

function hex(c: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function mixColor(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  if (!x || !y) return t < 0.5 ? a : b;
  const c = x.map((v, i) => Math.round(lerp(v, y[i]!, clamp01(t))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// ───────────── The project clock ─────────────

export function docDuration(doc: AnimationDoc): number {
  return doc.scenes.reduce((n, s) => n + s.duration, 0);
}

/** Where each scene starts on the project clock. */
export function sceneStarts(doc: AnimationDoc): number[] {
  const out: number[] = [];
  let at = 0;
  for (const s of doc.scenes) {
    out.push(at);
    at += s.duration;
  }
  return out;
}

/** The scene playing at project time T and the time inside it. The very end shows the last scene's last frame. */
export function locate(doc: AnimationDoc, T: number): { index: number; t: number } {
  let at = 0;
  for (let i = 0; i < doc.scenes.length; i++) {
    const d = doc.scenes[i]!.duration;
    if (T < at + d) return { index: i, t: Math.max(0, T - at) };
    at += d;
  }
  const last = doc.scenes.length - 1;
  return { index: Math.max(0, last), t: last >= 0 ? doc.scenes[last]!.duration : 0 };
}

/** Frame k's time in ms — the exporter samples exactly these. */
export const frameTime = (k: number, fps: number) => Math.round((k * 1000) / fps);
export const frameCount = (doc: AnimationDoc, fps: number) => Math.max(1, Math.ceil((docDuration(doc) * fps) / 1000));

/** Every audio clip on the project clock: narration offset by its scene's start, cut at its scene's end. */
export function audioSchedule(doc: AnimationDoc) {
  const starts = sceneStarts(doc);
  const out: Array<{ id: string; assetId: string; at: number; trim: number; duration: number; volume: number }> = [];
  doc.scenes.forEach((s, i) => {
    for (const c of s.narration) {
      const at = starts[i]! + Math.max(0, c.start);
      const room = Math.max(0, s.duration - Math.max(0, c.start));
      const duration = Math.min(c.duration, room);
      if (duration > 0) out.push({ id: c.id, assetId: c.assetId, at, trim: Math.max(0, c.trim), duration, volume: c.volume });
    }
  });
  const total = docDuration(doc);
  for (const c of doc.music) {
    const duration = Math.min(c.duration, Math.max(0, total - c.start));
    if (duration > 0) out.push({ id: c.id, assetId: c.assetId, at: Math.max(0, c.start), trim: Math.max(0, c.trim), duration, volume: c.volume });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ───────────── Step-through player ─────────────

/**
 * Where a scene pauses for "Next": just before each new group of animations begins (a code line lighting up, a value
 * changing, an object arriving) — so one click plays one thing. Groups closer than 350 ms are one step. The teacher's own
 * marks (scene.steps) replace these.
 */
export function autoSteps(scene: Scene): number[] {
  const times: number[] = [];
  for (const o of scene.objects) {
    if (o.hidden) continue;
    if (o.start > 0) times.push(o.start);
    for (const a of o.anims) times.push(a.at + (a.delay || 0));
  }
  const sorted = [...new Set(times.map((t) => Math.round(t)))].filter((t) => t > 150 && t < scene.duration - 150).sort((a, b) => a - b);
  const out: number[] = [];
  for (const t of sorted) if (!out.length || t - out[out.length - 1]! >= 350) out.push(t);
  return out;
}

export const sceneSteps = (scene: Scene) => (scene.steps ? [...scene.steps].filter((t) => t > 0 && t < scene.duration).sort((a, b) => a - b) : autoSteps(scene));

/** Every pause point on the project clock, in order, ending with the very end. Showing "after step k" = time of point k. */
export function stepPoints(doc: AnimationDoc): Array<{ T: number; scene: number }> {
  const starts = sceneStarts(doc);
  const out: Array<{ T: number; scene: number }> = [];
  doc.scenes.forEach((s, i) => {
    for (const t of sceneSteps(s)) out.push({ T: starts[i]! + t, scene: i });
    out.push({ T: starts[i]! + s.duration, scene: i });
  });
  return out;
}
