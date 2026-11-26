/**
 * The animation project document — one versioned schema shared by the browser editor (preview) and the server exporter
 * (render worker). Everything here is plain JSON: a project is saved as this structure, never only as a video.
 *
 * Logical model (as the LMS spec names it):
 *   AnimationProject  → AnimationDoc (+ the lms_animations row: course, lesson, creator, status, output …)
 *   AnimationScene    → Scene
 *   AnimationObject   → SceneObject
 *   AnimationTimeline → each object's [start, end) window + its `anims` (presets) on the scene's own clock
 *   AnimationKeyframe → Keyframe
 *   AnimationAsset    → asset ids (lms_animation_assets rows) referenced by image objects and audio clips
 *   AnimationAudio    → AudioClip (scene narration and project-wide music)
 *
 * Times are integer milliseconds. A scene's clock starts at 0; the project's clock is the scenes back to back.
 */

export const DOC_VERSION = 2;

export type Aspect = '16:9' | '4:3' | '1:1' | '9:16';
/** The stage each aspect is designed on (export scales it to the configured height). */
export const STAGE: Record<Aspect, { w: number; h: number }> = {
  '16:9': { w: 1280, h: 720 },
  '4:3': { w: 960, h: 720 },
  '1:1': { w: 720, h: 720 },
  '9:16': { w: 720, h: 1280 },
};

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'backOut' | 'bounceOut' | 'elasticOut' | 'step';

export type ObjectType =
  | 'text'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'line'
  | 'arrow'
  | 'connector'
  | 'icon'
  | 'image'
  | 'variable'
  | 'memory'
  | 'array'
  | 'linkedlist'
  | 'stack'
  | 'queue'
  | 'flow'
  | 'code'
  | 'table'
  | 'chart'
  | 'timeline'
  | 'steps'
  | 'tree'
  | 'callout';

export type Style = {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  /** Corner radius for boxes. */
  radius?: number;
  color?: string;
  fontFamily?: 'sans' | 'mono';
  fontSize?: number;
  fontWeight?: 400 | 500 | 600 | 700;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;
  /** Accent used by diagrams (highlighted cell, active step …). */
  accent?: string;
  dash?: boolean;
};

export type PresetId =
  | 'fadeIn'
  | 'fadeOut'
  | 'slideIn'
  | 'slideOut'
  | 'zoomIn'
  | 'zoomOut'
  | 'scale'
  | 'rotate'
  | 'bounce'
  | 'movePath'
  | 'typewriter'
  | 'reveal'
  | 'highlight'
  | 'draw'
  | 'transform'
  | 'stagger'
  | 'pulse';

export type Direction = 'left' | 'right' | 'up' | 'down';

export type Anim = {
  id: string;
  preset: PresetId;
  /** Start on the scene clock (ms). */
  at: number;
  /** Extra wait after `at` (ms) — effective start is at + delay. */
  delay: number;
  duration: number;
  easing: Easing;
  /** Preset parameters (direction, distance, factor, degrees, path points, target values, step …). */
  params?: {
    direction?: Direction;
    distance?: number;
    factor?: number;
    degrees?: number;
    /** movePath: points relative to the object's own position. */
    points?: Array<{ x: number; y: number }>;
    /** transform: the values it ends at. */
    to?: Partial<Pick<SceneObject, 'x' | 'y' | 'w' | 'h' | 'rotation' | 'opacity'>> & { fill?: string };
    /** stagger: ms between parts. */
    step?: number;
    /** highlight: colour. */
    color?: string;
    /** highlight / array focus: which part (cell index, code line, step index). */
    index?: number;
  };
};

export type KeyProp = 'x' | 'y' | 'w' | 'h' | 'rotation' | 'opacity' | 'scale';
export type Keyframe = { id: string; t: number; prop: KeyProp; value: number; easing: Easing };

/** Per-type data. Every educational object is native and editable — never a flat picture. */
export type Props = {
  text?: string;
  /** icon */
  icon?: string;
  /** image */
  assetId?: string;
  fit?: 'contain' | 'cover';
  /** variable / memory */
  name?: string;
  value?: string;
  dataType?: string;
  address?: string;
  /** array / linkedlist / stack / queue */
  values?: string[];
  showIndex?: boolean;
  /** highlighted parts: cell / node / line / step indexes */
  active?: number[];
  label?: string;
  /** flow */
  shape?: 'process' | 'decision' | 'terminator' | 'io' | 'data';
  /** code */
  code?: string;
  language?: string;
  lineNumbers?: boolean;
  /** table: first row is the header when `header` */
  rows?: string[][];
  header?: boolean;
  /** chart */
  chartType?: 'bar' | 'column' | 'line' | 'pie';
  labels?: string[];
  data?: number[];
  /** timeline / steps: items */
  items?: Array<{ title: string; text?: string }>;
  /** tree: parent index per node (-1 = root) */
  parents?: number[];
  /** connector: from / to object ids */
  from?: string;
  to?: string;
  /** line / arrow: end points as fractions of the box (0..1) */
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  /** arrow heads */
  headStart?: boolean;
  headEnd?: boolean;
  /** callout tail side */
  tail?: Direction;
};

export type SceneObject = {
  id: string;
  type: ObjectType;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  locked?: boolean;
  hidden?: boolean;
  groupId?: string | null;
  /** Visible on the scene clock from `start` until `end` (ms; end null = to the scene's end). */
  start: number;
  end: number | null;
  style: Style;
  props: Props;
  anims: Anim[];
  keyframes: Keyframe[];
};

export type TransitionType = 'none' | 'fade' | 'slide' | 'wipe' | 'zoom';

export type AudioClip = {
  id: string;
  assetId: string;
  /** Where it starts: on the scene clock for narration, the project clock for the music track. */
  start: number;
  /** Skip this much of the file (ms). */
  trim: number;
  /** How much of it plays (ms). */
  duration: number;
  volume: number;
  label?: string;
};

export type Scene = {
  id: string;
  name: string;
  duration: number;
  background: string;
  transition: { type: TransitionType; duration: number; direction?: Direction };
  objects: SceneObject[];
  narration: AudioClip[];
  /** Script / speaker notes for the scene (used by the generator and for narration). */
  notes?: string;
  /** Step-through player: where it pauses (ms on the scene clock). Unset: automatic (timeline.ts stepPoints). */
  steps?: number[];
};

export type ThemeId = 'paper' | 'slate' | 'chalk' | 'ocean' | 'contrast';

export type AnimationDoc = {
  version: number;
  aspect: Aspect;
  width: number;
  height: number;
  fps: number;
  theme: ThemeId;
  scenes: Scene[];
  /** Project-wide audio (music bed), on the project clock. */
  music: AudioClip[];
  meta?: { generator?: { template: string; mode: 'rules' | 'llm' | 'basic'; level?: string; language?: string; notes?: string[] } };
};

/** What the renderer needs from a Canvas 2D context — satisfied by the browser's and by @napi-rs/canvas. */
export interface Ctx2D {
  canvas?: unknown;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(a: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number): void;
  arc(x: number, y: number, r: number, s: number, e: number, ccw?: boolean): void;
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, s: number, e: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fill(path?: unknown): void;
  stroke(path?: unknown): void;
  clip(): void;
  fillText(t: string, x: number, y: number): void;
  measureText(t: string): { width: number };
  setLineDash(d: number[]): void;
  drawImage(img: unknown, ...args: number[]): void;
  globalAlpha: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  font: string;
  textAlign: string;
  textBaseline: string;
  shadowColor: string;
  shadowBlur: number;
}

/** Host hooks the renderer needs: SVG paths (icons) and decoded images, which differ between browser and server. */
export type RenderHost = {
  path(d: string): unknown;
  image(assetId: string): { width: number; height: number } | null;
};
