/**
 * Trees from a short sentence, step by step: building a binary search tree (each comparison on the way down lights up),
 * searching it, the four traversals (the visit order fills a row below), and binary heaps — insert with sift-up, remove
 * the top with sift-down, heap sort — values swapping by sliding along the edges, the array view swapping with them.
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene, SceneObject } from '../../types.js';
import { keywordScore } from '../analyze.js';
import { bulletScene, M, summaryScene, titleScene } from '../compose.js';
import { registerTemplate, type BuildContext } from '../registry.js';
import { askOf, numbersFor } from './arrays.js';
import { algoOf, bstKeys, unsorted, type Traversal } from './read.js';
import { Board, glow, label, line, paint, row, slide, swap, title, type Row } from './stage.js';

const list = (a: Array<number | string>) => a.join(', ');
const textOf = (i: { title: string; topic: string; script?: string | null }) => [i.title, i.topic, i.script ?? ''].join('\n');
const R = 28;

function head(b: Board, name: string, sub: string) {
  title(b, name);
  line(b, sub, { x: M, y: 86, w: b.ctx.W - M * 2 }, 200, { size: 20, color: b.ctx.theme.muted });
}
function sayer(b: Board, y: number) {
  let last: SceneObject | null = null;
  return (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
    if (last) last.end = at;
    last = label(b, text, y, at, null, tone);
  };
}
function node(b: Board, v: number, x: number, y: number, at: number, fresh = false) {
  const th = b.ctx.theme;
  return b.add(makeObject('ellipse', { x: x - R, y: y - R, w: R * 2, h: R * 2 }, { name: `Node ${v}`, start: at, props: { text: String(v) }, style: { fill: th.surface, stroke: th.ink, strokeWidth: 2, fontSize: 22, fontWeight: 700, color: th.ink }, anims: [fresh ? anim('zoomIn', at, 450, { factor: 0.3 }, 'backOut') : anim('fadeIn', at, 300)] }));
}
function edge(b: Board, x1: number, y1: number, x2: number, y2: number, at: number, color?: string, width = 2) {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.max(2, Math.abs(x2 - x1));
  const h = Math.max(2, Math.abs(y2 - y1));
  // Edges go first in the list, so nodes draw over their ends.
  const o = makeObject('line', { x, y, w, h }, { name: 'Edge', start: at, props: { x1: (x1 - x) / w, y1: (y1 - y) / h, x2: (x2 - x) / w, y2: (y2 - y) / h }, style: { stroke: color ?? b.ctx.theme.line, strokeWidth: width }, anims: [anim('draw', at, 400)] });
  b.objs.unshift(o);
  return o;
}

// ───────────── Binary search tree ─────────────

type T = { key: number; left: T | null; right: T | null; depth: number; parent: T | null; order: number };

function bstOf(keys: number[]) {
  let root: T | null = null;
  const all: T[] = [];
  const paths: Array<{ key: number; path: T[]; dup: boolean }> = [];
  for (const k of keys) {
    const path: T[] = [];
    let cur = root;
    let parent: T | null = null;
    let dup = false;
    while (cur) {
      path.push(cur);
      if (k === cur.key) {
        dup = true;
        break;
      }
      parent = cur;
      cur = k < cur.key ? cur.left : cur.right;
    }
    paths.push({ key: k, path, dup });
    if (dup) continue;
    const n: T = { key: k, left: null, right: null, depth: parent ? parent.depth + 1 : 0, parent, order: 0 };
    if (!parent) root = n;
    else if (k < parent.key) parent.left = n;
    else parent.right = n;
    all.push(n);
  }
  // x by in-order position, y by depth.
  let i = 0;
  const walk = (t: T | null) => {
    if (!t) return;
    walk(t.left);
    t.order = i++;
    walk(t.right);
  };
  walk(root);
  return { root, all, paths };
}

function placeTree(ctx: BuildContext, all: T[], top = 160) {
  const n = all.length;
  const maxD = Math.max(0, ...all.map((t) => t.depth));
  const lvl = Math.min(96, Math.floor((ctx.H - top - 230) / Math.max(1, maxD)));
  const w = ctx.W - M * 2;
  return (t: T) => ({ x: M + ((t.order + 0.5) * w) / n, y: top + t.depth * lvl });
}

function order(root: T | null, how: Traversal): T[] {
  const out: T[] = [];
  const go = (t: T | null) => {
    if (!t) return;
    if (how === 'preorder') out.push(t);
    go(t.left);
    if (how === 'inorder') out.push(t);
    go(t.right);
    if (how === 'postorder') out.push(t);
  };
  if (how === 'levelorder') {
    const q = root ? [root] : [];
    while (q.length) {
      const t = q.shift()!;
      out.push(t);
      if (t.left) q.push(t.left);
      if (t.right) q.push(t.right);
    }
  } else go(root);
  return out;
}

const RULE: Record<Traversal, string> = { inorder: 'Left subtree, then the node, then the right subtree.', preorder: 'The node first, then its left subtree, then its right subtree.', postorder: 'Left subtree, then right subtree, then the node.', levelorder: 'Level by level, left to right (with a queue).' };
const NAME: Record<Traversal, string> = { inorder: 'In-order', preorder: 'Pre-order', postorder: 'Post-order', levelorder: 'Level-order' };

function buildBst(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const keys = numbersFor(ctx, ask, bstKeys, 7, 12);
  const { root, all, paths } = bstOf(keys);
  const pos = placeTree(ctx, all);
  const scenes: Scene[] = [];
  const traversalOnly = ask.algo === 'traversal';
  // Deleting: the keys asked for — or, with "delete" and no key, one of each case (leaf, one child, two children).
  const deleting = ask.deletes.length > 0 || (ask.algo === 'bst' && /\b(delet|remov)/i.test(textOf(ctx.input)));
  const dels = ask.deletes.length ? ask.deletes.slice(0, 4) : deleting ? demoDeletes(keys) : [];
  if (deleting && !ask.deletes.length) ctx.note(`No key to delete was given, so these are deleted — one of each case: ${list(dels)}.`);
  // Traversal and delete lessons: the tree simply appears (the inserting isn't the point).
  const quick = traversalOnly || deleting;

  // Building it, one key at a time.
  const build = new Board(ctx);
  head(build, 'Build the binary search tree', 'Smaller keys go left, larger keys go right — compare on the way down.');
  const sayB = sayer(build, ctx.H - 92);
  const objOf = new Map<T, SceneObject>();
  const byKey = new Map(all.map((t) => [t.key, t]));
  for (const p of paths) {
    const t = byKey.get(p.key)!;
    if (quick) {
      // Traversal lessons: the tree just appears.
      const at = 300;
      if (t.parent && !p.dup) {
        const a = pos(t.parent);
        const c = pos(t);
        edge(build, a.x, a.y, c.x, c.y, at);
      }
      if (!p.dup) objOf.set(t, node(build, t.key, pos(t).x, pos(t).y, at));
      continue;
    }
    const at0 = build.next(800);
    sayB(`Insert ${p.key}`, at0);
    for (const n of p.path) {
      if (p.dup) break;
      const at = build.next(900);
      glow(objOf.get(n)!, at, 900, th.warm);
      sayB(`${p.key} ${p.key < n.key ? '<' : '>'} ${n.key}  —  go ${p.key < n.key ? 'left' : 'right'}`, at, 'warm');
    }
    if (p.dup) {
      sayB(`${p.key} is already in the tree — skipped`, build.next(800), 'warm');
      continue;
    }
    const at = build.next(900);
    if (t.parent) {
      const a = pos(t.parent);
      const c = pos(t);
      edge(build, a.x, a.y, c.x, c.y, at);
    }
    objOf.set(t, node(build, t.key, pos(t).x, pos(t).y, at, true));
    sayB(t.parent ? `${t.key} becomes the ${t.key < t.parent.key ? 'left' : 'right'} child of ${t.parent.key}` : `${t.key} becomes the root`, at, 'ok');
  }
  if (quick) sayB(`The tree from ${list(keys)}`, build.next(800));
  scenes.push(build.done('Build the tree', `Inserting ${list(keys)} one by one builds the tree with ${root?.key} at the root.`));
  scenes.push(...deleteScenes(ctx, keys, dels));

  // Searching it.
  if (ask.target != null && ask.algo === 'bst') {
    const b = new Board(ctx);
    head(b, `Search for ${ask.target}`, 'Start at the root; go left when the key is smaller, right when it is larger.');
    const say = sayer(b, ctx.H - 92);
    const nodes = new Map<T, SceneObject>();
    for (const t of all) {
      if (t.parent) {
        const a = pos(t.parent);
        const c = pos(t);
        edge(b, a.x, a.y, c.x, c.y, 200);
      }
      nodes.set(t, node(b, t.key, pos(t).x, pos(t).y, 200));
    }
    let cur = root;
    let found = false;
    while (cur) {
      const at = b.next(900);
      const o = nodes.get(cur)!;
      if (cur.key === ask.target) {
        paint(o, at, th.accentWash);
        glow(o, at, 1200, th.accent);
        say(`${ask.target} = ${cur.key}  —  found`, at, 'ok');
        found = true;
        break;
      }
      glow(o, at, 900, th.warm);
      say(`${ask.target} ${ask.target < cur.key ? '<' : '>'} ${cur.key}  —  go ${ask.target < cur.key ? 'left' : 'right'}`, at, 'warm');
      cur = ask.target < cur.key ? cur.left : cur.right;
    }
    if (!found) say(`Reached an empty spot — ${ask.target} is not in the tree`, b.next(800), 'warm');
    scenes.push(b.done(`Search ${ask.target}`, found ? `${ask.target} is found by following one path from the root.` : `${ask.target} is not in the tree.`));
  }

  // Traversals: the one asked for, or all three depth-first ones when "traversal" is asked without saying which.
  const want: Traversal[] = ask.traversal ? [ask.traversal] : traversalOnly ? ['inorder', 'preorder', 'postorder'] : [];
  for (const how of want) {
    const b = new Board(ctx);
    head(b, `${NAME[how]} traversal`, RULE[how]);
    const say = sayer(b, ctx.H - 160);
    const nodes = new Map<T, SceneObject>();
    for (const t of all) {
      if (t.parent) {
        const a = pos(t.parent);
        const c = pos(t);
        edge(b, a.x, a.y, c.x, c.y, 200);
      }
      nodes.set(t, node(b, t.key, pos(t).x, pos(t).y, 200));
    }
    const seq = order(root, how);
    const s = 48;
    const ox = (ctx.W - (seq.length * (s + 10) - 10)) / 2;
    line(b, 'Visited:', { x: ox - 120, y: ctx.H - 80, w: 110 }, 200, { size: 20, weight: 700, color: th.muted, align: 'right' });
    seq.forEach((t, k) => {
      const at = b.next(900);
      const o = nodes.get(t)!;
      glow(o, at, 900, th.warm);
      paint(o, at + 200, th.accentWash);
      const outBox = b.add(makeObject('rect', { x: ox + k * (s + 10), y: ctx.H - 92, w: s, h: s }, { name: `Visited ${t.key}`, start: at, props: { text: String(t.key) }, style: { fill: th.accentWash, stroke: th.accent, strokeWidth: 2, radius: 8, fontSize: 20, fontWeight: 700, color: th.ink }, anims: [anim('zoomIn', at, 400, { factor: 0.4 }, 'backOut')] }));
      void outBox;
      say(`Visit ${t.key}`, at, k === seq.length - 1 ? 'ok' : 'plain');
    });
    say(`${NAME[how]}: ${list(seq.map((t) => t.key))}`, b.next(800), 'ok');
    scenes.push(b.done(`${NAME[how]}`, `${NAME[how]} traversal visits ${list(seq.map((t) => t.key))}.`));
  }
  const idea = traversalOnly
    ? ['A traversal visits every node exactly once.', `In-order: ${RULE.inorder}`, `Pre-order: ${RULE.preorder}`, `Post-order: ${RULE.postorder}`]
    : ['Every node: smaller keys in its left subtree, larger keys in its right.', 'Insert: compare from the root down, then hang the key on the empty side.', 'Search follows one path from the root.', 'In-order traversal lists the keys sorted.'];
  return [
    titleScene(ctx, ctx.input.title || (traversalOnly ? 'Tree traversal' : 'Binary search tree'), `${traversalOnly ? 'Traversals of' : 'Building'} a binary search tree from ${list(keys)}`),
    bulletScene(ctx, 'The idea', traversalOnly ? 'Tree traversals — the idea' : 'Binary search tree — the idea', idea),
    ...scenes,
    summaryScene(ctx, traversalOnly ? ['In-order gives the keys of a BST in sorted order.', 'Pre-order copies a tree; post-order deletes one safely.', 'Each traversal is O(n).'] : ['Insert and search take O(h) steps — h is the height of the tree.', 'A balanced tree has h about log2 n.', 'In-order traversal gives the keys sorted.']),
  ];
}

// ───────────── Deleting from a binary search tree ─────────────

type DN = { key: number; left: DN | null; right: DN | null };
function insertDN(n: DN | null, k: number): DN {
  if (!n) return { key: k, left: null, right: null };
  if (k < n.key) n.left = insertDN(n.left, k);
  else if (k > n.key) n.right = insertDN(n.right, k);
  return n;
}
/** Removes `k` the textbook way — a leaf goes, one child takes its place, two children: the in-order successor's key moves up. */
function deleteDN(n: DN | null, k: number): DN | null {
  if (!n) return null;
  if (k < n.key) n.left = deleteDN(n.left, k);
  else if (k > n.key) n.right = deleteDN(n.right, k);
  else {
    if (!n.left) return n.right;
    if (!n.right) return n.left;
    let s = n.right;
    while (s.left) s = s.left;
    n.key = s.key;
    n.right = deleteDN(n.right, s.key);
  }
  return n;
}
function shapeDN(root: DN | null) {
  const depth = new Map<number, number>();
  const links: Array<[number, number]> = [];
  const go = (n: DN | null, d: number) => {
    if (!n) return;
    depth.set(n.key, d);
    for (const c of [n.left, n.right]) if (c) (links.push([n.key, c.key]), go(c, d + 1));
  };
  go(root, 0);
  return { depth, links };
}
/** One of each case, in an order where each exists: a leaf, then a node with one child, then one with two. */
function demoDeletes(keys: number[]): number[] {
  let root: DN | null = null;
  for (const k of keys) root = insertDN(root, k);
  const nodes = (n: DN | null): DN[] => (n ? [n, ...nodes(n.left), ...nodes(n.right)] : []);
  const out: number[] = [];
  const leaf = nodes(root).filter((n) => !n.left && !n.right).sort((a, b) => a.key - b.key)[0];
  if (leaf) (out.push(leaf.key), (root = deleteDN(root, leaf.key)));
  const one = nodes(root).find((n) => !!n.left !== !!n.right);
  if (one) (out.push(one.key), (root = deleteDN(root, one.key)));
  const two = root && root.left && root.right ? root : nodes(root).find((n) => n.left && n.right);
  if (two) out.push(two.key);
  return out;
}

function deleteScenes(ctx: BuildContext, keys: number[], dels: number[]): Scene[] {
  if (!dels.length) return [];
  const th = ctx.theme;
  let root: DN | null = null;
  for (const k of keys) root = insertDN(root, k);
  // A key keeps its place left to right (by sorted order); only its level changes.
  const sortedKeys = [...new Set(keys)].sort((a, b) => a - b);
  const xOf = (k: number) => M + ((sortedKeys.indexOf(k) + 0.5) * (ctx.W - M * 2)) / sortedKeys.length;
  const top = 160;
  const lvl = 90;
  const yOf = (d: number) => top + d * lvl;
  const out: Scene[] = [];
  for (const d of dels) {
    const b = new Board(ctx);
    head(b, `Delete ${d}`, 'Find it; then: a leaf just goes · one child takes its place · two children: the in-order successor takes its place.');
    const say = sayer(b, ctx.H - 92);
    const before = shapeDN(root);
    const nodeObj = new Map<number, SceneObject>();
    const drawEdges = (sh: ReturnType<typeof shapeDN>, at: number) => sh.links.map(([p, c]) => edge(b, xOf(p), yOf(sh.depth.get(p)!), xOf(c), yOf(sh.depth.get(c)!), at));
    const oldEdges = drawEdges(before, 200);
    for (const [k, dep] of before.depth) nodeObj.set(k, node(b, k, xOf(k), yOf(dep), 200));
    // Find it.
    const path: DN[] = [];
    let cur = root;
    while (cur && cur.key !== d) {
      path.push(cur);
      cur = d < cur.key ? cur.left : cur.right;
    }
    const at = b.next(900);
    path.forEach((n, i) => glow(nodeObj.get(n.key)!, at + i * 180, 600, th.warm));
    if (!cur) {
      say(`${d} is not in the tree — nothing to delete`, at, 'warm');
      out.push(b.done(`Delete ${d}`, `${d} is not in the tree.`));
      continue;
    }
    glow(nodeObj.get(d)!, at + path.length * 180, 1400, th.warm);
    say(path.length ? `Find ${d}: ${path.map((n) => `${d} ${d < n.key ? '<' : '>'} ${n.key}`).join(', then ')}` : `${d} is the root`, at);
    const parent = path[path.length - 1] ?? null;
    const kids = [cur.left, cur.right].filter((x): x is DN => !!x);
    let how: string;
    if (kids.length === 2) {
      let s = cur.right!;
      const sPath = [s];
      while (s.left) (s = s.left), sPath.push(s);
      const at2 = b.next(1000);
      sPath.forEach((n, i) => glow(nodeObj.get(n.key)!, at2 + i * 200, 800, th.accent));
      say(`${d} has two children: its in-order successor is the smallest key on its right — ${s.key}`, at2, 'warm');
      how = `${s.key} takes ${d}'s place; the old ${s.key} is removed`;
    } else if (kids.length === 1) how = `${d} has one child, ${kids[0]!.key} — ${parent ? `${parent.key} now links straight to ${kids[0]!.key}` : `${kids[0]!.key} becomes the root`}`;
    else how = `${d} is a leaf — just remove it`;
    root = deleteDN(root, d);
    const after = shapeDN(root);
    const at3 = b.next(1300);
    const gone = nodeObj.get(d)!;
    gone.anims.push(anim('fadeOut', at3, 500));
    gone.end = at3 + 500;
    for (const e of oldEdges) e.end = at3;
    for (const [k, dep] of after.depth) {
      const was = before.depth.get(k)!;
      if (dep !== was) slide(nodeObj.get(k)!, at3 + 250, 0, yOf(dep) - yOf(was), 0, 800);
    }
    drawEdges(after, at3 + 1100);
    say(how, at3, 'ok');
    out.push(b.done(`Delete ${d}`, `${how}.`));
  }
  return out;
}

// ───────────── Binary heap ─────────────

function buildHeap(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const max = ask.heapKind === 'max';
  const sorting = ask.algo === 'heapsort';
  const removeAsked = /\b(delete|remove|extract|pop|poll)\b/i.test(textOf(ctx.input));
  const vals = numbersFor(ctx, ask, unsorted, 6, 7);
  const better = (a: number, b: number) => (max ? a > b : a < b);
  const word = max ? 'larger' : 'smaller';
  const n = vals.length;
  const top = 150;
  const lvl = 92;
  const posOf = (i: number) => {
    const d = Math.floor(Math.log2(i + 1));
    const first = 2 ** d - 1;
    const k = i - first;
    const w = ctx.W - M * 2;
    return { x: M + ((k + 0.5) * w) / 2 ** d, y: top + d * lvl };
  };
  const scenes: Scene[] = [];
  const b = new Board(ctx);
  head(b, sorting ? 'Heap sort — build the heap' : `Build a ${max ? 'max' : 'min'}-heap`, `Each parent is ${word} than its children. Add at the next free spot, then swap up while it beats its parent.`);
  const say = sayer(b, ctx.H - 190);
  // The array view under the tree.
  const s = 56;
  const r: Row = row(b, vals.map(() => ''), ctx.H - 110, 200, { s, index: true });
  r.at.forEach((o) => (o.style = { ...o.style, stroke: th.line }));
  const heap: number[] = [];
  const nodeAt: SceneObject[] = [];
  const cellAt: SceneObject[] = [];
  const swapBoth = (i: number, j: number, at: number) => {
    const a = posOf(i);
    const c = posOf(j);
    const ni = nodeAt[i]!;
    const nj = nodeAt[j]!;
    slide(ni, at, c.x - a.x, c.y - a.y, 0, 800);
    slide(nj, at, a.x - c.x, a.y - c.y, 0, 800);
    nodeAt[i] = nj;
    nodeAt[j] = ni;
    const ci = cellAt[i]!;
    const cj = cellAt[j]!;
    const d = r.xs[j]! - r.xs[i]!;
    slide(ci, at, d, 0, -s * 0.7, 800);
    slide(cj, at, -d, 0, s * 0.7, 800);
    cellAt[i] = cj;
    cellAt[j] = ci;
    [heap[i], heap[j]] = [heap[j]!, heap[i]!];
  };
  for (const v of vals) {
    const i = heap.length;
    const at = b.next(900);
    heap.push(v);
    const p = posOf(i);
    if (i > 0) {
      const q = posOf(Math.floor((i - 1) / 2));
      edge(b, q.x, q.y, p.x, p.y, at);
    }
    nodeAt[i] = node(b, v, p.x, p.y, at, true);
    const cell = b.add(makeObject('rect', { x: r.xs[i]!, y: r.y, w: s, h: s }, { name: `Cell ${v}`, start: at, props: { text: String(v) }, style: { fill: th.surface, stroke: th.ink, strokeWidth: 2, radius: 8, fontSize: 22, fontWeight: 700, color: th.ink }, anims: [anim('fadeIn', at, 300)] }));
    cellAt[i] = cell;
    say(`Insert ${v} at index ${i}`, at);
    let k = i;
    while (k > 0) {
      const pa = Math.floor((k - 1) / 2);
      const atc = b.next(900);
      glow(nodeAt[k]!, atc, 900, th.warm);
      glow(nodeAt[pa]!, atc, 900, th.warm);
      if (better(heap[k]!, heap[pa]!)) {
        say(`${heap[k]} ${max ? '>' : '<'} parent ${heap[pa]}  —  swap up`, atc, 'warm');
        swapBoth(k, pa, b.next(900));
        k = pa;
      } else {
        say(`${heap[k]} ${max ? '<=' : '>='} parent ${heap[pa]}  —  stop`, atc, 'ok');
        break;
      }
    }
  }
  say(`${max ? 'Max' : 'Min'}-heap: ${list(heap)}`, b.next(800), 'ok');

  // Removing the top: once, or (heap sort) until one is left — each removed value fills the array from the end.
  const removals = sorting ? n - 1 : removeAsked ? 1 : 0;
  let size = n;
  for (let t = 0; t < removals; t++) {
    const at = b.next(1000);
    const last = size - 1;
    const topV = heap[0]!;
    say(`Remove the top ${topV}: swap it with the last, ${heap[last]}`, at, 'warm');
    swapBoth(0, last, at + 200);
    const at2 = b.next(700);
    // The old top leaves the tree (heap sort: its array cell turns green — sorted).
    nodeAt[last]!.anims.push(anim('fadeOut', at2, 500));
    nodeAt[last]!.end = at2 + 500;
    for (const o of b.objs) if (o.name === 'Edge' && o.start <= at2 && o.end == null && edgeTo(o, posOf(last))) o.end = at2 + 300;
    paint(cellAt[last]!, at2, sorting ? th.accentWash : th.warmWash);
    say(sorting ? `${topV} is in its sorted place (index ${last})` : `${topV} is removed`, at2, 'ok');
    size--;
    let k = 0;
    while (true) {
      const l = 2 * k + 1;
      const rr = 2 * k + 2;
      if (l >= size) break;
      const c = rr < size && better(heap[rr]!, heap[l]!) ? rr : l;
      const atc = b.next(900);
      glow(nodeAt[k]!, atc, 900, th.warm);
      glow(nodeAt[c]!, atc, 900, th.warm);
      if (better(heap[c]!, heap[k]!)) {
        say(`${word === 'larger' ? 'Larger' : 'Smaller'} child ${heap[c]} beats ${heap[k]}  —  swap down`, atc, 'warm');
        swapBoth(k, c, b.next(900));
        k = c;
      } else {
        say(`${heap[k]} beats its children  —  stop`, atc, 'ok');
        break;
      }
    }
  }
  if (sorting) {
    const at = b.next(800);
    paint(cellAt[0]!, at, th.accentWash);
    say(`Sorted: ${list(heap)}`, at, 'ok');
  }
  scenes.push(b.done(sorting ? 'Heap sort' : 'Heap', sorting ? `Heap sort gives ${list(heap)}.` : `The ${max ? 'max' : 'min'}-heap is ${list(heap.slice(0, size))}.`));
  const idea = sorting
    ? [`Build a max-heap: the largest number is at the top.`, 'Swap the top with the last number — it is now in its place.', 'Shrink the heap by one and sift the new top down.', 'Repeat until one number is left.']
    : [`A complete binary tree stored in an array: the children of index i are 2i + 1 and 2i + 2.`, `Every parent is ${word} than its children — the ${max ? 'largest' : 'smallest'} is at the top.`, 'Insert: add at the end, swap up while it beats its parent.', 'Remove the top: move the last to the top, swap down with the better child.'];
  return [
    titleScene(ctx, ctx.input.title || (sorting ? 'Heap sort' : `${max ? 'Max' : 'Min'}-heap`), `${sorting ? 'Heap sort on' : 'A heap from'} ${list(vals)}`),
    bulletScene(ctx, 'The idea', sorting ? 'Heap sort — the idea' : 'Binary heap — the idea', idea),
    ...scenes,
    summaryScene(ctx, sorting ? ['Heap sort is O(n log n) and sorts in place.', 'Building the heap puts the largest on top; each removal places one number.'] : ['Insert and remove-top take O(log n) — one path up or down.', 'Peeking at the top is O(1).', 'Heaps make priority queues.']),
  ];
}

/** Whether a drawn edge ends at this point (to hide the edge to a removed node). */
function edgeTo(o: SceneObject, p: { x: number; y: number }) {
  const ex = o.x + (o.props.x2 ?? 1) * o.w;
  const ey = o.y + (o.props.y2 ?? 0.5) * o.h;
  return Math.abs(ex - p.x) < 2 && Math.abs(ey - p.y) < 2;
}

// ───────────── Registration ─────────────

registerTemplate({
  id: 'bst',
  name: 'Binary search tree',
  category: 'programming',
  description: 'A binary search tree built key by key (each comparison on the way down shown), searched, and traversed in-order, pre-order, post-order or level-order.',
  keywords: ['binary search tree', 'bst', 'tree traversal', 'inorder', 'preorder', 'postorder', 'level order', 'binary tree'],
  strong: ['binary search tree', 'bst', 'inorder', 'preorder', 'postorder', 'tree traversal'],
  fields: [{ key: 'values', label: 'Keys', kind: 'list', hint: '50, 30, 70, 20, 40, 60, 80' }],
  match: (a, i) => (['bst', 'traversal'].includes(algoOf(textOf(i)) ?? '') ? 20 : keywordScore(a, i.title, ['binary search tree', 'bst', 'tree traversal'])),
  build: buildBst,
});

registerTemplate({
  id: 'heap',
  name: 'Heap and heap sort',
  category: 'programming',
  description: 'A max- or min-heap built by inserting with sift-up, the top removed with sift-down, and heap sort — tree and array side by side.',
  keywords: ['heap', 'max heap', 'min heap', 'heap sort', 'heapify', 'priority queue'],
  strong: ['max heap', 'min heap', 'heap sort', 'heapify', 'binary heap', 'priority queue'],
  fields: [{ key: 'values', label: 'Numbers', kind: 'list', hint: '10, 50, 30, 40, 20' }],
  match: (a, i) => (['heap', 'heapsort'].includes(algoOf(textOf(i)) ?? '') ? 20 : keywordScore(a, i.title, ['heap sort', 'max heap', 'min heap', 'binary heap'])),
  build: buildHeap,
});
