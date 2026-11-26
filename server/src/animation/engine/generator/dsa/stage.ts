/**
 * Drawing for the step-by-step DSA lessons — in the style of a teacher's slides: numbers in boxes with their index above,
 * a pair glowing while it is compared, a label with the outcome ("9 > 1 -> swap"), boxes sliding past each other, pointers
 * (low / mid / high, i / j, min, pivot) under the boxes, finished parts turning green.
 *
 * Timing: a Board is one scene. Each `next()` starts one click of the step player — everything in that click starts
 * within a few ms, and the next click starts GAP later (the player groups starts closer than 350 ms into one step).
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene, SceneObject } from '../../types.js';
import { M, scene } from '../compose.js';
import type { BuildContext } from '../registry.js';

export const GAP = 500;

export class Board {
  readonly objs: SceneObject[] = [];
  /**
   * The scene clock (ms). The first click comes once the opening (heading, boxes — at 200 ms) has played, so the step
   * player opens on the scene already drawn.
   */
  t = 900;
  /** Where each click starts: the scene's step marks (scene.steps) — one Next each, whatever runs inside it. */
  private readonly clicks: number[] = [];
  constructor(readonly ctx: BuildContext) {}
  /** The next click: its time; the click after it waits `len` (its animations) + GAP. */
  next(len = 900) {
    const at = this.t;
    this.clicks.push(at);
    this.t += len + GAP;
    return at;
  }
  add<T extends SceneObject>(o: T): T {
    this.objs.push(o);
    return o;
  }
  done(name: string, notes: string): Scene {
    const s = scene(name, this.t + 1400, this.objs, notes);
    s.steps = this.clicks.filter((t) => t > 0 && t < s.duration);
    return s;
  }
}

const fmt = (n: number | string) => (typeof n === 'number' ? (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)) : n);

// ───────────── Text ─────────────

export function title(b: Board, text: string, at = 200) {
  const { ctx } = b;
  return b.add(makeObject('text', { x: M, y: 30, w: ctx.W - M * 2, h: 52 }, { name: 'Heading', props: { text }, style: { fontSize: 34, fontWeight: 700, color: ctx.theme.ink }, anims: [anim('slideIn', at, 500, { direction: 'up', distance: 20 })] }));
}

/** A line of text that stays (the problem, a formula …). */
export function line(b: Board, text: string, box: { x: number; y: number; w: number; h?: number }, at: number, style: { size?: number; weight?: 400 | 500 | 600 | 700; color?: string; align?: 'left' | 'center' | 'right'; mono?: boolean } = {}, end: number | null = null) {
  const { ctx } = b;
  return b.add(
    makeObject('text', { x: box.x, y: box.y, w: box.w, h: box.h ?? 34 }, {
      name: 'Text',
      start: at,
      end,
      props: { text },
      style: { fontSize: style.size ?? 22, fontWeight: style.weight ?? 500, color: style.color ?? ctx.theme.ink, align: style.align ?? 'left', ...(style.mono ? { fontFamily: 'mono' as const } : {}) },
      anims: [anim('fadeIn', at, 350)],
    }),
  );
}

/**
 * The step's outcome in a rounded label, centred under the boxes — "7 < 9 -> no swap", "9 > 1 -> swap". It stays until
 * `end` (the next label). Tone: warm for a change, accent for a keep / found, neutral otherwise.
 */
export function label(b: Board, text: string, y: number, at: number, end: number | null, tone: 'warm' | 'ok' | 'plain' = 'plain') {
  const { ctx } = b;
  const th = ctx.theme;
  const w = Math.min(ctx.W - M * 2, Math.max(260, text.length * 13 + 60));
  return b.add(
    makeObject('rect', { x: (ctx.W - w) / 2, y, w, h: 54 }, {
      name: 'Label',
      start: at,
      end,
      props: { text },
      style: { fill: tone === 'warm' ? th.warmWash : tone === 'ok' ? th.accentWash : th.surface, stroke: tone === 'warm' ? th.warm : tone === 'ok' ? th.accent : th.line, strokeWidth: 2, radius: 27, fontSize: 22, fontWeight: 700, color: tone === 'warm' ? th.warm : tone === 'ok' ? th.accent : th.ink },
      anims: [anim('zoomIn', at, 350, { factor: 0.85 }, 'backOut')],
    }),
  );
}

// ───────────── A row of boxes ─────────────

export type Row = {
  /** The box at each position now (boxes move; this follows them). */
  at: SceneObject[];
  /** Each position's x. */
  xs: number[];
  y: number;
  s: number;
};

/** Where n boxes of size s go, centred, with a gap; `group` puts extra room before some positions (merge sort's halves). */
export function slots(ctx: BuildContext, n: number, s: number, gap: number, extra: number[] = []) {
  const extraSum = extra.reduce((a, x) => a + x, 0);
  const total = n * s + (n - 1) * gap + extraSum;
  let x = (ctx.W - total) / 2;
  const xs: number[] = [];
  for (let i = 0; i < n; i++) {
    x += extra[i] ?? 0;
    xs.push(x);
    x += s + gap;
  }
  return xs;
}

export function boxSize(ctx: BuildContext, n: number, max = 92) {
  return Math.max(44, Math.min(max, Math.floor((ctx.W - M * 2 - (n - 1) * 12) / n)));
}

/** A number in a box, appearing at `at`. */
export function box(b: Board, value: number | string, x: number, y: number, s: number, at: number, look: { fill?: string; stroke?: string; color?: string } = {}, end: number | null = null) {
  const th = b.ctx.theme;
  return b.add(
    makeObject('rect', { x, y, w: s, h: s }, {
      name: `Box ${fmt(value)}`,
      start: at,
      end,
      props: { text: fmt(value) },
      style: { fill: look.fill ?? th.surface, stroke: look.stroke ?? th.ink, strokeWidth: 2, radius: 10, fontSize: Math.round(s * 0.4), fontWeight: 700, color: look.color ?? th.ink },
      anims: [anim('fadeIn', at, 350)],
    }),
  );
}

/** A row of boxes with the index above each — `sortedFrom`: positions from there on start green (already in place). */
export function row(b: Board, values: Array<number | string>, y: number, at: number, opts: { s?: number; index?: boolean; green?: (i: number) => boolean; xs?: number[] } = {}): Row {
  const { ctx } = b;
  const s = opts.s ?? boxSize(ctx, values.length);
  const xs = opts.xs ?? slots(ctx, values.length, s, 12);
  const th = ctx.theme;
  const at0 = values.map((v, i) => box(b, v, xs[i]!, y, s, at, opts.green?.(i) ? { fill: th.accentWash, stroke: th.accent } : {}));
  if (opts.index !== false) values.forEach((_, i) => line(b, String(i), { x: xs[i]!, y: y - 30, w: s, h: 26 }, at, { size: 16, color: th.muted, align: 'center', weight: 600 }));
  return { at: at0, xs, y, s };
}

// ───────────── Movement and colour ─────────────

/** Moves an object by (dx, dy) — `lift` bends the path up (negative) or down (positive) so two boxes pass each other. */
export function slide(o: SceneObject, at: number, dx: number, dy: number, lift = 0, dur = 800) {
  const points = lift ? [{ x: dx / 2, y: dy / 2 + lift }, { x: dx, y: dy }] : [{ x: dx, y: dy }];
  o.anims.push(anim('movePath', at, dur, { points }, 'easeInOut'));
}

/** Two boxes in a row trade places: one arcs over, the other under. */
export function swap(r: Row, i: number, j: number, at: number, dur = 900) {
  if (i === j) return;
  const a = r.at[i]!;
  const c = r.at[j]!;
  const d = r.xs[j]! - r.xs[i]!;
  slide(a, at, d, 0, -r.s * 0.75, dur);
  slide(c, at, -d, 0, r.s * 0.75, dur);
  r.at[i] = c;
  r.at[j] = a;
}

export function glow(o: SceneObject, at: number, dur: number, color: string) {
  o.anims.push(anim('highlight', at, dur, { color }, 'linear'));
}

/** Fills it with a colour from `at` on (green for "in its place", a dim wash for "out of the search"). */
export function paint(o: SceneObject, at: number, fill: string, dur = 400) {
  o.anims.push(anim('transform', at, dur, { to: { fill } }, 'easeOut'));
}

export function dim(o: SceneObject, at: number, to = 0.3, dur = 400) {
  o.anims.push(anim('transform', at, dur, { to: { opacity: to } }, 'easeOut'));
}

// ───────────── Pointers under (or over) the boxes ─────────────

export type Pointer = { arrow: SceneObject; text: SceneObject; x: number };

/** An arrow pointing at a box with its name — under the row (pointing up) or over it (pointing down). */
export function pointer(b: Board, name: string, r: Row, i: number, at: number, color: string, place: 'under' | 'over' = 'under', lane = 0): Pointer {
  const cx = r.xs[i]! + r.s / 2;
  const top = place === 'under' ? r.y + r.s + 8 + lane * 58 : r.y - 92 - lane * 58;
  const arrow = b.add(
    makeObject('arrow', { x: cx - 12, y: top, w: 24, h: 34 }, {
      name: `Pointer ${name}`,
      start: at,
      props: place === 'under' ? { x1: 0.5, y1: 1, x2: 0.5, y2: 0, headEnd: true } : { x1: 0.5, y1: 0, x2: 0.5, y2: 1, headEnd: true },
      style: { stroke: color, strokeWidth: 3 },
      anims: [anim('fadeIn', at, 300)],
    }),
  );
  const text = b.add(
    makeObject('text', { x: cx - 60, y: place === 'under' ? top + 34 : top - 28, w: 120, h: 26 }, {
      name: `Pointer ${name} label`,
      start: at,
      props: { text: name },
      style: { fontSize: 18, fontWeight: 700, color, align: 'center' },
      anims: [anim('fadeIn', at, 300)],
    }),
  );
  return { arrow, text, x: cx };
}

export function movePointer(p: Pointer, r: Row, i: number, at: number, dur = 600) {
  const cx = r.xs[i]! + r.s / 2;
  const d = cx - p.x;
  if (!d) return;
  slide(p.arrow, at, d, 0, 0, dur);
  slide(p.text, at, d, 0, 0, dur);
  p.x = cx;
}

export function hidePointer(p: Pointer, at: number) {
  p.arrow.end = at;
  p.text.end = at;
}
