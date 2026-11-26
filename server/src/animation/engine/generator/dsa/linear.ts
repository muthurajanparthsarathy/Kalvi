/**
 * Stack, queue, linked list and hashing, step by step from a short sentence ("stack push 10 20 30 then pop 2 times",
 * "Explain queue with 4 numbers", "linked list insert 15 at head", "hashing 6 keys table size 7 linear probing").
 * Values move: pushed boxes drop into the stack, popped ones lift out; queue items enter at the rear and leave at the
 * front; list nodes link and unlink; keys slide into their hash slot, probing past taken ones.
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene, SceneObject } from '../../types.js';
import { keywordScore } from '../analyze.js';
import { bulletScene, M, summaryScene, titleScene } from '../compose.js';
import { registerTemplate, type BuildContext } from '../registry.js';
import { askOf } from './arrays.js';
import { algoOf, seedOf, unsorted, rng } from './read.js';
import { Board, box, boxSize, glow, label, line, paint, slide, slots, title } from './stage.js';

const list = (a: Array<number | string>) => a.join(', ');
const textOf = (i: { title: string; topic: string; script?: string | null }) => [i.title, i.topic, i.script ?? ''].join('\n');
/** Where the trainer may have written the operations, most specific first. */
const srcsOf = (ctx: BuildContext) => [ctx.fields.ops ?? '', ctx.input.script ?? '', ctx.input.topic, ctx.input.title].filter((s) => s.trim());
const opName = (o: Op, kind: 'stack' | 'queue') => (o.kind === 'add' ? `${kind === 'stack' ? 'push' : 'enqueue'} ${o.v}` : o.kind === 'remove' ? (kind === 'stack' ? 'pop' : 'dequeue') : 'peek');

type Say = (text: string, at: number, tone?: 'warm' | 'ok' | 'plain') => void;
function sayer(b: Board, y: number): Say {
  let last: SceneObject | null = null;
  return (text, at, tone = 'plain') => {
    if (last) last.end = at;
    last = label(b, text, y, at, null, tone);
  };
}
/**
 * Moves every message into a column from x = lx to the right margin, centred on y. A message too long for one line of
 * that column gets a taller pill, so its wrapped lines stay inside it (about 9.5 px a character at the label's size;
 * 10.5 leaves some room for wide letters).
 */
function sideLabels(b: Board, lx: number, y: number) {
  const room = b.ctx.W - M - lx;
  for (const o of b.objs) {
    if (o.name !== 'Label') continue;
    const lines = Math.max(1, Math.ceil((String(o.props.text ?? '').length * 10.5) / (room - 24)));
    o.x = lx;
    o.w = Math.min(o.w, room);
    o.h = lines === 1 ? 54 : 26 + lines * 29;
    o.y = y - o.h / 2;
  }
}
function head(b: Board, name: string, sub: string) {
  title(b, name);
  line(b, sub, { x: M, y: 86, w: b.ctx.W - M * 2 }, 200, { size: 20, color: b.ctx.theme.muted });
}
function arrowObj(b: Board, x1: number, y1: number, x2: number, y2: number, at: number, color: string, end: number | null = null, text?: string) {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.max(2, Math.abs(x2 - x1));
  const h = Math.max(2, Math.abs(y2 - y1));
  return b.add(
    makeObject('arrow', { x, y, w, h }, {
      name: 'Arrow',
      start: at,
      end,
      props: { x1: (x1 - x) / w, y1: (y1 - y) / h, x2: (x2 - x) / w, y2: (y2 - y) / h, headEnd: true, ...(text ? { text } : {}) },
      style: { stroke: color, strokeWidth: 3 },
      anims: [anim('draw', at, 450)],
    }),
  );
}

// ───────────── Operations from the sentence ─────────────

type Op = { kind: 'add'; v: number } | { kind: 'remove' } | { kind: 'peek' };

/** "push 10 20 30 then pop 2 times", "enqueue 5, 7 and dequeue twice" — numbers after an add word are added one by one. */
function readOps(text: string, kind: 'stack' | 'queue'): Op[] {
  const t = text.toLowerCase();
  const add = kind === 'stack' ? /^(push|insert|add)$/ : /^(enqueue|insert|add|enter)$/;
  const rem = kind === 'stack' ? /^(pop|remove|delete)$/ : /^(dequeue|remove|delete|serve)$/;
  const peek = kind === 'stack' ? /^(peek|top)$/ : /^(peek|front)$/;
  const toks = t.match(/[a-z]+|-?\d+/g) ?? [];
  const ops: Op[] = [];
  let mode: 'add' | null = null;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i]!;
    if (add.test(w)) mode = 'add';
    else if (rem.test(w)) {
      mode = null;
      // "pop 2 times", "pop twice", "pop 2": that many.
      const n = toks[i + 1] === 'twice' ? 2 : toks[i + 1] === 'thrice' ? 3 : /^\d+$/.test(toks[i + 1] ?? '') ? Math.min(6, Number(toks[i + 1])) : 1;
      for (let k = 0; k < n; k++) ops.push({ kind: 'remove' });
      if (n > 1 || /^\d+$/.test(toks[i + 1] ?? '')) i++;
    } else if (peek.test(w)) {
      mode = null;
      ops.push({ kind: 'peek' });
    } else if (/^-?\d+$/.test(w) && mode === 'add') ops.push({ kind: 'add', v: Number(w) });
    else if (!/^(and|then|times|time|the|a|an|of|to|into|onto|values?|numbers?|elements?|items?)$/.test(w)) mode = null;
  }
  return ops;
}

/** The operations to show: as written, else push / enqueue the numbers (given or made up), then take two out. */
function opsFor(ctx: BuildContext, kind: 'stack' | 'queue'): { ops: Op[]; made: boolean } {
  // From one place — the first that has them — since a title often repeats the topic.
  for (const src of srcsOf(ctx)) {
    const written = readOps(src, kind);
    if (written.some((o) => o.kind === 'add')) return { ops: written.slice(0, 14), made: false };
  }
  const ask = askOf(ctx);
  const n = Math.max(2, Math.min(6, ask.values?.length ?? ask.count ?? 4));
  const vals = ask.values?.slice(0, 6) ?? unsorted(n, seedOf(textOf(ctx.input))).map((v) => v * 10);
  return { ops: [...vals.map((v) => ({ kind: 'add' as const, v })), { kind: 'peek' }, { kind: 'remove' }, { kind: 'remove' }], made: true };
}

// ───────────── Stack ─────────────

function buildStack(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const { ops, made } = opsFor(ctx, 'stack');
  if (made) ctx.note(`No operations were given, so these are shown: ${ops.map((o) => opName(o, 'stack')).join(', ')}.`);
  const cap = Math.max(3, Math.min(7, ops.filter((o) => o.kind === 'add').length));
  const b = new Board(ctx);
  head(b, 'Stack: push and pop', 'Last in, first out — everything goes on and comes off at the top.');
  const slotH = 58;
  const cw = 200;
  const cx = ctx.W / 2 - 120;
  const bottom = ctx.H - 70;
  const top = bottom - cap * slotH - 12;
  // The container: open at the top.
  b.add(makeObject('rect', { x: cx, y: top, w: cw, h: bottom - top }, { name: 'Stack', start: 200, props: {}, style: { fill: th.surface, stroke: th.line, strokeWidth: 3, radius: 8 }, anims: [anim('fadeIn', 200, 400)] }));
  const sayAt = sayer(b, 0);
  // Labels sit at the right of the stack.
  const items: Array<{ o: SceneObject; v: number }> = [];
  const slotY = (k: number) => bottom - 6 - (k + 1) * slotH + 4;
  // The top pointer, left of the stack.
  let ptr: { a: SceneObject; t: SceneObject; y: number } | null = null;
  const pointAt = (k: number, at: number) => {
    const y = k < 0 ? bottom - 10 : slotY(k) + slotH / 2 - 4;
    if (!ptr) {
      const a = b.add(makeObject('arrow', { x: cx - 86, y: y - 10, w: 70, h: 20 }, { name: 'Pointer top', start: at, props: { x1: 0, y1: 0.5, x2: 1, y2: 0.5, headEnd: true }, style: { stroke: th.warm, strokeWidth: 3 }, anims: [anim('fadeIn', at, 300)] }));
      const t = b.add(makeObject('text', { x: cx - 170, y: y - 14, w: 80, h: 28 }, { name: 'Pointer top label', start: at, props: { text: 'top' }, style: { fontSize: 20, fontWeight: 700, color: th.warm, align: 'right' }, anims: [anim('fadeIn', at, 300)] }));
      ptr = { a, t, y };
      return;
    }
    const d = y - ptr.y;
    if (d) {
      slide(ptr.a, at, 0, d, 0, 500);
      slide(ptr.t, at, 0, d, 0, 500);
      ptr.y = y;
    }
  };
  // The outcome labels sit to the right of the stack (moved there at the end), level with its middle.
  const labelY = top + (bottom - top) / 2 - 27;
  const at0 = b.next(600);
  pointAt(-1, at0);
  sayAt('The stack is empty: top = −1', at0);
  const done: string[] = [];
  for (const op of ops) {
    if (op.kind === 'add') {
      if (items.length >= cap) {
        sayAt(`push(${op.v}) -> the stack is full (overflow)`, b.next(800), 'warm');
        done.push(`push ${op.v}: overflow`);
        continue;
      }
      const at = b.next(1100);
      const k = items.length;
      const o = box(b, op.v, cx + 10, top - 90, slotH - 8, at, {}, null);
      o.w = cw - 20;
      slide(o, at + 150, 0, slotY(k) - (top - 90), 0, 700);
      items.push({ o, v: op.v });
      pointAt(k, at + 700);
      sayAt(`push(${op.v}) -> goes on top`, at, 'plain');
      done.push(`push ${op.v}`);
    } else if (op.kind === 'remove') {
      const at = b.next(1100);
      const it = items.pop();
      if (!it) {
        sayAt('pop() -> the stack is empty (underflow)', at, 'warm');
        done.push('pop: underflow');
        continue;
      }
      glow(it.o, at, 600, th.warm);
      slide(it.o, at + 300, 260, -120, 0, 700);
      it.o.anims.push(anim('fadeOut', at + 700, 400));
      it.o.end = at + 1100;
      pointAt(items.length - 1, at + 600);
      sayAt(`pop() -> ${it.v} comes off the top`, at, 'warm');
      done.push(`pop -> ${it.v}`);
    } else {
      const at = b.next(900);
      const it = items[items.length - 1];
      if (it) glow(it.o, at, 1100, th.accent);
      sayAt(it ? `peek() -> ${it.v} (it stays)` : 'peek() -> the stack is empty', at, 'ok');
      done.push(it ? `peek -> ${it.v}` : 'peek: empty');
    }
  }
  const at = b.next(800);
  sayAt(items.length ? `Left in the stack (bottom -> top): ${list(items.map((x) => x.v))}` : 'The stack is empty again', at, 'ok');
  // Labels go to the right of the stack, clear of it.
  const lx = cx + cw + 48;
  sideLabels(b, lx, labelY + 27);
  return [
    titleScene(ctx, ctx.input.title || 'Stack', `Push and pop, one step at a time: ${done.slice(0, 6).join(', ')}`),
    bulletScene(ctx, 'The idea', 'Stack — the idea', ['A stack is a pile: Last In, First Out (LIFO).', 'push puts a value on top.', 'pop takes the top value off.', 'peek looks at the top without taking it.', 'Full: overflow · empty: underflow.']),
    b.done('Operations', `Stack operations: ${done.join(', ')}.`),
    summaryScene(ctx, ['A stack is LIFO: the last value pushed is the first popped.', 'push and pop work only at the top — both O(1).', 'Used for undo, function calls, and checking brackets.']),
  ];
}

// ───────────── Queue ─────────────

function buildQueue(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const { ops, made } = opsFor(ctx, 'queue');
  if (made) ctx.note(`No operations were given, so these are shown: ${ops.map((o) => opName(o, 'queue')).join(', ')}.`);
  const cap = Math.max(3, Math.min(8, ops.filter((o) => o.kind === 'add').length));
  const b = new Board(ctx);
  head(b, 'Queue: enqueue and dequeue', 'First in, first out — join at the rear, leave from the front.');
  const s = boxSize(ctx, cap, 96);
  const xs = slots(ctx, cap, s, 14);
  const y = 270;
  // The slots, faint, with their index.
  xs.forEach((x, i) => {
    b.add(makeObject('rect', { x, y, w: s, h: s }, { name: 'Slot', start: 200, props: {}, style: { fill: th.surface, stroke: th.line, strokeWidth: 2, radius: 10, dash: true }, anims: [anim('fadeIn', 200, 300)] }));
    line(b, String(i), { x, y: y - 30, w: s, h: 26 }, 200, { size: 16, color: th.muted, align: 'center', weight: 600 });
  });
  const say = sayer(b, y + s + 150);
  const items: Array<{ o: SceneObject; v: number; i: number }> = [];
  let front = 0;
  let rear = -1;
  // front / rear pointers under the slots.
  const mk = (name: string, i: number, lane: number, color: string, at: number) => {
    const cxp = (i < 0 ? xs[0]! - s - 14 : xs[Math.min(i, cap - 1)]!) + s / 2;
    const top = y + s + 8 + lane * 58;
    const a = b.add(makeObject('arrow', { x: cxp - 12, y: top, w: 24, h: 34 }, { name: `Pointer ${name}`, start: at, props: { x1: 0.5, y1: 1, x2: 0.5, y2: 0, headEnd: true }, style: { stroke: color, strokeWidth: 3 }, anims: [anim('fadeIn', at, 300)] }));
    const t = b.add(makeObject('text', { x: cxp - 60, y: top + 34, w: 120, h: 26 }, { name: `Pointer ${name} label`, start: at, props: { text: name }, style: { fontSize: 18, fontWeight: 700, color, align: 'center' }, anims: [anim('fadeIn', at, 300)] }));
    return { a, t, x: cxp };
  };
  const move = (p: { a: SceneObject; t: SceneObject; x: number }, i: number, at: number) => {
    const cxp = xs[Math.min(Math.max(i, 0), cap - 1)]! + s / 2;
    const d = cxp - p.x;
    if (!d) return;
    slide(p.a, at, d, 0, 0, 500);
    slide(p.t, at, d, 0, 0, 500);
    p.x = cxp;
  };
  const at0 = b.next(600);
  const fP = mk('front', 0, 0, th.accent, at0);
  const rP = mk('rear', -1, 1, th.warm, at0);
  say('The queue is empty: front = 0, rear = −1', at0);
  const done: string[] = [];
  for (const op of ops) {
    if (op.kind === 'add') {
      if (rear >= cap - 1) {
        say(`enqueue(${op.v}) -> the queue is full`, b.next(800), 'warm');
        done.push(`enqueue ${op.v}: full`);
        continue;
      }
      const at = b.next(1100);
      rear++;
      const o = box(b, op.v, ctx.W - M - s, y - s - 60, s, at);
      slide(o, at + 150, xs[rear]! - (ctx.W - M - s), s + 60, 0, 800);
      items.push({ o, v: op.v, i: rear });
      move(rP, rear, at + 600);
      say(`enqueue(${op.v}) -> joins at the rear (index ${rear})`, at);
      done.push(`enqueue ${op.v}`);
    } else if (op.kind === 'remove') {
      const at = b.next(1100);
      const it = items.shift();
      if (!it) {
        say('dequeue() -> the queue is empty', at, 'warm');
        done.push('dequeue: empty');
        continue;
      }
      glow(it.o, at, 600, th.warm);
      slide(it.o, at + 300, -(xs[it.i]! - M) - s, -40, 0, 800);
      it.o.anims.push(anim('fadeOut', at + 800, 400));
      it.o.end = at + 1200;
      front++;
      move(fP, front, at + 600);
      say(`dequeue() -> ${it.v} leaves from the front`, at, 'warm');
      done.push(`dequeue -> ${it.v}`);
    } else {
      const at = b.next(900);
      const it = items[0];
      if (it) glow(it.o, at, 1100, th.accent);
      say(it ? `peek() -> ${it.v} is at the front (it stays)` : 'peek() -> the queue is empty', at, 'ok');
      done.push(it ? `peek -> ${it.v}` : 'peek: empty');
    }
  }
  say(items.length ? `In the queue (front -> rear): ${list(items.map((x) => x.v))}` : 'The queue is empty again', b.next(800), 'ok');
  return [
    titleScene(ctx, ctx.input.title || 'Queue', `Enqueue and dequeue, one step at a time: ${done.slice(0, 6).join(', ')}`),
    bulletScene(ctx, 'The idea', 'Queue — the idea', ['A queue is a line: First In, First Out (FIFO).', 'enqueue adds at the rear.', 'dequeue removes from the front.', 'front and rear mark the two ends.']),
    b.done('Operations', `Queue operations: ${done.join(', ')}.`),
    summaryScene(ctx, ['A queue is FIFO: the first value in is the first out.', 'enqueue at the rear, dequeue at the front — both O(1).', 'Used for printer jobs, ticket lines and BFS.']),
  ];
}

// ───────────── Circular queue ─────────────

/**
 * A circular queue: the slots in a ring, front and rear markers going round; rear = (rear + 1) % size wraps to the start,
 * so freed slots are used again. Full and empty are told apart by a count.
 */
function buildCircular(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const cap = Math.max(3, Math.min(8, ask.size ?? 5));
  let ops: Op[] = [];
  for (const src of srcsOf(ctx)) {
    const w = readOps(src, 'queue');
    if (w.some((o) => o.kind === 'add')) {
      ops = w.slice(0, 16);
      break;
    }
  }
  if (!ops.length) {
    // Fill most of it, take two out, then add until it wraps round and is full — and one more, to show "full".
    const vals = Array.from({ length: cap + 2 }, (_, i) => (i + 1) * 10);
    ops = [...vals.slice(0, cap - 1).map((v) => ({ kind: 'add' as const, v })), { kind: 'remove' }, { kind: 'remove' }, ...vals.slice(cap - 1, cap + 2).map((v) => ({ kind: 'add' as const, v })), { kind: 'add', v: (cap + 3) * 10 }];
    ctx.note(`No operations were given, so these are shown on a queue of size ${cap}: ${ops.map((o) => opName(o, 'queue')).join(', ')}.`);
  }
  const b = new Board(ctx);
  head(b, `Circular queue (size ${cap})`, 'The slots form a ring: after the last slot comes slot 0 again, so freed slots are reused.');
  const cx = ctx.W * 0.3;
  const cy = 415;
  const rad = 160;
  const s = 70;
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / cap;
  const at = (i: number, r: number) => ({ x: cx + r * Math.cos(ang(i)), y: cy + r * Math.sin(ang(i)) });
  for (let i = 0; i < cap; i++) {
    const p = at(i, rad);
    b.add(makeObject('rect', { x: p.x - s / 2, y: p.y - s / 2, w: s, h: s }, { name: `Slot ${i}`, start: 200, props: {}, style: { fill: th.surface, stroke: th.line, strokeWidth: 2, radius: 10, dash: true }, anims: [anim('fadeIn', 200, 300)] }));
    const q = at(i, rad - 62);
    line(b, String(i), { x: q.x - 20, y: q.y - 13, w: 40, h: 26 }, 200, { size: 17, color: th.muted, align: 'center', weight: 700 });
  }
  // front / rear markers outside the ring.
  const marker = (name: string, i: number, color: string, out: number, when: number) => {
    const p = at(i, rad + out);
    const o = b.add(makeObject('rect', { x: p.x - 38, y: p.y - 15, w: 76, h: 30 }, { name: `Marker ${name}`, start: when, props: { text: name }, style: { fill: color === th.accent ? th.accentWash : th.warmWash, stroke: color, strokeWidth: 2, radius: 15, fontSize: 16, fontWeight: 700, color }, anims: [anim('fadeIn', when, 300)] }));
    return { o, i };
  };
  const move = (m: { o: SceneObject; i: number }, i: number, out: number, when: number) => {
    if (m.i === i) return;
    const a = at(m.i, rad + out);
    const c = at(i, rad + out);
    slide(m.o, when, c.x - a.x, c.y - a.y, 0, 600);
    m.i = i;
  };
  const say = sayer(b, 0);
  let front = 0;
  let rear = cap - 1;
  let count = 0;
  const slotBox: Array<SceneObject | null> = new Array(cap).fill(null);
  const at0 = b.next(800);
  const fM = marker('front', front, th.accent, 58, at0);
  const rM = marker('rear', rear, th.warm, 94, at0);
  say(`Empty: front = 0, rear = ${cap - 1} (so the first value goes to slot 0), count = 0`, at0);
  const done: string[] = [];
  for (const op of ops) {
    const t = b.next(1000);
    if (op.kind === 'add') {
      if (count === cap) {
        say(`enqueue(${op.v}): count = ${cap} = size — the queue is full`, t, 'warm');
        done.push(`enqueue ${op.v}: full`);
        continue;
      }
      const next = (rear + 1) % cap;
      // A real wrap: going past the last slot with values already in (not the empty queue's first value).
      const wrapped = next < rear && count > 0;
      rear = next;
      count++;
      const p = at(rear, rad);
      const o = box(b, op.v, p.x - s / 2, p.y - s / 2, s, t, { fill: th.warmWash, stroke: th.warm });
      o.anims.push(anim('zoomIn', t, 400, { factor: 0.4 }, 'backOut'));
      slotBox[rear] = o;
      move(rM, rear, 94, t);
      say(`enqueue(${op.v}): rear = (${rear === 0 ? cap - 1 : rear - 1} + 1) % ${cap} = ${rear}${wrapped ? ' — wraps round to slot 0' : ''}`, t, wrapped ? 'warm' : 'plain');
      done.push(`enqueue ${op.v}`);
    } else if (op.kind === 'remove') {
      if (!count) {
        say('dequeue(): count = 0 — the queue is empty', t, 'warm');
        done.push('dequeue: empty');
        continue;
      }
      const o = slotBox[front]!;
      const v = o.props.text;
      glow(o, t, 600, th.warm);
      o.anims.push(anim('fadeOut', t + 300, 500));
      o.end = t + 800;
      slotBox[front] = null;
      const was = front;
      front = (front + 1) % cap;
      count--;
      move(fM, front, 58, t + 300);
      say(`dequeue() -> ${v}; front = (${was} + 1) % ${cap} = ${front}`, t, 'warm');
      done.push(`dequeue -> ${v}`);
    } else {
      const o = count ? slotBox[front] : null;
      if (o) glow(o, t, 1000, th.accent);
      say(o ? `peek() -> ${o.props.text} at the front` : 'peek(): the queue is empty', t, 'ok');
      done.push('peek');
    }
  }
  say(`count = ${count}: ${count ? `front at slot ${front}, rear at slot ${rear}` : 'empty'}`, b.next(700), 'ok');
  // Labels sit at the right of the ring.
  sideLabels(b, cx + rad + 160, cy);
  return [
    titleScene(ctx, ctx.input.title || 'Circular queue', `A queue of size ${cap} that wraps round: ${done.slice(0, 6).join(', ')}`),
    bulletScene(ctx, 'The idea', 'Circular queue — the idea', ['A queue in a fixed-size array whose end joins its start.', 'enqueue: rear = (rear + 1) % size, put the value there.', 'dequeue: take the value at front; front = (front + 1) % size.', 'A count tells full (count = size) from empty (count = 0).']),
    b.done('Operations', `Circular queue operations: ${done.join(', ')}.`),
    summaryScene(ctx, ['Slots freed at the front are used again — no space is wasted.', 'enqueue and dequeue are O(1).', 'Used for buffers: keyboard input, streaming, CPU scheduling.']),
  ];
}

// ───────────── Linked list ─────────────

type LOp = { kind: 'head' | 'tail'; v: number } | { kind: 'at'; v: number; pos: number } | { kind: 'delete'; v: number } | { kind: 'search'; v: number } | { kind: 'reverse' };

const LIST_OP = /\b(insert|add|append|push|delete|remove|search|find)\s+(-?\d+)(?:\s+(?:at|to)\s+(?:the\s+)?(head|beginning|front|start|tail|end|position\s+(\d+)|index\s+(\d+)))?|\b(reverse)\b/g;
/** The numbers of a list itself — what's left once the operations ("insert 5 at head") and counts are taken out. */
const listNumbers = (text: string) => (text.toLowerCase().replace(LIST_OP, ' ').replace(/\b\d+\s*(?:numbers|elements|values|nodes|items)\b/g, ' ').match(/-?\d+/g) ?? []).map(Number);

function readListOps(text: string): LOp[] {
  const t = text.toLowerCase();
  const out: LOp[] = [];
  for (const m of t.matchAll(LIST_OP)) {
    if (m[6]) out.push({ kind: 'reverse' });
    else {
      const v = Number(m[2]);
      const verb = m[1]!;
      const where = m[3] ?? '';
      if (/delete|remove/.test(verb)) out.push({ kind: 'delete', v });
      else if (/search|find/.test(verb)) out.push({ kind: 'search', v });
      else if (/head|beginning|front|start/.test(where)) out.push({ kind: 'head', v });
      else if (m[4] || m[5]) out.push({ kind: 'at', v, pos: Number(m[4] ?? m[5]) });
      else out.push({ kind: 'tail', v });
    }
  }
  return out;
}

function buildList(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const text = textOf(ctx.input);
  let ops = srcsOf(ctx).map(readListOps).find((o) => o.length) ?? [];
  const given = [ctx.fields.values ?? '', ...srcsOf(ctx)].map(listNumbers).find((v) => v.length >= 2)?.slice(0, 6) ?? null;
  let start = given ?? unsorted(Math.max(3, Math.min(5, ask.count ?? 4)), seedOf(text)).map((v) => v * 10);
  if (!ops.length) {
    const r = rng(seedOf(text) + 7);
    const v1 = 5 + Math.floor(r() * 4);
    const v2 = 95 + Math.floor(r() * 4);
    ops = /insert|add/.test(text.toLowerCase()) && /head|front|beginning/.test(text.toLowerCase()) ? [{ kind: 'head', v: v1 }] : /delete|remove/.test(text.toLowerCase()) ? [{ kind: 'delete', v: start[1]! }] : /reverse/.test(text.toLowerCase()) ? [{ kind: 'reverse' }] : /search|find|travers/.test(text.toLowerCase()) ? [{ kind: 'search', v: start[2] ?? start[0]! }] : [{ kind: 'head', v: v1 }, { kind: 'tail', v: v2 }, { kind: 'delete', v: start[1]! }];
    ctx.note(`Shown: a list ${list(start)}, then ${ops.map((o) => (o.kind === 'reverse' ? 'reverse' : `${o.kind === 'head' ? 'insert at head' : o.kind === 'tail' ? 'insert at end' : o.kind} ${'v' in o ? o.v : ''}`)).join(', ')}.`);
  }
  start = start.slice(0, 6);
  const scenes: Scene[] = [];
  const nodeW = 112;
  const nodeH = 58;
  const gapX = 52;
  // One state of the list drawn whole: nodes [value | next], arrows, head; `mark`: nodes to colour.
  const draw = (b: Board, vals: number[], at: number, end: number | null, look: { glowAt?: number; glowIdx?: number; green?: number[]; fresh?: number; arrowsReversed?: boolean } = {}) => {
    const n = vals.length;
    const total = n * nodeW + (n - 1) * gapX;
    const x0 = Math.max(M + 90, (ctx.W - total) / 2 + 40);
    const y = 290;
    const objs: SceneObject[] = [];
    vals.forEach((v, i) => {
      const x = x0 + i * (nodeW + gapX);
      const green = look.green?.includes(i);
      const o = b.add(makeObject('rect', { x, y, w: nodeW, h: nodeH }, { name: `Node ${v}`, start: at, end, props: { text: `${v}  |  •` }, style: { fill: green ? th.accentWash : th.surface, stroke: green ? th.accent : th.ink, strokeWidth: 2, radius: 8, fontSize: 24, fontWeight: 700, color: th.ink }, anims: [look.fresh === i ? anim('zoomIn', at, 450, { factor: 0.4 }, 'backOut') : anim('fadeIn', at, 250)] }));
      if (look.glowIdx === i && look.glowAt != null) glow(o, look.glowAt, 1000, th.warm);
      objs.push(o);
      const ax = x + nodeW - 18;
      if (i < n - 1) {
        if (look.arrowsReversed) arrowObj(b, x + nodeW + gapX, y + nodeH / 2 + 14, x + nodeW, y + nodeH / 2 + 14, at, th.accent, end);
        else arrowObj(b, ax, y + nodeH / 2, x + nodeW + gapX, y + nodeH / 2, at, th.ink, end);
      } else b.add(makeObject('text', { x: x + nodeW + 8, y: y + nodeH / 2 - 16, w: 80, h: 32 }, { name: 'NULL', start: at, end, props: { text: 'NULL' }, style: { fontSize: 18, fontWeight: 700, color: th.muted }, anims: [anim('fadeIn', at, 250)] }));
    });
    // head -> first node.
    if (n) {
      b.add(makeObject('text', { x: x0 - 92, y: y - 70, w: 80, h: 28 }, { name: 'head', start: at, end, props: { text: 'head' }, style: { fontSize: 20, fontWeight: 700, color: th.warm, align: 'center' }, anims: [anim('fadeIn', at, 250)] }));
      arrowObj(b, x0 - 52, y - 40, x0 + 10, y + 4, at, th.warm, end);
    } else line(b, 'head = NULL (empty list)', { x: M, y: y + 10, w: 400 }, at, { size: 22, weight: 700, color: th.warm }, end);
    return { objs, x0, y };
  };

  // The list as it starts.
  let vals = [...start];
  {
    const b = new Board(ctx);
    head(b, 'A linked list', 'Each node holds a value and a link (next) to the following node; head points at the first.');
    const say = sayer(b, 470);
    const at = b.next(800);
    draw(b, vals, at, null);
    say(`head -> ${list(vals)} -> NULL`, at);
    scenes.push(b.done('The list', `The list holds ${list(vals)}; the last node points to NULL.`));
  }
  for (const op of ops.slice(0, 4)) {
    const b = new Board(ctx);
    const say = sayer(b, 470);
    if (op.kind === 'head' || op.kind === 'tail' || op.kind === 'at') {
      const pos = op.kind === 'at' ? Math.max(0, Math.min(vals.length, op.pos)) : op.kind === 'head' ? 0 : vals.length;
      head(b, `Insert ${op.v} ${op.kind === 'head' ? 'at the head' : op.kind === 'tail' ? 'at the end' : `at position ${pos}`}`, op.kind === 'head' ? 'New node -> old first node, then head -> new node.' : op.kind === 'tail' ? 'Walk to the last node, then link it to the new node.' : 'Walk to the node before the position, then relink around the new node.');
      const at1 = b.next(900);
      const st1 = draw(b, vals, at1, null);
      say('The list before', at1);
      // A new node waits above.
      const at2 = b.next(900);
      const nb = b.add(makeObject('rect', { x: st1.x0 + Math.max(0, pos - 0.5) * (nodeW + gapX), y: st1.y - 150, w: nodeW, h: nodeH }, { name: `New node ${op.v}`, start: at2, props: { text: `${op.v}  |  •` }, style: { fill: th.warmWash, stroke: th.warm, strokeWidth: 2, radius: 8, fontSize: 24, fontWeight: 700, color: th.ink }, anims: [anim('zoomIn', at2, 450, { factor: 0.4 }, 'backOut')] }));
      say(`Make a new node with ${op.v}`, at2, 'warm');
      if (op.kind !== 'head' && pos > 0) {
        // Walk to the node before the gap.
        for (let k = 0; k < pos; k++) {
          const at = b.next(700);
          glow(st1.objs[k]!, at, 800, th.accent);
          say(k === pos - 1 ? `Stop at ${vals[k]} — the new node goes after it` : `Walk: ${vals[k]} -> next`, at);
        }
      }
      const at3 = b.next(900);
      nb.end = at3;
      for (const o of b.objs) if (o.start === at1 && o.end == null && o !== nb) o.end = at3;
      vals = [...vals.slice(0, pos), op.v, ...vals.slice(pos)];
      draw(b, vals, at3, null, { fresh: pos });
      say(op.kind === 'head' ? `${op.v}.next = old head; head = ${op.v}` : `${op.v} is linked in: ${list(vals)}`, at3, 'ok');
      scenes.push(b.done(`Insert ${op.v}`, `Inserting ${op.v} gives ${list(vals)}.`));
    } else if (op.kind === 'delete' || op.kind === 'search') {
      head(b, `${op.kind === 'delete' ? 'Delete' : 'Search for'} ${op.v}`, op.kind === 'delete' ? 'Walk from the head to the node, then link the one before it past it.' : 'Walk from the head, comparing each value.');
      const at1 = b.next(800);
      const st1 = draw(b, vals, at1, null);
      say(`Start at head`, at1);
      let found = -1;
      for (let k = 0; k < vals.length; k++) {
        const at = b.next(800);
        glow(st1.objs[k]!, at, 900, vals[k] === op.v ? th.accent : th.warm);
        if (vals[k] === op.v) {
          paint(st1.objs[k]!, at, op.kind === 'delete' ? th.warmWash : th.accentWash);
          say(`${vals[k]} = ${op.v} -> found`, at, 'ok');
          found = k;
          break;
        }
        say(`${vals[k]}, not ${op.v} -> next`, at);
      }
      if (found < 0) say(`Reached NULL — ${op.v} is not in the list`, b.next(800), 'warm');
      else if (op.kind === 'delete') {
        const at3 = b.next(900);
        for (const o of b.objs) if (o.start === at1 && o.end == null) o.end = at3;
        // The removed node drops away, the rest close up.
        const gone = st1.objs[found]!;
        gone.end = at3 + 900;
        slide(gone, at3, 0, 140, 0, 700);
        gone.anims.push(anim('fadeOut', at3 + 400, 500));
        vals = vals.filter((_, k) => k !== found);
        draw(b, vals, at3 + 300, null);
        say(found === 0 ? `head = head.next -> ${op.v} is removed` : `${vals[found - 1]}.next = ${op.v}.next -> ${op.v} is removed`, at3, 'ok');
      }
      scenes.push(b.done(op.kind === 'delete' ? `Delete ${op.v}` : `Search ${op.v}`, found < 0 ? `${op.v} is not in the list.` : op.kind === 'delete' ? `After deleting ${op.v}: ${list(vals)}.` : `${op.v} is found at position ${found}.`));
    } else {
      head(b, 'Reverse the list', 'Walk once with prev, curr and next — turn each link to point backwards.');
      const at1 = b.next(800);
      draw(b, vals, at1, null);
      say('prev = NULL, curr = head', at1);
      // Each step: one more link reversed (redrawn with the first k links turned).
      const n = vals.length;
      let lastAt = at1;
      for (let k = 0; k < n; k++) {
        const at = b.next(900);
        for (const o of b.objs) if (o.start === lastAt && o.end == null) o.end = at;
        const st = draw(b, vals, at, null, { green: Array.from({ length: k + 1 }, (_, i) => i), glowAt: at, glowIdx: k });
        // Links left of k turned back: draw back-arrows over them.
        for (let i = 0; i < k; i++) arrowObj(b, st.x0 + (i + 1) * (nodeW + gapX), st.y + nodeH + 12, st.x0 + i * (nodeW + gapX) + nodeW - 10, st.y + nodeH + 12, at, th.accent, null);
        say(`curr = ${vals[k]}: next = ${vals[k + 1] ?? 'NULL'}; ${vals[k]}.next = ${k ? vals[k - 1] : 'NULL'}; prev = ${vals[k]}`, at, 'warm');
        lastAt = at;
      }
      const at = b.next(900);
      for (const o of b.objs) if (o.end == null && o.start <= lastAt && o.name !== 'Heading' && o.name !== 'Text') o.end = at;
      vals = [...vals].reverse();
      draw(b, vals, at, null, { green: vals.map((_, i) => i) });
      say(`head = prev -> ${list(vals)}`, at, 'ok');
      scenes.push(b.done('Reverse', `Reversed: ${list(vals)}.`));
    }
  }
  return [
    titleScene(ctx, ctx.input.title || 'Linked list', `Nodes and links, step by step: ${list(start)}`),
    bulletScene(ctx, 'The idea', 'Linked list — the idea', ['Each node keeps a value and a link to the next node.', 'head points at the first node; the last links to NULL.', 'Insert and delete change only a few links — nothing shifts.', 'To reach a node you walk from the head.']),
    ...scenes,
    summaryScene(ctx, ['Insert at head is O(1): one new link and head moves.', 'Search, delete and insert at the end walk the list: O(n).', 'No shifting — only links change.']),
  ];
}

// ───────────── Hashing ─────────────

function buildHashing(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const text = textOf(ctx.input);
  const m = Math.max(5, Math.min(11, ask.size ?? 7));
  const mode = ask.probing;
  let keys = ask.values?.slice(0, 8) ?? null;
  if (!keys) {
    // Made up, with a few collisions so probing / chaining shows.
    const r = rng(seedOf(text));
    const n = Math.max(4, Math.min(8, ask.count ?? 6));
    keys = [];
    while (keys.length < n) {
      const k = keys.length > 1 && keys.length % 2 === 0 ? keys[Math.floor(r() * keys.length)]! + m * (1 + Math.floor(r() * 3)) : 10 + Math.floor(r() * 80);
      if (!keys.includes(k)) keys.push(k);
    }
    ctx.note(`No keys were given, so these are inserted: ${list(keys)} (table size ${m}).`);
  }
  if (mode !== 'chaining' && keys.length > m) keys = keys.slice(0, m);
  const b = new Board(ctx);
  const how = mode === 'chaining' ? 'separate chaining' : `${mode} probing`;
  head(b, `Hashing: h(k) = k mod ${m}`, `Collisions are handled by ${how}.`);
  // The table at the right (drawn first, so keys sliding in stay on top of it), the keys waiting at the left.
  const rowH = Math.min(56, Math.floor((ctx.H - 170) / m));
  const tx = mode === 'chaining' ? ctx.W / 2 - 40 : ctx.W - M - 160;
  const ty = 140;
  const cell = (i: number) => ({ x: tx, y: ty + i * rowH, w: 120, h: rowH - 6 });
  for (let i = 0; i < m; i++) {
    const c = cell(i);
    b.add(makeObject('rect', c, { name: `Slot ${i}`, start: 200, props: {}, style: { fill: th.surface, stroke: th.line, strokeWidth: 2, radius: 6 }, anims: [anim('fadeIn', 200, 300)] }));
    line(b, String(i), { x: tx - 46, y: c.y + c.h / 2 - 14, w: 36, h: 28 }, 200, { size: 18, color: th.muted, align: 'right', weight: 600 });
  }
  // A key fits inside a slot.
  const ks = Math.min(56, rowH - 10);
  const keyBoxes = keys.map((k, i) => box(b, k, M + (i % 4) * (ks + 12), 150 + Math.floor(i / 4) * (ks + 16), ks, 200));
  const say = sayer(b, ctx.H - 100);
  const table: Array<number | null> = new Array(m).fill(null);
  const chains: number[][] = Array.from({ length: m }, () => []);
  const placed: string[] = [];
  keys.forEach((k, idx) => {
    const kb = keyBoxes[idx]!;
    const h = ((k % m) + m) % m;
    const at = b.next(1000);
    glow(kb, at, 1000, th.warm);
    say(`h(${k}) = ${k} mod ${m} = ${h}`, at);
    let slot = h;
    if (mode === 'chaining') {
      const at2 = b.next(900);
      const c = cell(h);
      const pos = chains[h]!.length;
      const tx2 = c.x + 130 + pos * 72;
      const nb = box(b, k, kb.x, kb.y, ks, at2);
      slide(nb, at2, tx2 - kb.x, c.y + (c.h - ks) / 2 - kb.y, 0, 800);
      nb.w = 62;
      kb.anims.push(anim('transform', at2, 300, { to: { opacity: 0.25 } }));
      if (pos > 0) say(`Slot ${h} already has ${list(chains[h]!)} -> add ${k} to its chain`, at2, 'warm');
      else say(`Slot ${h} is empty -> ${k} starts its chain`, at2, 'ok');
      chains[h]!.push(k);
      placed.push(`${k}->${h}`);
      return;
    }
    let i = 0;
    while (table[slot] != null && i < m) {
      i++;
      const next = mode === 'quadratic' ? (h + i * i) % m : (h + i) % m;
      const atp = b.next(900);
      glow(b.objs.find((o) => o.name === `Slot ${slot}`)!, atp, 900, th.warm);
      say(`Slot ${slot} is taken by ${table[slot]} — try ${mode === 'quadratic' ? `(${h} + ${i}*${i}) mod ${m}` : `(${h} + ${i}) mod ${m}`} = ${next}`, atp, 'warm');
      slot = next;
    }
    if (table[slot] != null) {
      say(`No free slot found for ${k}`, b.next(800), 'warm');
      return;
    }
    const at3 = b.next(900);
    const c = cell(slot);
    slide(kb, at3, c.x + (c.w - ks) / 2 - kb.x, c.y + (c.h - ks) / 2 - kb.y, 0, 800);
    table[slot] = k;
    placed.push(`${k}->${slot}`);
    say(`Put ${k} in slot ${slot}`, at3, 'ok');
  });
  return [
    titleScene(ctx, ctx.input.title || 'Hashing', `Keys ${list(keys)} into a table of ${m} slots — ${how}`),
    bulletScene(ctx, 'The idea', 'Hashing — the idea', [`A hash function turns a key into a slot: h(k) = k mod ${m}.`, 'Two keys can land on the same slot — a collision.', mode === 'chaining' ? 'Separate chaining keeps a small list at each slot.' : mode === 'quadratic' ? 'Quadratic probing tries h + 1, h + 4, h + 9 … until a slot is free.' : 'Linear probing tries the next slot, then the next, until one is free.']),
    b.done('Inserting keys', `Inserted ${placed.join(', ')}.`),
    summaryScene(ctx, ['Hashing finds a key\'s slot in one step on average — O(1).', 'Collisions are handled by probing or chaining.', 'A good table size is a prime number, and the table should not get too full.']),
  ];
}

// ───────────── Registration ─────────────

const reg = (id: string, name: string, description: string, keywords: string[], strong: string[], algos: string[], build: (ctx: BuildContext) => Scene[], fields: Array<{ key: string; label: string; kind: 'text' | 'list' | 'code' | 'number'; hint?: string }> = []) =>
  registerTemplate({ id, name, category: 'programming', description, keywords, strong, fields, match: (a, i) => (algos.includes(algoOf(textOf(i)) ?? '') ? 20 : keywordScore(a, i.title, keywords)), build });

reg('stack', 'Stack', 'Push, pop and peek step by step: boxes drop onto the top and lift off it, with the top pointer moving — LIFO.', ['stack', 'stacks', 'push', 'pop', 'lifo', 'last in first out'], ['lifo', 'last in first out', 'push and pop'], ['stack'], buildStack, [{ key: 'ops', label: 'Operations', kind: 'text', hint: 'push 10, push 20, pop' }]);
reg('circular-queue', 'Circular queue', 'A fixed-size queue whose end joins its start: slots in a ring, front and rear going round with % size, freed slots reused, full and empty told apart.', ['circular queue', 'circular buffer', 'ring buffer'], ['circular queue', 'circular buffer', 'ring buffer'], ['circularqueue'], buildCircular, [{ key: 'ops', label: 'Operations', kind: 'text', hint: 'enqueue 10, enqueue 20, dequeue' }]);
reg('queue', 'Queue','Enqueue and dequeue step by step: values join at the rear and leave from the front, with front and rear pointers — FIFO.', ['queue', 'queues', 'enqueue', 'dequeue', 'fifo', 'first in first out'], ['fifo', 'first in first out', 'enqueue', 'dequeue'], ['queue'], buildQueue, [{ key: 'ops', label: 'Operations', kind: 'text', hint: 'enqueue 5, enqueue 8, dequeue' }]);
reg('linked-list', 'Linked list', 'Nodes and links step by step: insert at the head, the end or a position, delete, search and reverse.', ['linked list', 'linked lists', 'node', 'nodes', 'singly linked', 'pointer'], ['linked list', 'singly linked'], ['linkedlist'], buildList, [{ key: 'values', label: 'Starting values', kind: 'list', hint: '10, 20, 30' }]);
reg('hashing', 'Hashing', 'Keys into a hash table with h(k) = k mod m, step by step — collisions handled by linear or quadratic probing, or chaining.', ['hashing', 'hash table', 'hash map', 'hash function', 'collision', 'probing', 'chaining'], ['hash table', 'hashing', 'linear probing', 'quadratic probing', 'separate chaining'], ['hashing'], buildHashing, [{ key: 'values', label: 'Keys', kind: 'list', hint: '15, 11, 27, 8' }]);
