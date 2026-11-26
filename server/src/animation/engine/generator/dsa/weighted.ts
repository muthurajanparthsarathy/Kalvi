/**
 * Weighted and directed graphs from a short sentence, step by step: Dijkstra's shortest paths (take the closest node not
 * yet final, then try to shorten the way to each neighbour — the distance table updating beside the graph), minimum
 * spanning trees by Kruskal (edges cheapest first, skipping any that would close a cycle) or Prim (grow from a start by
 * the cheapest edge leaving the tree), and topological sort by Kahn's algorithm (in-degrees counting down, a queue of
 * the nodes nothing waits for). The algorithms run on the edges given — or a textbook graph when none are.
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene, SceneObject } from '../../types.js';
import { keywordScore } from '../analyze.js';
import { bulletScene, M, summaryScene, titleScene } from '../compose.js';
import { registerTemplate, type BuildContext } from '../registry.js';
import { askOf } from './arrays.js';
import { algoOf, sampleDag, sampleWeighted, type DsaAsk } from './read.js';
import { Board, glow, label, line, paint, title } from './stage.js';

const R = 26;
const textOf = (i: { title: string; topic: string; script?: string | null }) => [i.title, i.topic, i.script ?? ''].join('\n');
const fmt = (n: number) => (n === Infinity ? 'inf' : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

type Edge = { a: string; b: string; w: number };
type G = { names: string[]; edges: Edge[]; directed: boolean; weighted: boolean };
type P = { x: number; y: number };

const byName = (a: string, b: string) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? Number(a) - Number(b) : a.localeCompare(b));

function graphOf(ctx: BuildContext, ask: DsaAsk, kind: 'weighted' | 'dag'): G {
  let raw: Array<[string, string, number | null]>;
  if (ask.edges.length) {
    raw = ask.edges.map(([a, b], i) => [a, b, ask.weights[i] ?? null]);
    if (kind === 'weighted' && raw.every(([, , w]) => w == null)) ctx.note('No weights were written, so every edge weighs 1.');
  } else {
    raw = kind === 'dag' ? sampleDag(ask.count ?? 6).map(([a, b]) => [a, b, null]) : sampleWeighted(ask.count ?? 6);
    ctx.note(`No edges were given, so this ${kind === 'dag' ? 'graph' : 'weighted graph'} is used: ${raw.map(([a, b, w]) => `${a}${kind === 'dag' ? '->' : '-'}${b}${w != null ? ` ${w}` : ''}`).join(', ')}.`);
  }
  const directed = kind === 'dag' || ask.directed;
  const seen = new Set<string>();
  const edges: Edge[] = [];
  for (const [a, b, w] of raw) {
    const key = directed ? `${a}>${b}` : [a, b].sort().join('|');
    if (a === b || seen.has(key)) continue;
    seen.add(key);
    edges.push({ a, b, w: w ?? 1 });
  }
  const names = [...new Set(edges.flatMap((e) => [e.a, e.b]))].sort(byName).slice(0, 10);
  return { names, edges: edges.filter((e) => names.includes(e.a) && names.includes(e.b)).slice(0, 18), directed, weighted: kind === 'weighted' };
}

/**
 * Where the nodes go: in layers — hops from `start`, or for a DAG the longest chain of edges into each node — spread
 * evenly across `width`, each layer ordered by its neighbours above (fewer crossings).
 */
function layout(ctx: BuildContext, g: G, start: string, width: number, top = 160): Map<string, P> {
  const level = new Map<string, number>();
  const undirected = new Map(g.names.map((n) => [n, [] as string[]]));
  for (const e of g.edges) (undirected.get(e.a)!.push(e.b), undirected.get(e.b)!.push(e.a));
  if (g.directed) {
    // Longest path from the sources (Kahn order); anything on a cycle goes one below its deepest parent seen.
    const indeg = new Map(g.names.map((n) => [n, 0]));
    for (const e of g.edges) indeg.set(e.b, indeg.get(e.b)! + 1);
    const q = g.names.filter((n) => !indeg.get(n));
    for (const n of q) level.set(n, 0);
    while (q.length) {
      const u = q.shift()!;
      for (const e of g.edges.filter((x) => x.a === u)) {
        level.set(e.b, Math.max(level.get(e.b) ?? 0, level.get(u)! + 1));
        indeg.set(e.b, indeg.get(e.b)! - 1);
        if (!indeg.get(e.b)) q.push(e.b);
      }
    }
  }
  if (!g.directed || level.size < g.names.length) {
    const q = [start];
    if (!level.has(start)) level.set(start, 0);
    while (q.length) {
      const u = q.shift()!;
      for (const v of undirected.get(u)!) if (!level.has(v)) (level.set(v, level.get(u)! + 1), q.push(v));
    }
    for (const n of g.names) if (!level.has(n)) level.set(n, Math.max(...level.values()) + 1);
  }
  const depth = Math.max(...level.values());
  const lvl = Math.min(118, Math.floor((ctx.H - top - 240) / Math.max(1, depth)));
  const layers: string[][] = [];
  for (const n of g.names) (layers[level.get(n)!] ??= []).push(n);
  const pos = new Map<string, P>();
  layers.forEach((ns, d) => {
    if (!ns) return;
    if (d > 0) {
      const xOf = (n: string) => {
        const up = undirected.get(n)!.filter((v) => pos.has(v));
        return up.length ? up.reduce((s, v) => s + pos.get(v)!.x, 0) / up.length : Infinity;
      };
      ns.sort((a, b) => xOf(a) - xOf(b) || byName(a, b));
    }
    ns.forEach((n, i) => pos.set(n, { x: M + 20 + ((i + 0.5) * width) / ns.length, y: top + d * lvl }));
  });
  return pos;
}

/** A line or arrow between two node centres (an arrow stops at the circle's edge); a weight sits on it. */
function link(g: G, p: P, q: P, at: number, color: string, width: number, text?: string, end: number | null = null): SceneObject {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const cut = g.directed ? R + 3 : 0;
  const a = { x: p.x + (dx / d) * cut, y: p.y + (dy / d) * cut };
  const c = { x: q.x - (dx / d) * cut, y: q.y - (dy / d) * cut };
  const x = Math.min(a.x, c.x);
  const y = Math.min(a.y, c.y);
  const w = Math.max(2, Math.abs(c.x - a.x));
  const h = Math.max(2, Math.abs(c.y - a.y));
  return makeObject(g.directed ? 'arrow' : 'line', { x, y, w, h }, {
    name: 'Edge',
    start: at,
    end,
    props: { x1: (a.x - x) / w, y1: (a.y - y) / h, x2: (c.x - x) / w, y2: (c.y - y) / h, ...(g.directed ? { headEnd: true } : {}), ...(text ? { text } : {}) },
    style: { stroke: color, strokeWidth: width, fontSize: 24 },
    anims: [anim(end != null || width > 3 ? 'draw' : 'fadeIn', at, end != null || width > 3 ? 450 : 300)],
  });
}

/** The graph: edges (with weights), then the nodes over them. Returns the nodes, and how to draw over an edge. */
function drawGraph(b: Board, g: G, pos: Map<string, P>) {
  const th = b.ctx.theme;
  for (const e of g.edges) b.add(link(g, pos.get(e.a)!, pos.get(e.b)!, 200, th.line, 2, g.weighted ? String(e.w) : undefined));
  const node = new Map<string, SceneObject>();
  for (const n of g.names) {
    const p = pos.get(n)!;
    node.set(n, b.add(makeObject('ellipse', { x: p.x - R, y: p.y - R, w: R * 2, h: R * 2 }, { name: `Node ${n}`, start: 200, props: { text: n }, style: { fill: th.surface, stroke: th.ink, strokeWidth: 2, fontSize: 21, fontWeight: 700, color: th.ink }, anims: [anim('fadeIn', 200, 300)] })));
  }
  /** Over an edge, under the nodes: a coloured copy, for a while (`end`) or for good. */
  const over = (a: string, c: string, at: number, color: string, width = 5, end: number | null = null) => {
    const o = link(g, pos.get(a)!, pos.get(c)!, at, color, width, undefined, end);
    const i = b.objs.findIndex((x) => x.name.startsWith('Node '));
    b.objs.splice(i < 0 ? b.objs.length : i, 0, o);
    return o;
  };
  return { node, over };
}

function sayer(b: Board, y: number) {
  let last: SceneObject | null = null;
  return (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
    if (last) last.end = at;
    last = label(b, text, y, at, null, tone);
  };
}
function head(b: Board, name: string, sub: string) {
  title(b, name);
  line(b, sub, { x: M, y: 86, w: b.ctx.W - M * 2 }, 200, { size: 20, color: b.ctx.theme.muted });
}
/** A small rounded tag with text (a table cell, an edge in a list, a queue item). */
function tag(b: Board, text: string, x: number, y: number, w: number, h: number, at: number, fill: string, stroke: string, end: number | null = null, size = 18) {
  const th = b.ctx.theme;
  return b.add(makeObject('rect', { x, y, w, h }, { name: `Tag ${text}`, start: at, end, props: { text }, style: { fill, stroke, strokeWidth: 2, radius: 8, fontSize: size, fontWeight: 700, color: th.ink }, anims: [anim('fadeIn', at, 300)] }));
}

// ───────────── Dijkstra ─────────────

function buildDijkstra(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const g = graphOf(ctx, ask, 'weighted');
  const start = ask.start && g.names.includes(ask.start) ? ask.start : g.names[0]!;
  const adj = new Map(g.names.map((n) => [n, [] as Array<{ to: string; w: number }>]));
  for (const e of g.edges) {
    adj.get(e.a)!.push({ to: e.b, w: e.w });
    if (!g.directed) adj.get(e.b)!.push({ to: e.a, w: e.w });
  }
  for (const v of adj.values()) v.sort((x, y) => byName(x.to, y.to));
  if (g.edges.some((e) => e.w < 0)) ctx.note('Dijkstra needs edges that are not negative — a negative weight can give wrong answers.');
  const b = new Board(ctx);
  head(b, `Dijkstra: shortest paths from ${start}`, 'Take the closest node not yet final; through it, try to shorten the way to each neighbour.');
  const pos = layout(ctx, g, start, ctx.W * 0.58 - M);
  const { node, over } = drawGraph(b, g, pos);
  // The table: node · distance · via.
  const tx = ctx.W * 0.66;
  const cw = [70, 120, 80];
  const rowY = (i: number) => 196 + i * 44;
  ['Node', 'Distance', 'Via'].forEach((h, k) => line(b, h, { x: tx + cw.slice(0, k).reduce((s, x) => s + x, 0), y: 152, w: cw[k]! }, 200, { size: 18, weight: 700, color: th.muted, align: 'center' }));
  const dist = new Map(g.names.map((n) => [n, n === start ? 0 : Infinity]));
  const prev = new Map<string, string>();
  const cells = new Map<string, { d: SceneObject; v: SceneObject }>();
  const cell = (n: string, at: number, warm: boolean) => {
    const i = g.names.indexOf(n);
    const old = cells.get(n);
    if (old) (old.d.end = at), (old.v.end = at);
    const fill = warm ? th.warmWash : th.surface;
    const stroke = warm ? th.warm : th.line;
    cells.set(n, { d: tag(b, fmt(dist.get(n)!), tx + cw[0]! + 6, rowY(i), cw[1]! - 12, 36, at, fill, stroke), v: tag(b, prev.get(n) ?? '-', tx + cw[0]! + cw[1]! + 6, rowY(i), cw[2]! - 12, 36, at, fill, stroke) });
  };
  const rowName = new Map<string, SceneObject>();
  g.names.forEach((n, i) => {
    rowName.set(n, tag(b, n, tx + 6, rowY(i), cw[0]! - 12, 36, 200, th.surface, th.ink));
    cell(n, 200, false);
  });
  const say = sayer(b, ctx.H - 96);
  const done = new Set<string>();
  const at0 = b.next(900);
  paint(node.get(start)!, at0, th.warmWash);
  say(`Start: distance(${start}) = 0; every other node = inf (not reached yet)`, at0);
  for (;;) {
    let u: string | null = null;
    for (const n of g.names) if (!done.has(n) && dist.get(n)! < Infinity && (u == null || dist.get(n)! < dist.get(u)!)) u = n;
    if (!u) break;
    const at = b.next(900);
    done.add(u);
    paint(node.get(u)!, at, th.accentWash);
    glow(node.get(u)!, at, 1000, th.accent);
    paint(rowName.get(u)!, at, th.accentWash);
    say(`Take ${u}: the closest node not yet final (distance ${fmt(dist.get(u)!)}) — it is now final`, at, 'ok');
    for (const { to: v, w } of adj.get(u)!) {
      if (done.has(v)) continue;
      const atv = b.next(1000);
      over(u, v, atv, th.warm, 5, atv + 1300);
      glow(node.get(v)!, atv, 1100, th.warm);
      const nd = dist.get(u)! + w;
      if (nd < dist.get(v)!) {
        say(`${v}: ${fmt(dist.get(u)!)} + ${w} = ${fmt(nd)} — shorter than ${fmt(dist.get(v)!)}, so update`, atv, 'warm');
        dist.set(v, nd);
        prev.set(v, u);
        cell(v, atv + 250, true);
      } else say(`${v}: ${fmt(dist.get(u)!)} + ${w} = ${fmt(nd)} — not shorter than ${fmt(dist.get(v)!)}, keep it`, atv);
    }
  }
  const atEnd = b.next(900);
  for (const [v, u] of prev) over(u, v, atEnd, th.accent, 5);
  const reached = g.names.filter((n) => dist.get(n)! < Infinity);
  say(`Shortest distances from ${start}: ${reached.map((n) => `${n} ${fmt(dist.get(n)!)}`).join(', ')}`, atEnd, 'ok');
  const missing = g.names.filter((n) => dist.get(n) === Infinity);
  if (missing.length) ctx.note(`${missing.join(', ')} can't be reached from ${start}.`);
  const pathTo = (n: string) => {
    const p = [n];
    while (prev.get(p[0]!)) p.unshift(prev.get(p[0]!)!);
    return p.join(' -> ');
  };
  return [
    titleScene(ctx, ctx.input.title || "Dijkstra's algorithm", `Shortest paths from ${start} on ${g.edges.map((e) => `${e.a}-${e.b} ${e.w}`).join(', ')}`),
    bulletScene(ctx, 'The idea', "Dijkstra's algorithm — the idea", ['Every node starts at distance inf; the start at 0.', 'Take the node with the smallest distance that is not yet final — it is now final.', 'For each neighbour: is the way through it shorter? Then update its distance.', 'Repeat until every reachable node is final. (Weights must not be negative.)']),
    b.done('Shortest paths', `From ${start}: ${reached.map((n) => `${n} ${fmt(dist.get(n)!)}`).join(', ')}.`),
    bulletScene(ctx, 'Paths', `Shortest paths from ${start}`, reached.filter((n) => n !== start).slice(0, 6).map((n) => `${pathTo(n)}: ${fmt(dist.get(n)!)}`)),
    summaryScene(ctx, ['Dijkstra finalises the closest node each round.', 'Relaxing an edge: dist(v) = min(dist(v), dist(u) + w).', 'With a priority queue it takes O((V + E) log V).']),
  ];
}

// ───────────── Minimum spanning tree ─────────────

function buildMst(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const g = graphOf(ctx, ask, 'weighted');
  if (g.directed) g.directed = false;
  const prim = ask.mstKind === 'prim';
  const start = ask.start && g.names.includes(ask.start) ? ask.start : g.names[0]!;
  const b = new Board(ctx);
  head(b, prim ? `Prim's algorithm from ${start}` : "Kruskal's algorithm", prim ? 'Grow one tree: always add the cheapest edge that leaves it to a new node.' : 'Take the edges cheapest first; add one unless it would close a cycle.');
  const pos = layout(ctx, g, start, ctx.W * 0.58 - M);
  const { node, over } = drawGraph(b, g, pos);
  const say = sayer(b, ctx.H - 96);
  const chosen: Edge[] = [];
  let total = 0;
  const need = g.names.length - 1;
  const ename = (e: Edge) => `${e.a}-${e.b} (${e.w})`;
  if (!prim) {
    // The edges, cheapest first, as a list at the right.
    const sorted = [...g.edges].sort((x, y) => x.w - y.w || byName(x.a, y.a) || byName(x.b, y.b));
    const tx = ctx.W * 0.68;
    line(b, 'Edges, cheapest first', { x: tx, y: 150, w: ctx.W - M - tx }, 200, { size: 18, weight: 700, color: th.muted });
    const rowH = Math.min(40, Math.floor((ctx.H - 330) / sorted.length));
    const rows = sorted.map((e, i) => tag(b, `${e.a}-${e.b}   ${e.w}`, tx, 184 + i * rowH, 150, rowH - 6, 200, th.surface, th.line, null, Math.min(18, rowH - 14)));
    const parent = new Map(g.names.map((n) => [n, n]));
    const find = (x: string): string => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
    for (let i = 0; i < sorted.length && chosen.length < need; i++) {
      const e = sorted[i]!;
      const at = b.next(1000);
      glow(rows[i]!, at, 1000, th.warm);
      over(e.a, e.b, at, th.warm, 5, at + 1200);
      if (find(e.a) !== find(e.b)) {
        parent.set(find(e.a), find(e.b));
        chosen.push(e);
        total += e.w;
        over(e.a, e.b, at + 250, th.accent, 6);
        paint(rows[i]!, at + 250, th.accentWash);
        paint(node.get(e.a)!, at + 250, th.accentWash);
        paint(node.get(e.b)!, at + 250, th.accentWash);
        say(`${ename(e)}: joins two separate parts — add it (cost so far ${total})`, at, 'ok');
      } else {
        rows[i]!.anims.push(anim('transform', at + 250, 400, { to: { opacity: 0.35 } }));
        say(`${ename(e)}: ${e.a} and ${e.b} are already connected — skip, it would close a cycle`, at, 'warm');
      }
    }
  } else {
    const inTree = new Set([start]);
    const at0 = b.next(800);
    paint(node.get(start)!, at0, th.accentWash);
    say(`Start the tree at ${start}`, at0, 'ok');
    while (inTree.size < g.names.length) {
      const out = g.edges.filter((e) => inTree.has(e.a) !== inTree.has(e.b)).sort((x, y) => x.w - y.w || byName(x.a, y.a) || byName(x.b, y.b));
      if (!out.length) break;
      const at = b.next(1000);
      for (const e of out) over(e.a, e.b, at, th.warm, 4, at + 1400);
      say(`Edges leaving the tree: ${out.slice(0, 5).map((e) => `${e.a}-${e.b} ${e.w}`).join(', ')}${out.length > 5 ? ' …' : ''}`, at, 'warm');
      const e = out[0]!;
      const fresh = inTree.has(e.a) ? e.b : e.a;
      const at2 = b.next(900);
      inTree.add(fresh);
      chosen.push(e);
      total += e.w;
      over(e.a, e.b, at2, th.accent, 6);
      paint(node.get(fresh)!, at2, th.accentWash);
      glow(node.get(fresh)!, at2, 900, th.accent);
      say(`Cheapest is ${ename(e)} — add ${fresh} (cost so far ${total})`, at2, 'ok');
    }
  }
  const atEnd = b.next(900);
  const whole = chosen.length === need;
  say(whole ? `Minimum spanning tree: ${chosen.length} edges, total cost ${total}` : `The graph is not connected — this is the cheapest forest (cost ${total})`, atEnd, whole ? 'ok' : 'warm');
  return [
    titleScene(ctx, ctx.input.title || (prim ? "Prim's algorithm" : "Kruskal's algorithm"), `Minimum spanning tree of ${g.edges.map((e) => `${e.a}-${e.b} ${e.w}`).join(', ')}`),
    bulletScene(
      ctx,
      'The idea',
      `${prim ? "Prim's" : "Kruskal's"} algorithm — the idea`,
      prim
        ? ['A spanning tree joins every node with no cycle: V − 1 edges.', 'Start the tree at one node.', 'Look at every edge that leaves the tree; add the cheapest one and its new node.', 'Repeat until every node is in the tree.']
        : ['A spanning tree joins every node with no cycle: V − 1 edges.', 'Sort the edges by weight, cheapest first.', 'Add an edge if it joins two separate parts; skip it if it would close a cycle.', 'Stop once V − 1 edges are added.'],
    ),
    b.done('Building the tree', `Chosen: ${chosen.map(ename).join(', ')} — total ${total}.`),
    summaryScene(ctx, [`Minimum spanning tree cost: ${total}.`, prim ? "Prim's grows one tree from a start node — O(E log V) with a heap." : "Kruskal's sorts the edges and uses union–find to spot cycles — O(E log E).", 'Both always pick a cheapest safe edge (a greedy algorithm).']),
  ];
}

// ───────────── Topological sort (Kahn) ─────────────

function buildTopo(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const g = graphOf(ctx, ask, 'dag');
  const b = new Board(ctx);
  head(b, 'Topological sort (Kahn)', 'An order where every arrow points forward: take the nodes nothing is waiting on, one by one.');
  const sources = g.names.filter((n) => !g.edges.some((e) => e.b === n));
  const pos = layout(ctx, g, sources[0] ?? g.names[0]!, ctx.W * 0.58 - M);
  const { node, over } = drawGraph(b, g, pos);
  const say = sayer(b, ctx.H - 170);
  const indeg = new Map(g.names.map((n) => [n, g.edges.filter((e) => e.b === n).length]));
  // In-degree badges beside the nodes.
  const badges = new Map<string, SceneObject>();
  const badge = (n: string, at: number, warm: boolean) => {
    const old = badges.get(n);
    if (old) old.end = at;
    const p = pos.get(n)!;
    badges.set(n, tag(b, `in ${indeg.get(n)}`, p.x + R - 2, p.y - R - 26, 52, 26, at, warm ? th.warmWash : th.surface, warm ? th.warm : th.line, null, 14));
  };
  // The queue (right) and the order (bottom).
  const qx = ctx.W * 0.68;
  line(b, 'Queue (in-degree 0)', { x: qx, y: 150, w: ctx.W - M - qx }, 200, { size: 18, weight: 700, color: th.muted });
  line(b, 'Order:', { x: M, y: ctx.H - 78, w: 90 }, 200, { size: 20, weight: 700, color: th.muted });
  const queue: Array<{ n: string; o: SceneObject }> = [];
  const qs = 48;
  const enqueue = (n: string, at: number) => queue.push({ n, o: tag(b, n, qx + queue.length * (qs + 8), 184, qs, qs, at, th.warmWash, th.warm) });
  const order: string[] = [];
  const at0 = b.next(900);
  for (const n of g.names) badge(n, at0, false);
  say('Count the arrows coming into each node: its in-degree', at0);
  const at1 = b.next(900);
  for (const n of g.names.filter((x) => !indeg.get(x))) enqueue(n, at1);
  say(`${queue.map((q) => q.n).join(', ')} ${queue.length === 1 ? 'has' : 'have'} in-degree 0 — nothing comes before ${queue.length === 1 ? 'it' : 'them'}: queue`, at1, 'warm');
  while (queue.length) {
    const at = b.next(900);
    const { n: u, o } = queue.shift()!;
    o.anims.push(anim('fadeOut', at, 400));
    o.end = at + 400;
    queue.forEach((q) => q.o.anims.push(anim('movePath', at + 150, 500, { points: [{ x: -(qs + 8), y: 0 }] }, 'easeInOut')));
    paint(node.get(u)!, at, th.accentWash);
    glow(node.get(u)!, at, 1000, th.accent);
    tag(b, u, M + 100 + order.length * (qs + 8), ctx.H - 90, qs, qs, at, th.accentWash, th.accent);
    order.push(u);
    say(`Take ${u} — it goes next in the order`, at, 'ok');
    for (const e of g.edges.filter((x) => x.a === u).sort((x, y) => byName(x.b, y.b))) {
      const atv = b.next(900);
      over(e.a, e.b, atv, th.warm, 4, atv + 1100);
      const before = indeg.get(e.b)!;
      indeg.set(e.b, before - 1);
      badge(e.b, atv, true);
      if (before - 1 === 0) {
        enqueue(e.b, atv + 200);
        say(`${e.b}: in-degree ${before} -> 0 — free now, add it to the queue`, atv, 'warm');
      } else say(`${e.b}: in-degree ${before} -> ${before - 1}`, atv);
    }
  }
  const atEnd = b.next(900);
  const cycle = order.length < g.names.length;
  say(cycle ? `${g.names.filter((n) => !order.includes(n)).join(', ')} never reach in-degree 0 — there is a cycle, so no topological order` : `Topological order: ${order.join(', ')}`, atEnd, cycle ? 'warm' : 'ok');
  return [
    titleScene(ctx, ctx.input.title || 'Topological sort', `An order for ${g.edges.map((e) => `${e.a}->${e.b}`).join(', ')}`),
    bulletScene(ctx, 'The idea', 'Topological sort — the idea', ['For a directed graph without cycles (tasks and what they need first).', 'In-degree: how many arrows come into a node.', 'Queue every node with in-degree 0; take one, add it to the order.', 'Remove its arrows: a neighbour that drops to 0 joins the queue.']),
    b.done('Kahn’s algorithm', cycle ? 'The graph has a cycle, so it has no topological order.' : `Topological order: ${order.join(', ')}.`),
    summaryScene(ctx, [cycle ? 'A cycle means no order exists.' : `One order: ${order.join(' -> ')}.`, 'Every arrow points from earlier to later in the order.', "Kahn's algorithm is O(V + E)."]),
  ];
}

// ───────────── Registration ─────────────

const reg = (id: string, name: string, description: string, keywords: string[], strong: string[], algos: string[], build: (ctx: BuildContext) => Scene[], hint: string) =>
  registerTemplate({ id, name, category: 'programming', description, keywords, strong, fields: [{ key: 'edges', label: 'Edges', kind: 'text', hint }], match: (a, i) => (algos.includes(algoOf(textOf(i)) ?? '') ? 20 : keywordScore(a, i.title, keywords)), build });

reg('dijkstra', "Dijkstra's shortest paths", 'Shortest paths from a start node on a weighted graph, step by step: the closest node made final, each edge relaxed, the distance table updating.', ['dijkstra', 'shortest path', 'shortest paths', 'single source shortest path'], ['dijkstra', 'shortest path'], ['dijkstra'], buildDijkstra, 'A-B 4, A-C 2, B-C 1, B-D 5');
reg('mst', 'Minimum spanning tree', "Kruskal's (edges cheapest first, cycles skipped) or Prim's (grow from a start by the cheapest edge out) on a weighted graph, step by step.", ['minimum spanning tree', 'spanning tree', 'mst', 'kruskal', 'prim'], ['minimum spanning tree', 'kruskal', 'prim', 'mst'], ['mst'], buildMst, 'A-B 4, A-C 2, B-C 1, B-D 5');
reg('topological-sort', 'Topological sort', "Kahn's algorithm on a directed graph: in-degrees counting down, a queue of the free nodes, the order filling in — or the cycle that stops it.", ['topological sort', 'topological order', 'topological sorting', 'kahn', 'dag'], ['topological sort', 'topological order', 'kahn'], ['topo'], buildTopo, 'A->C, B->C, B->D, C->E');
