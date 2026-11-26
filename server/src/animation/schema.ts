/**
 * The server's check of an animation project document. Everything a client sends is parsed here before it is saved or
 * rendered: types and enums are closed lists, numbers are bounded, strings are capped, and counts are limited — so a
 * render can't be asked for something unbounded, and nothing in a project is ever run as code (code blocks are text).
 */
import { z } from 'zod';
import { DOC_VERSION, ICONS, STAGE, type AnimationDoc } from './engine/index.js';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Bad id');
const ms = (max = 1_200_000) => z.number().finite().min(0).max(max).transform(Math.round);
const num = (lo: number, hi: number) => z.number().finite().min(lo).max(hi);
const color = z.string().max(40).regex(/^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|none|transparent)$/, 'Use a #hex colour');
const text = (max: number) => z.string().max(max);
const EASING = z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut', 'backOut', 'bounceOut', 'elasticOut', 'step']);
const DIR = z.enum(['left', 'right', 'up', 'down']);
const OBJECT_TYPES = ['text', 'rect', 'ellipse', 'triangle', 'diamond', 'line', 'arrow', 'connector', 'icon', 'image', 'variable', 'memory', 'array', 'linkedlist', 'stack', 'queue', 'flow', 'code', 'table', 'chart', 'timeline', 'steps', 'tree', 'callout'] as const;
const PRESETS = ['fadeIn', 'fadeOut', 'slideIn', 'slideOut', 'zoomIn', 'zoomOut', 'scale', 'rotate', 'bounce', 'movePath', 'typewriter', 'reveal', 'highlight', 'draw', 'transform', 'stagger', 'pulse'] as const;
const COORD = num(-10000, 10000);

const style = z
  .object({
    fill: color.optional(),
    stroke: color.optional(),
    strokeWidth: num(0, 40).optional(),
    radius: num(0, 500).optional(),
    color: color.optional(),
    fontFamily: z.enum(['sans', 'mono']).optional(),
    fontSize: num(6, 200).optional(),
    fontWeight: z.union([z.literal(400), z.literal(500), z.literal(600), z.literal(700)]).optional(),
    italic: z.boolean().optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
    lineHeight: num(0.8, 3).optional(),
    accent: color.optional(),
    dash: z.boolean().optional(),
  })
  .strict();

const shortList = z.array(text(80)).max(40);
const props = z
  .object({
    text: text(4000).optional(),
    icon: z.string().refine((v) => v in ICONS, 'Unknown icon').optional(),
    assetId: id.optional(),
    fit: z.enum(['contain', 'cover']).optional(),
    name: text(60).optional(),
    value: text(200).optional(),
    dataType: text(40).optional(),
    address: text(40).optional(),
    values: shortList.optional(),
    showIndex: z.boolean().optional(),
    active: z.array(z.number().int().min(0).max(500)).max(100).optional(),
    label: text(80).optional(),
    shape: z.enum(['process', 'decision', 'terminator', 'io', 'data']).optional(),
    code: text(6000).optional(),
    language: text(20).optional(),
    lineNumbers: z.boolean().optional(),
    rows: z.array(z.array(text(120)).max(12)).max(30).optional(),
    header: z.boolean().optional(),
    chartType: z.enum(['bar', 'column', 'line', 'pie']).optional(),
    labels: shortList.optional(),
    data: z.array(num(-1e9, 1e9)).max(40).optional(),
    items: z.array(z.object({ title: text(200), text: text(400).optional() }).strict()).max(20).optional(),
    parents: z.array(z.number().int().min(-1).max(40)).max(41).optional(),
    from: id.optional(),
    to: id.optional(),
    x1: num(0, 1).optional(),
    y1: num(0, 1).optional(),
    x2: num(0, 1).optional(),
    y2: num(0, 1).optional(),
    headStart: z.boolean().optional(),
    headEnd: z.boolean().optional(),
    tail: DIR.optional(),
  })
  .strict();

const anim = z
  .object({
    id,
    preset: z.enum(PRESETS),
    at: ms(),
    delay: ms().default(0),
    duration: ms(120_000),
    easing: EASING,
    params: z
      .object({
        direction: DIR.optional(),
        distance: num(0, 5000).optional(),
        factor: num(0, 20).optional(),
        degrees: num(-7200, 7200).optional(),
        points: z.array(z.object({ x: COORD, y: COORD }).strict()).max(20).optional(),
        to: z.object({ x: COORD.optional(), y: COORD.optional(), w: num(0, 10000).optional(), h: num(0, 10000).optional(), rotation: num(-7200, 7200).optional(), opacity: num(0, 1).optional(), fill: color.optional() }).strict().optional(),
        step: ms(60_000).optional(),
        color: color.optional(),
        index: z.number().int().min(0).max(500).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const keyframe = z.object({ id, t: ms(), prop: z.enum(['x', 'y', 'w', 'h', 'rotation', 'opacity', 'scale']), value: num(-10000, 10000), easing: EASING }).strict();

const object = z
  .object({
    id,
    type: z.enum(OBJECT_TYPES),
    name: text(80),
    x: COORD,
    y: COORD,
    w: num(0, 10000),
    h: num(0, 10000),
    rotation: num(-3600, 3600),
    opacity: num(0, 1),
    locked: z.boolean().optional(),
    hidden: z.boolean().optional(),
    groupId: id.nullish(),
    start: ms(),
    end: ms().nullable(),
    style,
    props,
    anims: z.array(anim).max(40),
    keyframes: z.array(keyframe).max(200),
  })
  .strict();

const clip = z.object({ id, assetId: id, start: ms(), trim: ms(), duration: ms(), volume: num(0, 2), label: text(80).optional() }).strict();

const sceneSchema = z
  .object({
    id,
    name: text(80),
    duration: z.number().finite().min(500).max(600_000).transform(Math.round),
    background: z.union([color, z.literal('')]),
    transition: z.object({ type: z.enum(['none', 'fade', 'slide', 'wipe', 'zoom']), duration: ms(5000), direction: DIR.optional() }).strict(),
    objects: z.array(object).max(250),
    narration: z.array(clip).max(20),
    notes: text(6000).optional(),
    steps: z.array(ms(600_000)).max(300).optional(),
  })
  .strict();

export const docSchema = z
  .object({
    version: z.literal(DOC_VERSION),
    aspect: z.enum(['16:9', '4:3', '1:1', '9:16']),
    width: z.number().int(),
    height: z.number().int(),
    fps: z.number().int().min(10).max(60),
    theme: z.enum(['paper', 'slate', 'chalk', 'ocean', 'contrast']),
    scenes: z.array(sceneSchema).min(1, 'A project needs at least one scene').max(80),
    music: z.array(clip).max(10),
    meta: z.object({ generator: z.object({ template: text(60), mode: z.enum(['rules', 'llm', 'basic']), level: text(20).optional(), language: text(20).optional(), notes: z.array(text(400)).max(20).optional() }).optional() }).optional(),
  })
  .strict()
  .superRefine((d, c) => {
    const st = STAGE[d.aspect];
    if (d.width !== st.w || d.height !== st.h) c.addIssue({ code: 'custom', path: ['width'], message: `A ${d.aspect} project is ${st.w}×${st.h}` });
    const ids = new Set<string>();
    d.scenes.forEach((s, si) =>
      s.objects.forEach((o, oi) => {
        if (ids.has(o.id)) c.addIssue({ code: 'custom', path: ['scenes', si, 'objects', oi, 'id'], message: 'Duplicate object id' });
        ids.add(o.id);
        if (o.type === 'connector' && (!o.props.from || !o.props.to)) c.addIssue({ code: 'custom', path: ['scenes', si, 'objects', oi], message: 'A connector needs the two objects it joins' });
      }),
    );
  });

/**
 * Older documents → the current version. Version 1 (the first studio build) had no `music`, no `narration` on scenes
 * and kept anim delays inside `at`; each step here lifts a document by one version.
 */
const MIGRATIONS: Record<number, (d: Record<string, unknown>) => Record<string, unknown>> = {
  1: (d) => ({
    ...d,
    version: 2,
    music: Array.isArray(d.music) ? d.music : [],
    scenes: (Array.isArray(d.scenes) ? d.scenes : []).map((s: Record<string, unknown>) => ({
      ...s,
      narration: Array.isArray(s.narration) ? s.narration : Array.isArray(s.audio) ? s.audio : [],
      audio: undefined,
      objects: (Array.isArray(s.objects) ? s.objects : []).map((o: Record<string, unknown>) => ({
        ...o,
        anims: (Array.isArray(o.anims) ? o.anims : []).map((a: Record<string, unknown>) => ({ delay: 0, ...a })),
        keyframes: Array.isArray(o.keyframes) ? o.keyframes : [],
      })),
    })),
  }),
};

export function migrateDoc(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  let d = raw as Record<string, unknown>;
  let v = typeof d.version === 'number' ? d.version : 1;
  while (v < DOC_VERSION && MIGRATIONS[v]) {
    d = JSON.parse(JSON.stringify(MIGRATIONS[v]!(d)));
    v = d.version as number;
  }
  return d;
}

export type DocCheck = { ok: true; doc: AnimationDoc } | { ok: false; issues: Array<{ path: string; message: string }> };

export function checkDoc(raw: unknown, maxSeconds: number): DocCheck {
  const r = docSchema.safeParse(migrateDoc(raw));
  if (!r.success) return { ok: false, issues: r.error.issues.slice(0, 12).map((i) => ({ path: i.path.join('.'), message: i.message })) };
  const doc = r.data as unknown as AnimationDoc;
  const total = doc.scenes.reduce((n, s) => n + s.duration, 0);
  if (total > maxSeconds * 1000) return { ok: false, issues: [{ path: 'scenes', message: `Keep the animation under ${Math.floor(maxSeconds / 60)} min ${maxSeconds % 60 ? `${maxSeconds % 60} s` : ''}`.trim() }] };
  return { ok: true, doc };
}

/** Every asset id a document uses. */
export function assetIdsOf(doc: AnimationDoc): Set<string> {
  const ids = new Set<string>();
  for (const s of doc.scenes) {
    for (const o of s.objects) if (o.type === 'image' && o.props.assetId) ids.add(o.props.assetId);
    for (const c of s.narration) ids.add(c.assetId);
  }
  for (const c of doc.music) ids.add(c.assetId);
  return ids;
}
