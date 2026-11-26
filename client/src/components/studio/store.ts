'use client';

/** The editor's state: the document with undo / redo, the scene and objects picked, and the playhead. */
import { createContext, useContext, useMemo, useReducer } from 'react';
import type { AnimationDoc } from '@motion/index';

type State = {
  doc: AnimationDoc;
  past: AnimationDoc[];
  future: AnimationDoc[];
  scene: number;
  sel: string[];
  /** Playhead on the current scene's clock (ms). */
  time: number;
  playing: boolean;
  /** Play through every scene (Preview), not just this one. */
  playAll: boolean;
  /** Bumped by every document change — autosave watches it. */
  changes: number;
  /** A live gesture (drag, resize) already saved its "before" for undo. */
  gesture: boolean;
};

type Action =
  | { t: 'commit'; fn: (d: AnimationDoc) => AnimationDoc; sel?: string[]; scene?: number }
  | { t: 'live'; fn: (d: AnimationDoc) => AnimationDoc }
  | { t: 'end' }
  | { t: 'undo' }
  | { t: 'redo' }
  | { t: 'select'; ids: string[] }
  | { t: 'scene'; i: number }
  | { t: 'time'; ms: number }
  | { t: 'play'; on: boolean; all?: boolean }
  | { t: 'replace'; doc: AnimationDoc };

const LIMIT = 100;
const clampScene = (d: AnimationDoc, i: number) => Math.max(0, Math.min(d.scenes.length - 1, i));

function reduce(s: State, a: Action): State {
  switch (a.t) {
    case 'commit': {
      const doc = a.fn(s.doc);
      if (doc === s.doc) return s;
      const scene = clampScene(doc, a.scene ?? s.scene);
      return { ...s, doc, past: s.gesture ? s.past : [...s.past, s.doc].slice(-LIMIT), future: [], changes: s.changes + 1, sel: a.sel ?? s.sel.filter((id) => doc.scenes[scene]?.objects.some((o) => o.id === id)), scene, gesture: false };
    }
    case 'live': {
      const doc = a.fn(s.doc);
      if (doc === s.doc) return s;
      return { ...s, doc, past: s.gesture ? s.past : [...s.past, s.doc].slice(-LIMIT), future: [], gesture: true, changes: s.changes + 1 };
    }
    case 'end':
      return s.gesture ? { ...s, gesture: false } : s;
    case 'undo': {
      const prev = s.past[s.past.length - 1];
      if (!prev) return s;
      return { ...s, doc: prev, past: s.past.slice(0, -1), future: [s.doc, ...s.future].slice(0, LIMIT), changes: s.changes + 1, scene: clampScene(prev, s.scene), gesture: false };
    }
    case 'redo': {
      const next = s.future[0];
      if (!next) return s;
      return { ...s, doc: next, past: [...s.past, s.doc], future: s.future.slice(1), changes: s.changes + 1, scene: clampScene(next, s.scene), gesture: false };
    }
    case 'select':
      return { ...s, sel: a.ids };
    case 'scene':
      return { ...s, scene: clampScene(s.doc, a.i), sel: [], time: 0 };
    case 'time': {
      const d = s.doc.scenes[s.scene]?.duration ?? 0;
      return { ...s, time: Math.max(0, Math.min(d, Math.round(a.ms))) };
    }
    case 'play':
      return { ...s, playing: a.on, playAll: a.all ?? s.playAll };
    case 'replace':
      return { ...s, doc: a.doc, past: [], future: [], scene: clampScene(a.doc, s.scene), changes: 0 };
  }
}

export function useEditorState(initial: AnimationDoc) {
  const [s, dispatch] = useReducer(reduce, undefined, () => ({ doc: initial, past: [], future: [], scene: 0, sel: [], time: 0, playing: false, playAll: false, changes: 0, gesture: false }));
  const api = useMemo(
    () => ({
      commit: (fn: (d: AnimationDoc) => AnimationDoc, opt: { sel?: string[]; scene?: number } = {}) => dispatch({ t: 'commit', fn, ...opt }),
      live: (fn: (d: AnimationDoc) => AnimationDoc) => dispatch({ t: 'live', fn }),
      end: () => dispatch({ t: 'end' }),
      undo: () => dispatch({ t: 'undo' }),
      redo: () => dispatch({ t: 'redo' }),
      select: (ids: string[]) => dispatch({ t: 'select', ids }),
      setScene: (i: number) => dispatch({ t: 'scene', i }),
      setTime: (ms: number) => dispatch({ t: 'time', ms }),
      play: (on: boolean, all?: boolean) => dispatch({ t: 'play', on, all }),
      replace: (doc: AnimationDoc) => dispatch({ t: 'replace', doc }),
    }),
    [],
  );
  return { s, ...api };
}

export type Editor = ReturnType<typeof useEditorState> & {
  courseId: string;
  projectId: string;
  assets: import('@/lib/studio').Asset[];
  setAssets: (fn: (a: import('@/lib/studio').Asset[]) => import('@/lib/studio').Asset[]) => void;
};

export const EditorCtx = createContext<Editor | null>(null);
export function useEditor() {
  const e = useContext(EditorCtx);
  if (!e) throw new Error('useEditor outside the studio');
  return e;
}
