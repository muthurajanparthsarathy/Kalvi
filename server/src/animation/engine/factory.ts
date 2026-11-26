/** New documents, scenes and objects with sensible defaults — used by the editor's library and by the templates. */
import { STAGE, DOC_VERSION, type AnimationDoc, type Anim, type Aspect, type ObjectType, type PresetId, type Scene, type SceneObject, type ThemeId } from './types.js';

let seq = 0;
export function uid(prefix = 'o'): string {
  seq = (seq + 1) % 1_000_000;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function newDoc(aspect: Aspect = '16:9', theme: ThemeId = 'paper', fps = 24): AnimationDoc {
  const st = STAGE[aspect];
  return { version: DOC_VERSION, aspect, width: st.w, height: st.h, fps, theme, scenes: [newScene('Scene 1')], music: [] };
}

export function newScene(name: string, duration = 6000): Scene {
  return { id: uid('s'), name, duration, background: '', transition: { type: 'fade', duration: 500 }, objects: [], narration: [], notes: '' };
}

export function anim(preset: PresetId, at: number, duration = 600, params?: Anim['params'], easing: Anim['easing'] = 'easeOut'): Anim {
  return { id: uid('a'), preset, at, delay: 0, duration, easing, ...(params ? { params } : {}) };
}

/** Library entries: label, group and default size / data for each type. */
export const OBJECT_DEFAULTS: Record<ObjectType, { label: string; w: number; h: number; make: () => Partial<SceneObject> }> = {
  text: { label: 'Text', w: 420, h: 60, make: () => ({ props: { text: 'Your text' }, style: { fontSize: 32, fontWeight: 600 } }) },
  rect: { label: 'Rectangle', w: 220, h: 120, make: () => ({ props: {}, style: { radius: 12, strokeWidth: 2 } }) },
  ellipse: { label: 'Circle', w: 140, h: 140, make: () => ({ props: {}, style: { strokeWidth: 2 } }) },
  triangle: { label: 'Triangle', w: 140, h: 120, make: () => ({ props: {}, style: { strokeWidth: 2 } }) },
  diamond: { label: 'Diamond', w: 160, h: 120, make: () => ({ props: {}, style: { strokeWidth: 2 } }) },
  line: { label: 'Line', w: 240, h: 20, make: () => ({ props: { x1: 0, y1: 0.5, x2: 1, y2: 0.5 }, style: { strokeWidth: 3 } }) },
  arrow: { label: 'Arrow', w: 240, h: 30, make: () => ({ props: { x1: 0, y1: 0.5, x2: 1, y2: 0.5, headEnd: true }, style: { strokeWidth: 3 } }) },
  connector: { label: 'Connector', w: 10, h: 10, make: () => ({ props: { headEnd: true }, style: { strokeWidth: 3 } }) },
  icon: { label: 'Icon', w: 80, h: 80, make: () => ({ props: { icon: 'bulb' }, style: { strokeWidth: 2 } }) },
  image: { label: 'Image', w: 320, h: 220, make: () => ({ props: { fit: 'contain' }, style: { radius: 8 } }) },
  variable: { label: 'Variable box', w: 200, h: 110, make: () => ({ props: { name: 'age', value: '21', dataType: 'int' }, style: { fontSize: 28, strokeWidth: 2.5 } }) },
  memory: { label: 'Memory block', w: 150, h: 110, make: () => ({ props: { address: '0x7ffe10', value: '21', label: '' }, style: { fontSize: 26, strokeWidth: 2 } }) },
  array: { label: 'Array', w: 560, h: 100, make: () => ({ props: { values: ['4', '8', '15', '16', '23'], showIndex: true, label: '' }, style: { fontSize: 28, strokeWidth: 2 } }) },
  linkedlist: { label: 'Linked list', w: 640, h: 100, make: () => ({ props: { values: ['3', '7', '9'], label: 'head' }, style: { fontSize: 28, strokeWidth: 2 } }) },
  stack: { label: 'Stack', w: 240, h: 300, make: () => ({ props: { values: ['10', '20', '30'] }, style: { fontSize: 26, strokeWidth: 2 } }) },
  queue: { label: 'Queue', w: 560, h: 140, make: () => ({ props: { values: ['A', 'B', 'C'] }, style: { fontSize: 26, strokeWidth: 2 } }) },
  flow: { label: 'Flowchart shape', w: 220, h: 90, make: () => ({ props: { shape: 'process', text: 'Process' }, style: { fontSize: 22, strokeWidth: 2.5 } }) },
  code: { label: 'Code block', w: 560, h: 240, make: () => ({ props: { code: 'age = 21\nprint(age)', language: 'python', lineNumbers: true }, style: { fontSize: 20, radius: 10 } }) },
  table: { label: 'Table', w: 480, h: 200, make: () => ({ props: { rows: [['Name', 'Value'], ['x', '5'], ['y', '7']], header: true }, style: { fontSize: 22, strokeWidth: 1.5 } }) },
  chart: { label: 'Chart', w: 520, h: 300, make: () => ({ props: { chartType: 'column', labels: ['A', 'B', 'C', 'D'], data: [12, 19, 7, 15] }, style: { fontSize: 22 } }) },
  timeline: { label: 'Timeline', w: 900, h: 220, make: () => ({ props: { items: [{ title: 'Start', text: 'Where it begins' }, { title: 'Middle', text: 'What changes' }, { title: 'End', text: 'The result' }] }, style: { fontSize: 24 } }) },
  steps: { label: 'Algorithm steps', w: 560, h: 300, make: () => ({ props: { items: [{ title: 'Read the input' }, { title: 'Process it' }, { title: 'Show the output' }] }, style: { fontSize: 24 } }) },
  tree: { label: 'Tree', w: 520, h: 300, make: () => ({ props: { values: ['8', '3', '10', '1', '6'], parents: [-1, 0, 0, 1, 1] }, style: { fontSize: 22, strokeWidth: 2 } }) },
  callout: { label: 'Callout', w: 380, h: 110, make: () => ({ props: { text: 'Key idea goes here', tail: 'down' }, style: { fontSize: 22 } }) },
};

export function makeObject(type: ObjectType, at: { x?: number; y?: number; w?: number; h?: number } = {}, over: Partial<SceneObject> = {}): SceneObject {
  const d = OBJECT_DEFAULTS[type];
  const base = d.make();
  return {
    id: uid(),
    type,
    name: over.name ?? d.label,
    x: at.x ?? 100,
    y: at.y ?? 100,
    w: at.w ?? d.w,
    h: at.h ?? d.h,
    rotation: 0,
    opacity: 1,
    locked: false,
    hidden: false,
    groupId: null,
    start: 0,
    end: null,
    anims: [],
    keyframes: [],
    ...over,
    style: { ...(base.style ?? {}), ...(over.style ?? {}) },
    props: { ...(base.props ?? {}), ...(over.props ?? {}) },
  };
}

/** A deep copy with fresh ids (duplicating objects, scenes, templates). */
export function cloneScene(s: Scene): Scene {
  const ids = new Map<string, string>();
  for (const o of s.objects) ids.set(o.id, uid());
  const groups = new Map<string, string>();
  return {
    ...structuredClone(s),
    id: uid('s'),
    objects: s.objects.map((o) => cloneObject(o, ids, groups)),
    narration: s.narration.map((c) => ({ ...c, id: uid('c') })),
  };
}

export function cloneObject(o: SceneObject, ids = new Map<string, string>(), groups = new Map<string, string>()): SceneObject {
  const copy: SceneObject = structuredClone(o);
  copy.id = ids.get(o.id) ?? uid();
  if (o.groupId) {
    if (!groups.has(o.groupId)) groups.set(o.groupId, uid('g'));
    copy.groupId = groups.get(o.groupId)!;
  }
  if (copy.props.from) copy.props.from = ids.get(copy.props.from) ?? copy.props.from;
  if (copy.props.to) copy.props.to = ids.get(copy.props.to) ?? copy.props.to;
  copy.anims = copy.anims.map((a) => ({ ...a, id: uid('a') }));
  copy.keyframes = copy.keyframes.map((k) => ({ ...k, id: uid('k') }));
  return copy;
}
