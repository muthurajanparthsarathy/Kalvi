/**
 * Scene plans — "follow my description". The local AI turns a teacher's description (English, Tamil or Tanglish) into a
 * list of scenes, each a list of *items* from a small fixed vocabulary (text, code, variable box, array, flowchart shape,
 * arrow …). This module turns such a plan into ordinary editable scenes: it sizes and places every item, gives each an
 * entrance in order, applies "changes to" values and highlights, joins arrows, and times the scene to its narration.
 *
 * The plan is checked here (closed list of kinds, bounded counts and lengths) — whatever the model returns, the result is
 * a valid project. Pure: no AI call happens here (that is the server's adapter).
 */
import { z } from 'zod';
import { anim, makeObject, OBJECT_DEFAULTS } from '../factory.js';
import type { Theme } from '../themes.js';
import type { ObjectType, Scene, SceneObject } from '../types.js';
import { clean } from './analyze.js';
import { caption, connector, heading, M, readMs, scene, titleScene, walk } from './compose.js';
import type { BuildContext } from './registry.js';

export const PLAN_KINDS = ['text', 'bullets', 'code', 'variable', 'memory', 'array', 'linkedlist', 'stack', 'queue', 'process', 'decision', 'start_end', 'table', 'chart', 'timeline', 'steps', 'callout', 'arrow'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

const str = (max: number) => z.preprocess((v) => (v == null ? undefined : String(v)), z.string().max(max * 4).transform((s) => s.slice(0, max)).optional());
const list = (n: number, max: number) => z.preprocess((v) => (Array.isArray(v) ? v.map((x) => (x == null ? '' : String(x))) : typeof v === 'string' ? v.split(/\n|,\s*/) : undefined), z.array(z.string()).transform((a) => a.map((s) => s.trim().slice(0, max)).filter(Boolean).slice(0, n)).optional());
const nums = z.preprocess((v) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : undefined), z.array(z.number()).max(20).optional());
const num = z.preprocess((v) => (v == null || v === '' ? undefined : Number(v)), z.number().int().min(1).max(50).optional());

export const planItem = z.object({
  kind: z.preprocess((v) => String(v ?? '').toLowerCase().replace(/[\s-]+/g, '_'), z.enum(PLAN_KINDS)),
  text: str(400),
  items: list(10, 120),
  code: str(1200),
  name: str(40),
  value: str(80),
  then: str(80),
  label: str(60),
  rows: z.preprocess((v) => (Array.isArray(v) ? v.filter(Array.isArray).map((r: unknown[]) => r.map((c) => String(c ?? '').slice(0, 60)).slice(0, 6)).slice(0, 8) : undefined), z.array(z.array(z.string())).optional()),
  data: z.preprocess((v) => (Array.isArray(v) ? v.map((d: { label?: unknown; value?: unknown }) => ({ label: String(d?.label ?? '').slice(0, 24), value: Number(d?.value) })).filter((d) => d.label && Number.isFinite(d.value)).slice(0, 10) : undefined), z.array(z.object({ label: z.string(), value: z.number() })).optional()),
  from: num,
  to: num,
  highlight: nums,
  /** Fill colour: a colour name (English / Tamil) or #hex. */
  color: str(30),
});
export type PlanItem = z.infer<typeof planItem>;

export const scenePlan = z.object({
  title: z.preprocess((v) => String(v ?? '').slice(0, 120), z.string()),
  summary: str(300),
  scenes: z
    .array(
      z.object({
        title: z.preprocess((v) => String(v ?? 'Scene').slice(0, 70), z.string()),
        narration: str(800),
        /** Background colour of the scene: a name or #hex. */
        background: str(30),
        items: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((a) => a.map((x) => planItem.safeParse(x)).filter((r) => r.success).map((r) => r.data!).slice(0, 8)),
      }),
    )
    .min(1)
    .max(12),
});
export type ScenePlan = z.infer<typeof scenePlan>;

/** What the model is told each kind means and which fields it uses (the prompt's catalogue). */
export const PLAN_CATALOGUE = [
  'text: a sentence or label on screen — text',
  'bullets: a short list of points — items',
  'code: a code block (shown, never run) — code, highlight (line numbers to highlight one by one)',
  'variable: a named box holding a value — name, value, then (a new value it changes to), label (its type)',
  'memory: a memory cell — label (variable name), value, then (new value), text (address like 0x1000)',
  'array: a row of cells with indexes — items (the values), label (its name), highlight (cell numbers, 1 = first)',
  'linkedlist: nodes joined by links — items (values)',
  'stack: a stack of values, last on top — items (bottom to top)',
  'queue: a queue, front to rear — items',
  'process: a flowchart step box — text',
  'decision: a flowchart yes/no diamond — text (the question)',
  'start_end: a flowchart start or end oval — text',
  'table: a table — rows (the first row is the header)',
  'chart: a column chart — data (each {label, value})',
  'timeline: dated events — items (each "when: what")',
  'steps: numbered steps — items, highlight (step numbers)',
  'callout: a highlighted note or key idea — text',
  'arrow: an arrow from one item to another in the same scene — from, to (item numbers, 1 = the scene\'s first item), text (optional label)',
  'colours: any item may have "color" (its fill, e.g. "green"); a scene may have "background" (e.g. "blue") — only when the teacher asks for a colour',
];

/** Colour names teachers use — English and Tamil (in English letters) — as #hex. */
export const COLORS: Record<string, string> = {
  'light blue': '#DBEAFE', 'dark blue': '#1E3A8A', 'sky blue': '#7DD3FC', navy: '#1E3A8A', blue: '#2563EB', neelam: '#2563EB',
  'light green': '#DCFCE7', 'dark green': '#14532D', green: '#16A34A', pachai: '#16A34A',
  'light yellow': '#FEF9C3', yellow: '#FACC15', manjal: '#FACC15',
  'light red': '#FEE2E2', red: '#DC2626', sivappu: '#DC2626', maroon: '#7F1D1D',
  orange: '#F97316', purple: '#7C3AED', violet: '#7C3AED', pink: '#EC4899', 'light pink': '#FCE7F3',
  black: '#111111', karuppu: '#111111', white: '#FFFFFF', vellai: '#FFFFFF',
  'light grey': '#F3F4F6', 'light gray': '#F3F4F6', grey: '#6B7280', gray: '#6B7280', brown: '#92400E', teal: '#0D9488', cream: '#FFF7E6',
};
export function colorHex(v: string | undefined | null): string | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`.toUpperCase();
  return COLORS[s] ?? Object.entries(COLORS).find(([k]) => s.includes(k))?.[1];
}
/** Dark colours get white text on them. */
export function isDark(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 140;
}

// ───────────── Building ─────────────

type Placed = { item: PlanItem; type: ObjectType; w: number; h: number; over: Partial<SceneObject> };

/** An item's object type, natural size and content. Returns null for kinds placed later (arrows) or empty items. */
function shape(item: PlanItem, ctx: BuildContext, maxW: number): Placed | null {
  const t: Theme = ctx.theme;
  const lines = (s: string) => s.split('\n');
  const vals = item.items ?? [];
  const wrapW = (chars: number, fs: number) => Math.min(maxW, Math.max(180, chars * fs * 0.55 + 40));
  switch (item.kind) {
    case 'text': {
      if (!item.text) return null;
      const fs = 28;
      const w = wrapW(item.text.length, fs);
      const rowsN = Math.ceil((item.text.length * fs * 0.55) / Math.max(1, w - 20));
      return { item, type: 'text', w, h: Math.max(48, rowsN * fs * 1.35 + 10), over: { props: { text: item.text }, style: { fontSize: fs, fontWeight: 600, align: 'left' } } };
    }
    case 'bullets':
      if (!vals.length) return null;
      return { item, type: 'steps', w: Math.min(maxW, 640), h: 62 * vals.length + 10, over: { props: { items: vals.map((v) => ({ title: v })) }, style: { fontSize: 22 } } };
    case 'steps':
      if (!vals.length) return null;
      return { item, type: 'steps', w: Math.min(maxW, 640), h: 62 * vals.length + 10, over: { props: { items: vals.map((v) => ({ title: v })) }, style: { fontSize: 22 } } };
    case 'code': {
      if (!item.code) return null;
      const ls = lines(item.code.replace(/^```\w*\n?|```$/g, '').trimEnd()).slice(0, 14);
      const fs = 19;
      const longest = Math.max(...ls.map((l) => l.length), 12);
      return { item, type: 'code', w: Math.min(maxW, Math.max(320, longest * fs * 0.62 + 90)), h: 46 + ls.length * fs * 1.5 + 16, over: { props: { code: ls.join('\n'), language: ctx.input.codeLanguage, lineNumbers: true }, style: { fontSize: fs } } };
    }
    case 'variable':
      return { item, type: 'variable', w: 210, h: 110, over: { props: { name: item.name || item.label || 'x', value: item.value ?? '', dataType: item.name ? item.label : undefined }, style: { fontSize: 28, strokeWidth: 2.5 } } };
    case 'memory':
      return { item, type: 'memory', w: 170, h: 120, over: { props: { address: item.text || '', value: item.value ?? '', label: item.label || item.name || '' }, style: { fontSize: 26 } } };
    case 'array':
    case 'linkedlist':
    case 'queue': {
      if (!vals.length) return null;
      const per = item.kind === 'linkedlist' ? 190 : 100;
      const type: ObjectType = item.kind;
      return { item, type, w: Math.min(maxW, vals.length * per + (item.kind === 'linkedlist' ? 80 : item.label ? 80 : 0)), h: item.kind === 'queue' ? 150 : 100, over: { props: { values: vals.map((v) => v.slice(0, 12)), label: item.label ?? (item.kind === 'linkedlist' ? 'head' : ''), showIndex: true }, style: { fontSize: 26 } } };
    }
    case 'stack':
      if (!vals.length) return null;
      return { item, type: 'stack', w: 240, h: Math.min(340, 70 * Math.max(4, vals.length) + 20), over: { props: { values: vals.map((v) => v.slice(0, 12)) }, style: { fontSize: 24 } } };
    case 'process':
    case 'decision':
    case 'start_end': {
      if (!item.text) return null;
      const shapeName = item.kind === 'decision' ? 'decision' : item.kind === 'start_end' ? 'terminator' : 'process';
      return { item, type: 'flow', w: item.kind === 'decision' ? 250 : 230, h: item.kind === 'decision' ? 130 : 84, over: { props: { shape: shapeName, text: item.text }, style: { fontSize: 20 } } };
    }
    case 'table': {
      const rows = item.rows?.filter((r) => r.length) ?? [];
      if (rows.length < 1) return null;
      const cols = Math.max(...rows.map((r) => r.length));
      return { item, type: 'table', w: Math.min(maxW, cols * 190), h: rows.length * 52, over: { props: { rows, header: rows.length > 1 }, style: { fontSize: 20 } } };
    }
    case 'chart': {
      const d = item.data ?? [];
      if (d.length < 2) return null;
      return { item, type: 'chart', w: Math.min(maxW, Math.max(420, d.length * 110)), h: 300, over: { props: { chartType: 'column', labels: d.map((x) => x.label), data: d.map((x) => x.value) }, style: { fontSize: 22 } } };
    }
    case 'timeline': {
      if (vals.length < 2) return null;
      const its = vals.map((v) => {
        const m = /^(.{1,20}?)\s*[:–-]\s*(.+)$/.exec(v);
        return m ? { title: m[1]!.trim(), text: m[2]!.trim() } : { title: v };
      });
      return { item, type: 'timeline', w: maxW, h: 220, over: { props: { items: its }, style: { fontSize: 22 } } };
    }
    case 'callout':
      if (!item.text) return null;
      return { item, type: 'callout', w: Math.min(maxW, 520), h: Math.max(90, Math.ceil(item.text.length / 40) * 30 + 40), over: { props: { text: item.text, tail: 'down' }, style: { fontSize: 22, fill: t.warmWash } } };
    case 'arrow':
      return null;
  }
}

/** Entrance for each kind (in order), then its own highlights. */
function entrance(p: Placed, at: number): SceneObject['anims'] {
  switch (p.type) {
    case 'text':
      return [anim('fadeIn', at, 300), anim('typewriter', at, Math.min(1800, (p.item.text?.length ?? 20) * 30), undefined, 'linear')];
    case 'code':
      return [anim('fadeIn', at, 300), anim('typewriter', at, Math.min(2600, (p.item.code?.length ?? 40) * 22), undefined, 'linear')];
    case 'steps':
    case 'array':
    case 'linkedlist':
    case 'queue':
    case 'stack':
    case 'table':
    case 'chart':
    case 'timeline':
      return [anim('stagger', at, 1300, { step: 260 })];
    case 'callout':
      return [anim('slideIn', at, 500, { direction: 'up', distance: 30 })];
    default:
      return [anim('zoomIn', at, 450, undefined, 'backOut')];
  }
}

/** Puts items in rows (left to right, wrapping), shrinks everything if the rows don't fit, centres rows and the block. */
function layout(items: Placed[], box: { x: number; y: number; w: number; h: number }) {
  const gap = 44;
  const rows: Placed[][] = [];
  let row: Placed[] = [];
  let rowW = 0;
  for (const p of items) {
    if (row.length && rowW + gap + p.w > box.w) {
      rows.push(row);
      row = [];
      rowW = 0;
    }
    row.push(p);
    rowW += (row.length > 1 ? gap : 0) + p.w;
  }
  if (row.length) rows.push(row);
  const heights = rows.map((r) => Math.max(...r.map((p) => p.h)));
  const total = heights.reduce((a, b) => a + b, 0) + gap * (rows.length - 1);
  // Shrink to fit — or grow a sparse scene up to 1.35× so it fills the stage (never wider than the box).
  const widest = Math.max(...rows.map((r) => r.reduce((n, p) => n + p.w, 0) + gap * (r.length - 1)));
  const k = Math.min(1.35, box.h / Math.max(1, total), box.w / Math.max(1, widest));
  const out = new Map<Placed, { x: number; y: number; w: number; h: number; k: number }>();
  let y = box.y + Math.max(0, (box.h - total * k) / 2);
  rows.forEach((r, i) => {
    const w = r.reduce((n, p) => n + p.w * k, 0) + gap * k * (r.length - 1);
    let x = box.x + Math.max(0, (box.w - w) / 2);
    for (const p of r) {
      const ph = p.h * k;
      out.set(p, { x: Math.round(x), y: Math.round(y + (heights[i]! * k - ph) / 2), w: Math.round(p.w * k), h: Math.round(ph), k });
      x += p.w * k + gap * k;
    }
    y += heights[i]! * k + gap * k;
  });
  return out;
}

export function buildFromPlan(ctx: BuildContext, plan: ScenePlan): Scene[] {
  const { W, H } = ctx;
  const out: Scene[] = [titleScene(ctx, ctx.input.title, clean(plan.summary || ctx.input.topic || '', 180))];
  for (const s of plan.scenes) {
    const hasCaption = !!s.narration;
    const box = { x: M, y: 128, w: W - M * 2, h: H - 128 - (hasCaption ? 168 : 48) };
    const shaped: Array<Placed | null> = s.items.map((it) => shape(it, ctx, box.w));
    const placed = layout(shaped.filter((p): p is Placed => !!p), box);
    const objs: SceneObject[] = [heading(ctx, s.title)];
    const ids: Array<SceneObject | null> = [];
    let at = 700;
    let lastEnd = at;
    const changeAt: Array<{ o: SceneObject; p: Placed; pos: { x: number; y: number; w: number; h: number } }> = [];
    shaped.forEach((p) => {
      if (!p) return void ids.push(null);
      const pos = placed.get(p)!;
      const style = { ...(p.over.style ?? {}), ...(p.over.style?.fontSize ? { fontSize: Math.max(10, Math.round(p.over.style.fontSize * pos.k)) } : {}) };
      const anims = entrance(p, at);
      const fill = colorHex(p.item.color);
      if (fill) {
        if (p.type === 'text') style.color = fill;
        else {
          style.fill = fill;
          if (isDark(fill)) style.color = '#FFFFFF';
        }
      }
      const o = makeObject(p.type, pos, { ...p.over, style, name: clean(p.item.name || p.item.label || p.item.text || OBJECT_DEFAULTS[p.type].label, 40), anims });
      ids.push(o);
      objs.push(o);
      const dur = Math.max(...anims.map((a) => a.at + a.delay + a.duration)) - at;
      lastEnd = Math.max(lastEnd, at + dur);
      at += Math.max(900, Math.min(2200, dur + 400));
      if (p.item.then && (p.type === 'variable' || p.type === 'memory')) changeAt.push({ o, p, pos });
    });
    // Highlights after everything is on screen (code lines, cells, steps — numbers from 1).
    let t = Math.max(at, lastEnd + 400);
    for (const [i, p] of shaped.entries()) {
      const o = ids[i];
      if (!p || !o || !p.item.highlight?.length) continue;
      const idx = p.item.highlight.map((n) => n - 1).filter((n) => n >= 0 && n < 50).slice(0, 10);
      o.anims.push(...walk(idx, t, 1000));
      t += idx.length * 1000;
    }
    // "Changes to": the old value gives way to the new one, in the same place.
    for (const c of changeAt) {
      c.o.end = t;
      c.o.anims.push(anim('highlight', t - 700, 700));
      const after = makeObject(c.p.type, c.pos, { ...c.p.over, style: c.o.style, name: `${c.o.name} (changed)`, start: t, props: { ...c.o.props, value: c.p.item.then! }, anims: [anim('pulse', t, 700)] });
      objs.push(after);
      // Arrows to / from the old box follow the new one.
      ids[ids.indexOf(c.o)] = after;
      t += 1200;
    }
    // Arrows between items (numbers count every item of the scene, from 1).
    for (const it of s.items) {
      if (it.kind !== 'arrow' || !it.from || !it.to) continue;
      const a = ids[it.from - 1];
      const b = ids[it.to - 1];
      if (a && b && a !== b) objs.push(connector(a, b, Math.min(at, lastEnd), it.text ? clean(it.text, 30) : undefined));
    }
    if (hasCaption) objs.push(caption(ctx, s.narration!, Math.min(1200, at)));
    const duration = Math.round(Math.min(40_000, Math.max(readMs(s.narration) + 1500, t + 2500)));
    const built = scene(clean(s.title, 60), duration, objs, s.narration ?? '');
    const bg = colorHex(s.background);
    if (bg) {
      built.background = bg;
      // White heading and loose text on a dark background (boxes and notes keep their own fills).
      if (isDark(bg)) for (const o of built.objects) if ((o.type === 'text' || o.type === 'steps' || o.type === 'timeline' || o.type === 'chart') && !o.style.color) o.style = { ...o.style, color: '#FFFFFF' };
    }
    out.push(built);
  }
  // Every scene the same colour: the title scene matches.
  const bgs = [...new Set(out.slice(1).map((s) => s.background))];
  if (bgs.length === 1 && bgs[0]) {
    out[0]!.background = bgs[0];
    out[0]!.objects = out[0]!.objects.filter((o) => o.name !== 'Band');
    if (isDark(bgs[0])) for (const o of out[0]!.objects) if (o.type === 'text') o.style = { ...o.style, color: '#FFFFFF' };
  }
  return out;
}
