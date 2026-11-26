/**
 * Graph search from a short sentence — "BFS from A on A-B, A-C, B-D", "Explain DFS with 6 nodes": the graph drawn in
 * layers from the start, then every step — taking a node off the queue (BFS) or going deeper / backing up (DFS), each
 * neighbour checked, new ones marked — with the queue or stack and the visit order filling in below.
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene, SceneObject } from '../../types.js';
import { keywordScore } from '../analyze.js';
import { bulletScene, M, summaryScene, titleScene } from '../compose.js';
import { registerTemplate, type BuildContext } from '../registry.js';
import { askOf } from './arrays.js';
import { algoOf, sampleGraph } from './read.js';
import { Board, glow, label, line, paint, slide, title } from './stage.js';

const textOf = (i: { title: string; topic: string; script?: string | null }) => [i.title, i.topic, i.script ?? ''].join('\n');
const R = 28;

function buildGraph(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const bfs = ask.algo !== 'dfs';
  let edges = ask.edges.length ? ask.edges : sampleGraph(ask.count ?? 6);
  if (!ask.edges.length) ctx.note(`No edges were given, so this graph is used: ${edges.map(([a, b]) => `${a}-${b}`).join(', ')}.`);
  edges = edges.filter(([a, b]) => a !== b).slice(0, 14);
  const names = [...new Set(edges.flat())].sort((a, b) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? Number(a) - Number(b) : a.localeCompare(b)));
  const adj = new Map(names.map((n) => [n, [] as string[]]));
  for (const [a, b] of edges) {
    if (!adj.get(a)!.includes(b)) adj.get(a)!.push(b);
    if (!adj.get(b)!.includes(a)) adj.get(b)!.push(a);
  }
  for (const v of adj.values()) v.sort((a, b) => names.indexOf(a) - names.indexOf(b));
  const start = ask.start && adj.has(ask.start) ? ask.start : names[0]!;

  // Layers by distance from the start (unreached nodes in a last layer), spread evenly — reads top to bottom.
  const dist = new Map<string, number>([[start, 0]]);
  const q = [start];
  while (q.length) {
    const u = q.shift()!;
    for (const v of adj.get(u)!) if (!dist.has(v)) (dist.set(v, dist.get(u)! + 1), q.push(v));
  }
  const far = Math.max(0, ...dist.values()) + 1;
  for (const n of names) if (!dist.has(n)) dist.set(n, far);
  const layers = new Map<number, string[]>();
  for (const n of names) layers.set(dist.get(n)!, [...(layers.get(dist.get(n)!) ?? []), n]);
  const depth = Math.max(...layers.keys());
  const top = 150;
  const lvl = Math.min(110, Math.floor((ctx.H - top - 250) / Math.max(1, depth)));
  // The graph sits in the left two thirds; the queue / stack and the visit order on the right and below.
  const gw = ctx.W * 0.62 - M;
  const pos = new Map<string, { x: number; y: number }>();
  for (const [d, ns] of layers) ns.forEach((n, i) => pos.set(n, { x: M + ((i + 0.5) * gw) / ns.length, y: top + d * lvl }));

  const b = new Board(ctx);
  title(b, `${bfs ? 'Breadth-first' : 'Depth-first'} search from ${start}`);
  line(b, bfs ? 'Visit the start, then all its neighbours, then theirs — a queue keeps the order.' : 'Go as deep as you can along one path, then back up — a stack (or recursion) keeps the way back.', { x: M, y: 86, w: ctx.W - M * 2 }, 200, { size: 20, color: th.muted });
  // Edges first (drawn under the nodes).
  const edgeObj = new Map<string, SceneObject>();
  const key = (a: string, c: string) => [a, c].sort().join('|');
  const lineObj = (a: string, c: string, at: number, color: string, w: number, fresh: boolean) => {
    const p = pos.get(a)!;
    const r = pos.get(c)!;
    const x = Math.min(p.x, r.x);
    const y = Math.min(p.y, r.y);
    const ww = Math.max(2, Math.abs(r.x - p.x));
    const hh = Math.max(2, Math.abs(r.y - p.y));
    const o = makeObject('line', { x, y, w: ww, h: hh }, { name: 'Edge', start: at, props: { x1: (p.x - x) / ww, y1: (p.y - y) / hh, x2: (r.x - x) / ww, y2: (r.y - y) / hh }, style: { stroke: color, strokeWidth: w }, anims: [anim(fresh ? 'draw' : 'fadeIn', at, fresh ? 500 : 300)] });
    b.objs.unshift(o);
    return o;
  };
  for (const [a, c] of edges) edgeObj.set(key(a, c), lineObj(a, c, 200, th.line, 2, false));
  const nodeObj = new Map<string, SceneObject>();
  for (const n of names) {
    const p = pos.get(n)!;
    nodeObj.set(n, b.add(makeObject('ellipse', { x: p.x - R, y: p.y - R, w: R * 2, h: R * 2 }, { name: `Node ${n}`, start: 200, props: { text: n }, style: { fill: th.surface, stroke: th.ink, strokeWidth: 2, fontSize: 22, fontWeight: 700, color: th.ink }, anims: [anim('fadeIn', 200, 300)] })));
  }

  // The queue (BFS) or stack (DFS) at the right; the visit order at the bottom.
  const px = ctx.W * 0.66;
  const pw = ctx.W - M - px;
  line(b, bfs ? 'Queue (front -> rear)' : 'Stack (top ↑)', { x: px, y: 150, w: pw }, 200, { size: 20, weight: 700, color: th.muted });
  const cs = 52;
  const visitY = ctx.H - 84;
  line(b, 'Visited:', { x: M, y: visitY + 10, w: 110 }, 200, { size: 20, weight: 700, color: th.muted });
  let label_: SceneObject | null = null;
  const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
    if (label_) label_.end = at;
    label_ = label(b, text, visitY - 76, at, null, tone);
  };
  // Panel items: BFS a row (front at the left), DFS a column (top at the top).
  const panel: Array<{ o: SceneObject; n: string }> = [];
  const slotPos = (i: number) => (bfs ? { x: px + i * (cs + 8), y: 190 } : { x: px, y: 190 + i * (cs + 8) });
  const push = (n: string, at: number) => {
    const p = slotPos(panel.length);
    const o = b.add(makeObject('rect', { x: p.x, y: p.y, w: cs, h: cs }, { name: `${bfs ? 'Queue' : 'Stack'} ${n}`, start: at, props: { text: n }, style: { fill: th.warmWash, stroke: th.warm, strokeWidth: 2, radius: 8, fontSize: 20, fontWeight: 700, color: th.ink }, anims: [anim('zoomIn', at, 400, { factor: 0.4 }, 'backOut')] }));
    panel.push({ o, n });
  };
  const popFront = (at: number) => {
    const it = panel.shift()!;
    slide(it.o, at, -60, 0, 0, 500);
    it.o.anims.push(anim('fadeOut', at, 500));
    it.o.end = at + 500;
    panel.forEach((x) => slide(x.o, at + 200, -(cs + 8), 0, 0, 500));
    return it.n;
  };
  const popTop = (at: number) => {
    const it = panel.pop()!;
    it.o.anims.push(anim('fadeOut', at, 400));
    it.o.end = at + 400;
    return it.n;
  };
  let vk = 0;
  const visitOut = (n: string, at: number) => {
    b.add(makeObject('rect', { x: M + 120 + vk * (cs + 8), y: visitY, w: cs, h: cs }, { name: `Visited ${n}`, start: at, props: { text: n }, style: { fill: th.accentWash, stroke: th.accent, strokeWidth: 2, radius: 8, fontSize: 20, fontWeight: 700, color: th.ink }, anims: [anim('zoomIn', at, 400, { factor: 0.4 }, 'backOut')] }));
    vk++;
  };
  const seen = new Set<string>();
  const orderOut: string[] = [];
  if (bfs) {
    const at0 = b.next(900);
    seen.add(start);
    paint(nodeObj.get(start)!, at0, th.warmWash);
    push(start, at0);
    say(`Start at ${start}: mark it seen and enqueue it`, at0);
    while (panel.length) {
      const at = b.next(900);
      const u = popFront(at);
      glow(nodeObj.get(u)!, at, 1100, th.accent);
      paint(nodeObj.get(u)!, at + 200, th.accentWash);
      visitOut(u, at);
      orderOut.push(u);
      say(`Dequeue ${u} -> visit ${u}`, at, 'ok');
      for (const v of adj.get(u)!) {
        const atn = b.next(800);
        glow(nodeObj.get(v)!, atn, 800, th.warm);
        if (seen.has(v)) {
          say(`${v} is already seen -> skip`, atn);
          continue;
        }
        seen.add(v);
        lineObj(u, v, atn, th.accent, 5, true);
        paint(nodeObj.get(v)!, atn + 200, th.warmWash);
        push(v, atn);
        say(`${v} is new -> mark it, enqueue ${v}`, atn, 'warm');
      }
    }
  } else {
    // DFS with an explicit stack of the path (like recursion): go to the first unseen neighbour, else back up.
    const at0 = b.next(900);
    seen.add(start);
    push(start, at0);
    paint(nodeObj.get(start)!, at0, th.accentWash);
    visitOut(start, at0);
    orderOut.push(start);
    say(`Start at ${start}: visit it, push it`, at0, 'ok');
    while (panel.length) {
      const u = panel[panel.length - 1]!.n;
      const next = adj.get(u)!.find((v) => !seen.has(v));
      const at = b.next(900);
      glow(nodeObj.get(u)!, at, 900, th.warm);
      if (next) {
        seen.add(next);
        lineObj(u, next, at, th.accent, 5, true);
        paint(nodeObj.get(next)!, at + 300, th.accentWash);
        push(next, at + 300);
        visitOut(next, at + 300);
        orderOut.push(next);
        const skipped = adj.get(u)!.filter((v) => seen.has(v) && v !== next && orderOut.includes(v));
        say(`From ${u}: ${skipped.length ? `${skipped.join(', ')} seen; ` : ''}go to ${next} -> visit, push`, at, 'warm');
      } else {
        popTop(at + 200);
        say(`${u} has no new neighbours -> pop, back up${panel.length ? ` to ${panel[panel.length - 1]!.n}` : ''}`, at);
      }
    }
  }
  say(`${bfs ? 'BFS' : 'DFS'} order: ${orderOut.join(' -> ')}`, b.next(800), 'ok');
  const unreached = names.filter((n) => !seen.has(n));
  if (unreached.length) ctx.note(`${unreached.join(', ')} can't be reached from ${start}.`);
  return [
    titleScene(ctx, ctx.input.title || (bfs ? 'Breadth-first search' : 'Depth-first search'), `${bfs ? 'BFS' : 'DFS'} from ${start} on ${edges.map(([a, c]) => `${a}-${c}`).join(', ')}`),
    bulletScene(
      ctx,
      'The idea',
      `${bfs ? 'Breadth-first' : 'Depth-first'} search — the idea`,
      bfs
        ? ['Start at one node and mark it seen.', 'Take the next node off the queue and visit it.', 'Put each of its unseen neighbours on the queue.', 'Repeat until the queue is empty — nodes come in order of distance.']
        : ['Start at one node and visit it.', 'Go to a neighbour you have not seen, and keep going deeper.', 'When a node has no new neighbours, back up.', 'A stack (or recursion) remembers the way back.'],
    ),
    b.done(bfs ? 'BFS' : 'DFS', `${bfs ? 'Breadth' : 'Depth'}-first search from ${start} visits ${orderOut.join(', ')}.`),
    summaryScene(ctx, [bfs ? 'BFS visits nodes in order of their distance from the start.' : 'DFS follows one path as deep as it goes, then backtracks.', `Order here: ${orderOut.join(' -> ')}.`, 'Both visit every reachable node once: O(V + E).']),
  ];
}

registerTemplate({
  id: 'graph-search',
  name: 'Graph search (BFS / DFS)',
  category: 'programming',
  description: 'Breadth-first or depth-first search on the edges given (or a small made-up graph): every visit, neighbour check and queue / stack change, one click at a time.',
  keywords: ['bfs', 'dfs', 'breadth first', 'depth first', 'graph traversal', 'graph search', 'graph'],
  strong: ['bfs', 'dfs', 'breadth first search', 'depth first search', 'graph traversal'],
  fields: [{ key: 'edges', label: 'Edges', kind: 'text', hint: 'A-B, A-C, B-D, C-D' }],
  match: (a, i) => (['bfs', 'dfs'].includes(algoOf(textOf(i)) ?? '') ? 20 : keywordScore(a, i.title, ['graph traversal', 'graph search'])),
  build: buildGraph,
});
