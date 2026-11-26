/** Pure edits on an animation document — the editor's reducer actions build on these. */
import { cloneObject, cloneScene, evaluate, newScene, uid, STAGE, type AnimationDoc, type Aspect, type KeyProp, type Scene, type SceneObject } from '@motion/index';

export const BOX_PROPS: KeyProp[] = ['x', 'y', 'w', 'h', 'rotation', 'opacity'];

/** An object's own (keyframed) box at time t — what the editor's handles move; presets are left out. */
export function editBox(o: SceneObject, scene: Scene, doc: AnimationDoc, t: number) {
  const f = evaluate({ ...o, anims: [] }, scene, doc.width, doc.height, t);
  return { x: f.x, y: f.y, w: f.w, h: f.h, rotation: f.rotation, opacity: f.opacity };
}

/**
 * Sets box values. A property that is keyframed gets a keyframe at the playhead (added or moved); one that isn't keeps a
 * plain value — so moving a keyframed object records its motion, as a motion-graphics tool does.
 */
export function setBox(o: SceneObject, patch: Partial<Record<KeyProp, number>>, t: number): SceneObject {
  const next: SceneObject = { ...o, keyframes: [...o.keyframes] };
  for (const [k, raw] of Object.entries(patch) as Array<[KeyProp, number]>) {
    const v = k === 'opacity' ? Math.max(0, Math.min(1, raw)) : k === 'w' || k === 'h' ? Math.max(1, raw) : raw;
    const keyed = next.keyframes.filter((x) => x.prop === k);
    if (keyed.length) {
      const at = keyed.find((x) => Math.abs(x.t - t) < 20);
      if (at) next.keyframes = next.keyframes.map((x) => (x === at ? { ...x, value: v } : x));
      else next.keyframes.push({ id: uid('k'), t: Math.round(t), prop: k, value: v, easing: 'easeInOut' });
    } else if (k !== 'scale') (next as Record<string, unknown>)[k] = v;
  }
  return next;
}

export function addKeyframe(o: SceneObject, prop: KeyProp, t: number, value: number): SceneObject {
  const ks = o.keyframes.filter((k) => !(k.prop === prop && Math.abs(k.t - t) < 20));
  return { ...o, keyframes: [...ks, { id: uid('k'), t: Math.round(t), prop, value, easing: 'easeInOut' as const }].sort((a, b) => a.t - b.t) };
}

export const mapScene = (doc: AnimationDoc, i: number, fn: (s: Scene) => Scene): AnimationDoc => ({ ...doc, scenes: doc.scenes.map((s, k) => (k === i ? fn(s) : s)) });
export const mapObjects = (doc: AnimationDoc, i: number, ids: string[], fn: (o: SceneObject) => SceneObject) => mapScene(doc, i, (s) => ({ ...s, objects: s.objects.map((o) => (ids.includes(o.id) ? fn(o) : o)) }));

export function removeObjects(doc: AnimationDoc, i: number, ids: string[]) {
  // Connectors to a removed object go with it.
  return mapScene(doc, i, (s) => ({ ...s, objects: s.objects.filter((o) => !ids.includes(o.id) && !(o.type === 'connector' && (ids.includes(o.props.from ?? '') || ids.includes(o.props.to ?? '')))) }));
}

export function duplicateObjects(doc: AnimationDoc, i: number, ids: string[]): { doc: AnimationDoc; ids: string[] } {
  const scene = doc.scenes[i]!;
  const map = new Map(ids.map((id) => [id, uid()]));
  const groups = new Map<string, string>();
  const copies = scene.objects.filter((o) => ids.includes(o.id)).map((o) => {
    const c = cloneObject(o, map, groups);
    return { ...c, x: c.x + 24, y: c.y + 24, name: `${o.name} copy` };
  });
  return { doc: mapScene(doc, i, (s) => ({ ...s, objects: [...s.objects, ...copies] })), ids: copies.map((c) => c.id) };
}

/** Z-order: objects later in the list are drawn on top. */
export function reorder(doc: AnimationDoc, i: number, ids: string[], how: 'front' | 'back' | 'forward' | 'backward') {
  return mapScene(doc, i, (s) => {
    const list = [...s.objects];
    const picked = list.filter((o) => ids.includes(o.id));
    const rest = list.filter((o) => !ids.includes(o.id));
    if (how === 'front') return { ...s, objects: [...rest, ...picked] };
    if (how === 'back') return { ...s, objects: [...picked, ...rest] };
    const out = [...list];
    const idx = out.map((o, k) => (ids.includes(o.id) ? k : -1)).filter((k) => k >= 0);
    if (how === 'forward') for (const k of idx.reverse()) if (k < out.length - 1 && !ids.includes(out[k + 1]!.id)) [out[k], out[k + 1]] = [out[k + 1]!, out[k]!];
    if (how === 'backward') for (const k of idx) if (k > 0 && !ids.includes(out[k - 1]!.id)) [out[k], out[k - 1]] = [out[k - 1]!, out[k]!];
    return { ...s, objects: out };
  });
}

export function group(doc: AnimationDoc, i: number, ids: string[]) {
  const g = uid('g');
  return mapObjects(doc, i, ids, (o) => ({ ...o, groupId: g }));
}
export const ungroup = (doc: AnimationDoc, i: number, ids: string[]) => mapObjects(doc, i, ids, (o) => ({ ...o, groupId: null }));

/** Everything in the same group as any of these (clicking one part of a group picks the group). */
export function withGroups(scene: Scene, ids: string[]) {
  const groups = new Set(scene.objects.filter((o) => ids.includes(o.id) && o.groupId).map((o) => o.groupId));
  return [...new Set([...ids, ...scene.objects.filter((o) => o.groupId && groups.has(o.groupId)).map((o) => o.id)])];
}

export type Align = 'left' | 'hcenter' | 'right' | 'top' | 'vmiddle' | 'bottom';
/** One object: to the stage. Several: to their shared bounds. */
export function align(doc: AnimationDoc, i: number, ids: string[], how: Align, t: number) {
  const scene = doc.scenes[i]!;
  const boxes = scene.objects.filter((o) => ids.includes(o.id) && o.type !== 'connector').map((o) => ({ o, b: editBox(o, scene, doc, t) }));
  if (!boxes.length) return doc;
  const one = boxes.length === 1;
  const L = one ? 0 : Math.min(...boxes.map((x) => x.b.x));
  const T = one ? 0 : Math.min(...boxes.map((x) => x.b.y));
  const R = one ? doc.width : Math.max(...boxes.map((x) => x.b.x + x.b.w));
  const B = one ? doc.height : Math.max(...boxes.map((x) => x.b.y + x.b.h));
  const pos = new Map(boxes.map(({ o, b }) => [o.id, how === 'left' ? { x: L } : how === 'right' ? { x: R - b.w } : how === 'hcenter' ? { x: (L + R) / 2 - b.w / 2 } : how === 'top' ? { y: T } : how === 'bottom' ? { y: B - b.h } : { y: (T + B) / 2 - b.h / 2 }]));
  return mapObjects(doc, i, [...pos.keys()], (o) => setBox(o, pos.get(o.id)!, t));
}

export function addScene(doc: AnimationDoc, after: number): { doc: AnimationDoc; index: number } {
  const s = newScene(`Scene ${doc.scenes.length + 1}`);
  const scenes = [...doc.scenes];
  scenes.splice(after + 1, 0, s);
  return { doc: { ...doc, scenes }, index: after + 1 };
}
export function duplicateScene(doc: AnimationDoc, i: number) {
  const c = cloneScene(doc.scenes[i]!);
  c.name = `${doc.scenes[i]!.name} copy`;
  const scenes = [...doc.scenes];
  scenes.splice(i + 1, 0, c);
  return { ...doc, scenes };
}
export function moveScene(doc: AnimationDoc, i: number, to: number) {
  if (to < 0 || to >= doc.scenes.length) return doc;
  const scenes = [...doc.scenes];
  const [s] = scenes.splice(i, 1);
  scenes.splice(to, 0, s!);
  return { ...doc, scenes };
}

/** A new aspect ratio: everything is scaled and centred onto the new stage. */
export function changeAspect(doc: AnimationDoc, aspect: Aspect): AnimationDoc {
  const st = STAGE[aspect];
  const k = Math.min(st.w / doc.width, st.h / doc.height);
  const dx = (st.w - doc.width * k) / 2;
  const dy = (st.h - doc.height * k) / 2;
  return {
    ...doc,
    aspect,
    width: st.w,
    height: st.h,
    scenes: doc.scenes.map((s) => ({
      ...s,
      objects: s.objects.map((o) => ({
        ...o,
        x: o.x * k + dx,
        y: o.y * k + dy,
        w: o.w * k,
        h: o.h * k,
        style: o.style.fontSize ? { ...o.style, fontSize: Math.max(6, Math.round(o.style.fontSize * k)) } : o.style,
        keyframes: o.keyframes.map((x) => (x.prop === 'x' ? { ...x, value: x.value * k + dx } : x.prop === 'y' ? { ...x, value: x.value * k + dy } : x.prop === 'w' || x.prop === 'h' ? { ...x, value: x.value * k } : x)),
      })),
    })),
  };
}

/** Rotated-box hit test (object space). */
export function hits(b: { x: number; y: number; w: number; h: number; rotation: number }, px: number, py: number, pad = 4) {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const a = (-b.rotation * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= b.w / 2 + pad && Math.abs(ly) <= b.h / 2 + pad;
}
