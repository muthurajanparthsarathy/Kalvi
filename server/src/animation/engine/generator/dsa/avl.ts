/**
 * AVL trees from a short sentence ("AVL tree insert 10 20 30", "Explain AVL rotations with 7 numbers"), step by step:
 * each key goes in as in a binary search tree, every node's balance (left height − right height) shows beside it, the
 * first node out of balance is flagged with its case — LL, RR, LR or RL — and the rotations happen as moves. A key keeps
 * its place left to right (rotations never change the in-order), so a rotation is nodes sliding up and down.
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene, SceneObject } from '../../types.js';
import { keywordScore } from '../analyze.js';
import { bulletScene, M, summaryScene, titleScene } from '../compose.js';
import { registerTemplate, type BuildContext } from '../registry.js';
import { askOf, numbersFor } from './arrays.js';
import { algoOf, avlKeys } from './read.js';
import { Board, glow, label, line, slide, title } from './stage.js';

const R = 26;
const textOf = (i: { title: string; topic: string; script?: string | null }) => [i.title, i.topic, i.script ?? ''].join('\n');

type N = { key: number; left: N | null; right: N | null };
const height = (n: N | null): number => (n ? 1 + Math.max(height(n.left), height(n.right)) : 0);
const balance = (n: N) => height(n.left) - height(n.right);

/** The tree's shape at one moment: each key's depth, the parent links, and each node's balance. */
type Shape = { depth: Map<number, number>; links: Array<[number, number]>; bal: Map<number, number> };
function shapeOf(root: N | null): Shape {
  const depth = new Map<number, number>();
  const links: Array<[number, number]> = [];
  const bal = new Map<number, number>();
  const go = (n: N | null, d: number) => {
    if (!n) return;
    depth.set(n.key, d);
    bal.set(n.key, balance(n));
    for (const c of [n.left, n.right]) if (c) (links.push([n.key, c.key]), go(c, d + 1));
  };
  go(root, 0);
  return { depth, links, bal };
}

/** One insert, as the steps to show: the path, the tree right after, and any rotations with the tree after each. */
type Event = { key: number; path: number[]; dup: boolean; after: Shape; fix: null | { at: number; bal: number; kind: 'LL' | 'RR' | 'LR' | 'RL'; steps: Array<{ what: string; shape: Shape }> } };

function avlEvents(keys: number[]): Event[] {
  let root: N | null = null;
  const out: Event[] = [];
  const rotR = (y: N) => {
    const x = y.left!;
    y.left = x.right;
    x.right = y;
    return x;
  };
  const rotL = (x: N) => {
    const y = x.right!;
    x.right = y.left;
    y.left = x;
    return y;
  };
  /** Puts `n` (the new top of a rotated subtree) where `old` hung. */
  const relink = (parent: N | null, old: N, n: N) => {
    if (!parent) root = n;
    else if (parent.left === old) parent.left = n;
    else parent.right = n;
  };
  for (const key of keys) {
    // Insert as in a BST, remembering the path.
    const path: N[] = [];
    let cur = root;
    let dup = false;
    while (cur) {
      path.push(cur);
      if (key === cur.key) {
        dup = true;
        break;
      }
      cur = key < cur.key ? cur.left : cur.right;
    }
    if (dup) {
      out.push({ key, path: path.map((p) => p.key), dup, after: shapeOf(root), fix: null });
      continue;
    }
    const fresh: N = { key, left: null, right: null };
    const parent = path[path.length - 1];
    if (!parent) root = fresh;
    else if (key < parent.key) parent.left = fresh;
    else parent.right = fresh;
    const after = shapeOf(root);
    // The lowest node on the path out of balance (AVL needs at most one fix — a single or a double rotation).
    let fix: Event['fix'] = null;
    for (let i = path.length - 1; i >= 0; i--) {
      const z = path[i]!;
      const bz = balance(z);
      if (Math.abs(bz) <= 1) continue;
      const above = i > 0 ? path[i - 1]! : null;
      const steps: Array<{ what: string; shape: Shape }> = [];
      if (bz > 1) {
        if (key < z.left!.key) {
          relink(above, z, rotR(z));
          steps.push({ what: `Rotate right at ${z.key}`, shape: shapeOf(root) });
          fix = { at: z.key, bal: bz, kind: 'LL', steps };
        } else {
          const l = z.left!;
          z.left = rotL(l);
          steps.push({ what: `Rotate left at ${l.key}`, shape: shapeOf(root) });
          relink(above, z, rotR(z));
          steps.push({ what: `Then rotate right at ${z.key}`, shape: shapeOf(root) });
          fix = { at: z.key, bal: bz, kind: 'LR', steps };
        }
      } else if (key > z.right!.key) {
        relink(above, z, rotL(z));
        steps.push({ what: `Rotate left at ${z.key}`, shape: shapeOf(root) });
        fix = { at: z.key, bal: bz, kind: 'RR', steps };
      } else {
        const r = z.right!;
        z.right = rotR(r);
        steps.push({ what: `Rotate right at ${r.key}`, shape: shapeOf(root) });
        relink(above, z, rotL(z));
        steps.push({ what: `Then rotate left at ${z.key}`, shape: shapeOf(root) });
        fix = { at: z.key, bal: bz, kind: 'RL', steps };
      }
      break;
    }
    out.push({ key, path: path.map((p) => p.key), dup, after, fix });
  }
  return out;
}

const CASE: Record<'LL' | 'RR' | 'LR' | 'RL', string> = {
  LL: 'left-left (LL): too heavy on the left of its left child',
  RR: 'right-right (RR): too heavy on the right of its right child',
  LR: 'left-right (LR): too heavy on the right of its left child',
  RL: 'right-left (RL): too heavy on the left of its right child',
};

function buildAvl(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const keys = numbersFor(ctx, ask, avlKeys, 9, 12);
  const events = avlEvents(keys);
  // x: each key's place in sorted order (rotations never change it); y: its depth now.
  const sortedKeys = [...new Set(keys)].sort((a, b) => a - b);
  const xOf = (k: number) => M + ((sortedKeys.indexOf(k) + 0.5) * (ctx.W - M * 2)) / sortedKeys.length;
  const top = 168;
  const lvl = 86;
  const yOf = (d: number) => top + d * lvl;

  const b = new Board(ctx);
  title(b, 'AVL tree: insert and rebalance');
  line(b, 'Insert as in a BST; balance = left height − right height must stay −1, 0 or +1 — else rotate.', { x: M, y: 86, w: ctx.W - M * 2 }, 200, { size: 20, color: th.muted });
  let last: SceneObject | null = null;
  const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
    if (last) last.end = at;
    last = label(b, text, ctx.H - 92, at, null, tone);
  };
  const nodes = new Map<number, SceneObject>();
  /** Each node's depth as drawn now. */
  const drawnDepth = new Map<number, number>();
  let edges: SceneObject[] = [];
  let badges: SceneObject[] = [];
  /** Moves every node to `shape`'s depths, redraws the links and the balance badges, at `at`. */
  const show = (shape: Shape, at: number, flag: number | null = null) => {
    for (const [k, d] of shape.depth) {
      const o = nodes.get(k);
      if (!o) continue;
      const was = drawnDepth.get(k)!;
      if (was !== d) slide(o, at, 0, yOf(d) - yOf(was), 0, 800);
      drawnDepth.set(k, d);
    }
    const moved = at + 820;
    for (const e of edges) e.end = at;
    edges = shape.links.map(([p, c]) => {
      const a = { x: xOf(p), y: yOf(shape.depth.get(p)!) };
      const z = { x: xOf(c), y: yOf(shape.depth.get(c)!) };
      const x = Math.min(a.x, z.x);
      const y = Math.min(a.y, z.y);
      const w = Math.max(2, Math.abs(z.x - a.x));
      const h = Math.max(2, Math.abs(z.y - a.y));
      const o = makeObject('line', { x, y, w, h }, { name: 'Edge', start: moved, props: { x1: (a.x - x) / w, y1: (a.y - y) / h, x2: (z.x - x) / w, y2: (z.y - y) / h }, style: { stroke: th.line, strokeWidth: 2 }, anims: [anim('fadeIn', moved, 300)] });
      b.objs.unshift(o);
      return o;
    });
    for (const o of badges) o.end = at;
    badges = [...shape.bal].map(([k, v]) => {
      const off = Math.abs(v) > 1;
      return b.add(
        makeObject('text', { x: xOf(k) + R - 4, y: yOf(shape.depth.get(k)!) - R - 22, w: 44, h: 22 }, {
          name: `Balance ${k}`,
          start: moved,
          props: { text: v > 0 ? `+${v}` : String(v) },
          style: { fontSize: 15, fontWeight: 700, color: off || k === flag ? th.warm : th.muted, align: 'left' },
          anims: [anim('fadeIn', moved, 300)],
        }),
      );
    });
  };
  const rotations: string[] = [];
  for (const ev of events) {
    const at = b.next(800);
    say(`Insert ${ev.key}`, at);
    // The way down, one comparison per node (short: all in one click).
    ev.path.forEach((k, i) => glow(nodes.get(k)!, at + 120 * Math.min(i, 2), 700, th.warm));
    if (ev.dup) {
      say(`${ev.key} is already in the tree — skipped`, b.next(700), 'warm');
      continue;
    }
    const at2 = b.next(900);
    const d = ev.after.depth.get(ev.key)!;
    const o = b.add(makeObject('ellipse', { x: xOf(ev.key) - R, y: yOf(d) - R, w: R * 2, h: R * 2 }, { name: `Node ${ev.key}`, start: at2, props: { text: String(ev.key) }, style: { fill: th.surface, stroke: th.ink, strokeWidth: 2, fontSize: 20, fontWeight: 700, color: th.ink }, anims: [anim('zoomIn', at2, 450, { factor: 0.3 }, 'backOut')] }));
    nodes.set(ev.key, o);
    drawnDepth.set(ev.key, d);
    show(ev.after, at2);
    if (!ev.fix) {
      say(ev.path.length ? `${ev.key} hangs ${ev.key < ev.path[ev.path.length - 1]! ? 'left' : 'right'} of ${ev.path[ev.path.length - 1]} — every balance is −1, 0 or +1` : `${ev.key} is the root`, at2, 'ok');
      continue;
    }
    const f = ev.fix;
    const at3 = b.next(1000);
    glow(nodes.get(f.at)!, at3, 1600, th.warm);
    say(`Node ${f.at} has balance ${f.bal > 0 ? '+' : ''}${f.bal} — ${CASE[f.kind]}`, at3, 'warm');
    for (const s of f.steps) {
      const at4 = b.next(1300);
      show(s.shape, at4);
      say(s.what, at4, 'warm');
    }
    rotations.push(`${f.kind} at ${f.at}`);
    say('Balanced again', b.next(600), 'ok');
  }
  const atEnd = b.next(800);
  say(rotations.length ? `Done — rotations: ${rotations.join(', ')}` : 'Done — no rotations were needed', atEnd, 'ok');
  return [
    titleScene(ctx, ctx.input.title || 'AVL tree', `Inserting ${keys.join(', ')} and rebalancing with rotations`),
    bulletScene(ctx, 'The idea', 'AVL tree — the idea', ['A binary search tree that keeps itself balanced.', 'Balance of a node = height of its left subtree − height of its right subtree.', 'After an insert, a node with balance +2 or −2 is fixed by a rotation.', 'LL: rotate right · RR: rotate left · LR: left then right · RL: right then left.']),
    b.done('Insert and rebalance', rotations.length ? `Rotations: ${rotations.join(', ')}.` : 'No rotations were needed.'),
    summaryScene(ctx, ['Every node keeps balance −1, 0 or +1.', 'So the height stays about log2 n: search, insert and delete are O(log n).', 'A rotation changes a few links; the in-order (sorted order) stays the same.']),
  ];
}

registerTemplate({
  id: 'avl',
  name: 'AVL tree',
  category: 'programming',
  description: 'An AVL tree built key by key: balances shown, the out-of-balance node flagged with its case (LL, RR, LR, RL), the rotations played as moves.',
  keywords: ['avl', 'avl tree', 'self balancing', 'rotation', 'rotations', 'balance factor'],
  strong: ['avl', 'avl tree', 'self balancing', 'balance factor'],
  fields: [{ key: 'values', label: 'Keys to insert', kind: 'list', hint: '10, 20, 30, 40, 50, 25' }],
  match: (a, i) => (algoOf(textOf(i)) === 'avl' ? 20 : keywordScore(a, i.title, ['avl', 'avl tree', 'self balancing'])),
  build: buildAvl,
});
