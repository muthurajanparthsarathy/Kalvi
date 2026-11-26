/** Layout building blocks the templates share: title, heading, bullet list, caption, code — positioned on the stage. */
import { anim, makeObject, newScene, uid } from '../factory.js';
import type { ObjectType, Scene, SceneObject } from '../types.js';
import { clean } from './analyze.js';
import type { BuildContext } from './registry.js';

export const M = 64; // stage margin

/** Reading time for text on screen: about 2.6 words a second, plus room for the animations. */
export function readMs(...texts: Array<string | undefined>): number {
  const words = texts.join(' ').split(/\s+/).filter(Boolean).length;
  return Math.round(Math.max(3500, Math.min(16000, 1800 + (words / 2.6) * 1000)));
}

export function scene(name: string, duration: number, objects: SceneObject[], notes = ''): Scene {
  const s = newScene(name, duration);
  s.objects = objects;
  s.notes = notes;
  return s;
}

export function heading(ctx: BuildContext, text: string, at = 200): SceneObject {
  return makeObject('text', { x: M, y: 44, w: ctx.W - M * 2, h: 56 }, { name: 'Heading', props: { text: clean(text, 70) }, style: { fontSize: ctx.W < 900 ? 30 : 36, fontWeight: 700 }, anims: [anim('slideIn', at, 600, { direction: 'up', distance: 24 })] });
}

export function caption(ctx: BuildContext, text: string, at: number, y?: number): SceneObject {
  return makeObject('callout', { x: M, y: y ?? ctx.H - 150, w: ctx.W - M * 2, h: 92 }, { name: 'Caption', props: { text: clean(text, 160), tail: 'up' }, style: { fontSize: ctx.W < 900 ? 20 : 22 }, anims: [anim('fadeIn', at, 500), anim('typewriter', at, Math.min(2200, 30 * text.length))] });
}

export function bullets(ctx: BuildContext, items: string[], box: { x: number; y: number; w: number; h: number }, at: number, step = 700): SceneObject {
  return makeObject('steps', box, { name: 'Points', props: { items: items.map((t) => ({ title: clean(t, 90) })) }, style: { fontSize: 24 }, anims: [anim('stagger', at, step * items.length, { step }, 'easeOut')] });
}

export function titleScene(ctx: BuildContext, title: string, subtitle: string): Scene {
  const { W, H, theme } = ctx;
  const objs: SceneObject[] = [
    makeObject('rect', { x: 0, y: H * 0.62, w: W, h: H * 0.38 }, { name: 'Band', props: {}, style: { fill: theme.accentWash, stroke: 'none', radius: 0, strokeWidth: 0 }, anims: [anim('reveal', 0, 700, { direction: 'right' })] }),
    makeObject('icon', { x: M, y: H * 0.2, w: 64, h: 64 }, { name: 'Icon', props: { icon: 'cap' }, anims: [anim('zoomIn', 200, 500, undefined, 'backOut')] }),
    makeObject('text', { x: M, y: H * 0.2 + 84, w: W - M * 2, h: 130 }, { name: 'Title', props: { text: clean(title, 80) }, style: { fontSize: W < 900 ? 40 : 54, fontWeight: 700 }, anims: [anim('slideIn', 350, 700, { direction: 'up', distance: 40 })] }),
    makeObject('text', { x: M, y: H * 0.66, w: W - M * 2, h: H * 0.3 }, { name: 'Subtitle', props: { text: clean(subtitle, 200) }, style: { fontSize: W < 900 ? 22 : 26, fontWeight: 500, color: theme.muted }, anims: [anim('fadeIn', 900, 700)] }),
  ];
  return scene('Title', Math.max(4500, readMs(title, subtitle)), objs, subtitle);
}

export function bulletScene(ctx: BuildContext, name: string, head: string, items: string[], notes?: string): Scene {
  const list = items.slice(0, 6);
  const h = Math.min(ctx.H - 200, 70 * list.length + 20);
  return scene(name, readMs(head, ...list) + 600 * list.length, [heading(ctx, head), bullets(ctx, list, { x: M, y: 140, w: ctx.W - M * 2, h }, 500)], notes ?? list.join(' '));
}

export function summaryScene(ctx: BuildContext, points: string[]): Scene {
  return bulletScene(ctx, 'Summary', 'Key takeaways', points, `To sum up: ${points.join('. ')}.`);
}

/** Highlight anims over a part index, one after another (cells, lines, steps). */
export function walk(indexes: number[], start: number, each: number, color?: string) {
  return indexes.map((index, k) => anim('highlight', start + k * each, each, { index, ...(color ? { color } : {}) }, 'linear'));
}

export function obj(type: ObjectType, box: { x: number; y: number; w: number; h: number }, over: Partial<SceneObject> = {}) {
  return makeObject(type, box, over);
}

export function connector(from: SceneObject, to: SceneObject, at: number, text?: string, over: Partial<SceneObject> = {}) {
  return makeObject('connector', { x: 0, y: 0, w: 10, h: 10 }, { name: 'Connector', props: { from: from.id, to: to.id, headEnd: true, ...(text ? { text } : {}) }, anims: [anim('draw', at, 600)], ...over });
}

export const id = uid;
