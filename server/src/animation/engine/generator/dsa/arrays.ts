/**
 * Sorting and searching, from a short sentence, step by step like a teacher's slides: bubble, selection, insertion, merge
 * and quick sort pass by pass; linear and binary search with their pointers. The real algorithm runs on the numbers
 * given — or made up when the sentence only says how many — so every comparison, swap and pointer move is right.
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene } from '../../types.js';
import { keywordScore } from '../analyze.js';
import { bulletScene, M, summaryScene, titleScene } from '../compose.js';
import { registerTemplate, type BuildContext } from '../registry.js';
import { algoOf, radixNumbers, readAsk, seedOf, smallRepeats, sorted, unsorted, type Algo, type DsaAsk } from './read.js';
import { Board, boxSize, dim, glow, label, line, movePointer, paint, pointer, row, slide, slots, swap, title, box, type Row } from './stage.js';

const ROW_Y = 236;
const SORT_MAX = 8;
const SEARCH_MAX = 15;
const list = (a: number[]) => a.join(', ');

/**
 * What the trainer asks, from all their text. The algorithm and the wording (order, "not found" …) can come from anywhere;
 * the data — numbers, how many, what to find, edges, operations — from one place, the first that has it (a field, the
 * script, the topic, the title), since a title often repeats the topic's numbers.
 */
export function askOf(ctx: BuildContext): DsaAsk {
  const fieldText = Object.entries(ctx.fields)
    .filter(([k]) => k !== 'target')
    .map(([, v]) => v)
    .join('\n');
  const srcs = [fieldText, ctx.input.script ?? '', ctx.input.topic, ctx.input.title].filter((s) => s.trim());
  const all = readAsk(srcs.join('\n'));
  const each = srcs.map((s) => readAsk(s, all.algo));
  const first = <K extends keyof DsaAsk>(k: K, has: (v: DsaAsk[K]) => boolean): DsaAsk[K] => each.map((x) => x[k]).find(has) ?? all[k];
  const target = Number(ctx.fields.target);
  // A graph's edges and their weights come together, from the same place.
  const graph = each.find((x) => x.edges.length) ?? all;
  return {
    ...all,
    values: first('values', (v) => !!v),
    count: first('count', (v) => v != null),
    target: ctx.fields.target?.trim() && Number.isFinite(target) ? target : first('target', (v) => v != null),
    size: first('size', (v) => v != null),
    edges: graph.edges,
    weights: graph.weights,
    directed: all.directed || graph.directed,
    start: first('start', (v) => v != null),
    ops: first('ops', (v) => v.length > 0),
    deletes: first('deletes', (v) => v.length > 0),
    word: first('word', (v) => v != null),
  };
}

/** The numbers to use: the ones given, else `count` made up (`make`); at most `max`, with a note when cut. */
export function numbersFor(ctx: BuildContext, ask: DsaAsk, make: (n: number, seed: number) => number[], fallback: number, max: number) {
  const field = ctx.fields.values?.split(/[,\s]+/).map(Number).filter(Number.isFinite);
  let vals = field && field.length >= 2 ? field : ask.values ?? null;
  if (!vals) {
    const n = Math.max(3, Math.min(max, ask.count ?? fallback));
    if (ask.count && ask.count > max) ctx.note(`${ask.count} numbers would make a very long walk-through; ${max} are used.`);
    vals = make(n, seedOf(`${ctx.input.title}|${ctx.input.topic}`));
    ctx.note(`No numbers were given, so these were picked: ${list(vals)}.`);
  } else if (vals.length > max) {
    ctx.note(`Only the first ${max} of the ${vals.length} numbers are used, so every step fits on screen.`);
    vals = vals.slice(0, max);
  }
  return vals;
}

// ───────────── Sorting ─────────────

type Order = 'asc' | 'desc';
/** Out of order for this sort: the left one should come later. */
const wrong = (x: number, y: number, o: Order) => (o === 'asc' ? x > y : x < y);
const sym = (x: number, y: number) => (x > y ? '>' : x < y ? '<' : '=');

function sortHead(b: Board, name: string, sub: string) {
  title(b, name);
  line(b, sub, { x: M, y: 86, w: b.ctx.W - M * 2 }, 200, { size: 20, color: b.ctx.theme.muted });
}
const LABEL_Y = (r: Row) => r.y + r.s + 112;

// ───────────── Stacked rows: the list at every step, one row under the other — as the slides draw it ─────────────

/**
 * Where a stacked-rows scene puts things: the same columns in every row, rows piling down under the heading, and each
 * row's note in a column on its right. The boxes are as big as `rows` rows allow, so one size serves the whole sort.
 */
type Stack = { s: number; xs: number[]; y0: number; pitch: number; noteX: number; noteW: number };
function stackOf(ctx: BuildContext, n: number, rows: number): Stack {
  const top = 156;
  const bottom = ctx.H - 24;
  const rowGap = 14;
  const gap = 12;
  const noteGap = 30;
  const noteW = 340;
  const fitH = Math.floor((bottom - top - (rows - 1) * rowGap) / rows);
  const fitW = Math.floor((ctx.W - M * 2 - noteGap - noteW - (n - 1) * gap) / n);
  const s = Math.max(34, Math.min(76, fitH, fitW));
  const rowW = n * s + (n - 1) * gap;
  const x0 = Math.round((ctx.W - rowW - noteGap - noteW) / 2);
  return { s, xs: Array.from({ length: n }, (_, i) => x0 + i * (s + gap)), y0: top, pitch: s + rowGap, noteX: x0 + rowW + noteGap, noteW };
}
const stackY = (st: Stack, k: number) => st.y0 + k * st.pitch;

type Tone = 'warm' | 'ok' | 'plain';
/** Row k's note, on its right — what happened at that step ("9 > 1 — swap"). It stays with its row unless `end` is set. */
function rowNote(b: Board, st: Stack, k: number, text: string, at: number, tone: Tone, end: number | null = null) {
  const th = b.ctx.theme;
  const h = Math.round(Math.min(st.s, 60) * 0.8);
  return b.add(
    makeObject('rect', { x: st.noteX, y: stackY(st, k) + (st.s - h) / 2, w: st.noteW, h }, {
      name: 'Label',
      start: at,
      end,
      props: { text },
      style: {
        fill: tone === 'warm' ? th.warmWash : tone === 'ok' ? th.accentWash : th.surface,
        stroke: tone === 'warm' ? th.warm : tone === 'ok' ? th.accent : th.line,
        strokeWidth: 2,
        radius: Math.round(h / 2),
        fontSize: h >= 44 ? 20 : 17,
        fontWeight: 700,
        color: tone === 'warm' ? th.warm : tone === 'ok' ? th.accent : th.ink,
      },
      anims: [anim('fadeIn', at, 300)],
    }),
  );
}

/**
 * The next row: row k's numbers copied one row down, in their new order — `src[i]` is where the new row's box i comes from
 * in row k. Boxes that change place move across on the way down, arcing apart (right-movers up, left-movers down) so a
 * swap or a shift is plain to see. `inPlace(i)`: positions shown green (sorted).
 */
function dropRow(b: Board, st: Stack, k: number, values: number[], src: number[], at: number, inPlace: (i: number) => boolean): Row {
  const th = b.ctx.theme;
  const y = stackY(st, k);
  const boxes = values.map((v, i) => {
    const from = src[i]!;
    const o = box(b, v, st.xs[from]!, y, st.s, at, inPlace(i) ? { fill: th.accentWash, stroke: th.accent } : {});
    const dx = st.xs[i]! - st.xs[from]!;
    slide(o, at, dx, st.pitch, dx > 0 ? -st.s * 0.45 : dx < 0 ? st.s * 0.45 : 0, 850);
    return o;
  });
  return { at: boxes, xs: st.xs, y: y + st.pitch, s: st.s };
}

/**
 * Bubble sort: one scene per pass, as the slides draw it — the list in a row and, under it, a new row after every
 * comparison, so the whole pass stays on screen. Each row's pair is tinted, its note on the right ("9 > 1 — swap"); the
 * list after the step drops in as the next row, a swapped pair crossing on the way down; the last row is the pass's
 * result, its largest settling green.
 */
function bubble(ctx: BuildContext, vals: number[], o: Order): Scene[] {
  const th = ctx.theme;
  const a = [...vals];
  const n = a.length;
  const out: Scene[] = [];
  // The first pass has the most rows (n − 1 comparisons, then its result); every pass keeps that size.
  const st = stackOf(ctx, n, n);
  let done = n; // positions from here on are in place
  for (let p = 0; p < n - 1; p++) {
    const b = new Board(ctx);
    sortHead(b, `Pass ${p + 1}`, `Compare neighbours from the left; swap when the left one is ${o === 'asc' ? 'bigger' : 'smaller'}.`);
    const settled = done;
    let r = row(b, a, stackY(st, 0), 200, { s: st.s, xs: st.xs, green: (i) => i >= settled });
    const c = n - 1 - p;
    let swaps = 0;
    for (let j = 0; j < c; j++) {
      const x = a[j]!;
      const y = a[j + 1]!;
      const change = wrong(x, y, o);
      // The pair, tinted for good on this row (the slides' comparison colour) and glowing while it's the step.
      const at = b.next(1000);
      for (const q of [j, j + 1]) {
        paint(r.at[q]!, at, th.warmWash);
        glow(r.at[q]!, at, 1800, th.warm);
      }
      rowNote(b, st, j, `${x} ${sym(x, y)} ${y}  —  ${change ? 'swap' : 'no swap'}`, at, change ? 'warm' : 'plain');
      // The list after this step drops in as the next row — the pair crossing on the way down when they swap.
      const src = a.map((_, i) => i);
      if (change) {
        src[j] = j + 1;
        src[j + 1] = j;
        [a[j], a[j + 1]] = [y, x];
        swaps++;
      }
      r = dropRow(b, st, j, a, src, b.next(900), (i) => i >= settled);
    }
    const at = b.next(700);
    if (!swaps) {
      for (const q of r.at) paint(q, at, th.accentWash);
      rowNote(b, st, c, 'No swaps — sorted', at, 'ok');
      out.push(b.done(`Pass ${p + 1}`, `Pass ${p + 1} makes no swaps, so the list ${list(a)} is sorted.`));
      break;
    }
    done = n - 1 - p;
    paint(r.at[done]!, at, th.accentWash);
    if (done === 1) paint(r.at[0]!, at, th.accentWash);
    rowNote(b, st, c, done === 1 ? 'Sorted — all in place' : `${a[done]} is in its place`, at, 'ok');
    out.push(b.done(`Pass ${p + 1}`, `Pass ${p + 1}: ${swaps} swap${swaps === 1 ? '' : 's'}; ${a[done]} bubbles to the end. The list is now ${list(a)}.`));
    if (done === 1) break;
  }
  return out;
}

/**
 * Selection sort in one scene, the passes stacked as the slides draw them: the list in a row; each pass scans its row
 * (the smallest so far tinted, the note on the right saying each comparison) and ends with the swap it makes; the list
 * after it drops in as the next row — the two swapped numbers crossing on the way down, the placed ones green.
 */
function selection(ctx: BuildContext, vals: number[], o: Order): Scene[] {
  const th = ctx.theme;
  const a = [...vals];
  const n = a.length;
  const best = o === 'asc' ? 'smallest' : 'largest';
  const st = stackOf(ctx, n, n); // the list, then one row after each of the n − 1 passes
  const b = new Board(ctx);
  sortHead(b, 'Selection sort', `Each pass finds the ${best} number of the unsorted part and swaps it to the front of that part.`);
  let r = row(b, a, stackY(st, 0), 200, { s: st.s, xs: st.xs });
  for (let i = 0; i < n - 1; i++) {
    // Row i: the scan. Its note changes with each comparison and ends as the pass's swap.
    let m = i;
    const at0 = b.next(800);
    paint(r.at[i]!, at0, th.warmWash);
    let note = rowNote(b, st, i, `Pass ${i + 1}: ${best} so far ${a[i]}`, at0, 'plain');
    for (let j = i + 1; j < n; j++) {
      const at = b.next(900);
      glow(r.at[j]!, at, 900, th.warm);
      note.end = at;
      if (wrong(a[m]!, a[j]!, o)) {
        note = rowNote(b, st, i, `${a[j]} ${sym(a[j]!, a[m]!)} ${a[m]}  —  new ${best} ${a[j]}`, at, 'warm');
        paint(r.at[m]!, at, th.surface);
        paint(r.at[j]!, at, th.warmWash);
        m = j;
      } else note = rowNote(b, st, i, `${a[j]} ${sym(a[j]!, a[m]!)} ${a[m]}  —  keep ${a[m]}`, at, 'plain');
    }
    const at = b.next(700);
    note.end = at;
    if (m !== i) paint(r.at[i]!, at, th.warmWash);
    rowNote(b, st, i, m !== i ? `Pass ${i + 1}: swap ${a[i]} and ${a[m]}` : `Pass ${i + 1}: ${a[i]} stays`, at, m !== i ? 'warm' : 'plain');
    const src = a.map((_, k) => k);
    if (m !== i) {
      src[i] = m;
      src[m] = i;
      [a[i], a[m]] = [a[m]!, a[i]!];
    }
    r = dropRow(b, st, i, a, src, b.next(900), (k) => k <= i);
  }
  const at = b.next(700);
  for (const q of r.at) paint(q, at, th.accentWash);
  rowNote(b, st, n - 1, 'Sorted — all in place', at, 'ok');
  return [b.done('Selection sort', `Each pass puts the ${best} of the rest in its place: ${list(a)}.`)];
}

/**
 * Insertion sort in one scene, the passes stacked as the slides draw them: the list in a row, the sorted part green;
 * each pass picks the next number on its row and compares it leftwards (the note on the right says each step); the list
 * after it drops in as the next row — the number sliding into its place while the bigger ones shift right.
 */
function insertion(ctx: BuildContext, vals: number[], o: Order): Scene[] {
  const th = ctx.theme;
  const a = [...vals];
  const n = a.length;
  const st = stackOf(ctx, n, n); // the list, then one row after each of the n − 1 passes
  const b = new Board(ctx);
  sortHead(b, 'Insertion sort', 'Each pass takes the next number and inserts it into the sorted part on its left.');
  let r = row(b, a, stackY(st, 0), 200, { s: st.s, xs: st.xs, green: (k) => k === 0 });
  for (let i = 1; i < n; i++) {
    const k = i - 1; // the row this pass works on
    const key = a[i]!;
    const at0 = b.next(800);
    paint(r.at[i]!, at0, th.warmWash);
    glow(r.at[i]!, at0, 1000, th.warm);
    let note = rowNote(b, st, k, `Pass ${i}: insert ${key}`, at0, 'plain');
    let j = i - 1;
    while (j >= 0 && wrong(a[j]!, key, o)) {
      const at = b.next(900);
      glow(r.at[j]!, at, 900, th.warm);
      note.end = at;
      note = rowNote(b, st, k, `${a[j]} ${sym(a[j]!, key)} ${key}  —  shift ${a[j]} right`, at, 'warm');
      j--;
    }
    if (j >= 0) {
      const at = b.next(900);
      glow(r.at[j]!, at, 900, th.accent);
      note.end = at;
      note = rowNote(b, st, k, `${a[j]} ${sym(a[j]!, key)} ${key}  —  stop`, at, 'plain');
    }
    const pos = j + 1;
    const at = b.next(700);
    note.end = at;
    rowNote(b, st, k, pos === i ? `Pass ${i}: ${key} stays` : `Pass ${i}: ${key} goes to index ${pos}`, at, pos === i ? 'plain' : 'warm');
    // The next row: the number at its place, the ones it passed one place to the right.
    const src = a.map((_, q) => q);
    for (let q = i; q > pos; q--) src[q] = q - 1;
    src[pos] = i;
    src.map((q) => a[q]!).forEach((v, q) => (a[q] = v));
    r = dropRow(b, st, k, a, src, b.next(900), (q) => q <= i);
  }
  const at = b.next(700);
  for (const q of r.at) paint(q, at, th.accentWash);
  rowNote(b, st, n - 1, 'Sorted — all in place', at, 'ok');
  return [b.done('Insertion sort', `Each pass inserts one more number into the sorted part: ${list(a)}.`)];
}

/** Merge sort: split into halves down to single numbers, then merge pairs back up — each pick of the smaller front. */
function merge(ctx: BuildContext, vals: number[], o: Order): Scene[] {
  const th = ctx.theme;
  const n = vals.length;
  type Part = { lo: number; hi: number; depth: number };
  const parts: Part[] = [];
  const split = (lo: number, hi: number, depth: number) => {
    parts.push({ lo, hi, depth });
    if (lo >= hi) return;
    const mid = Math.floor((lo + hi) / 2);
    split(lo, mid, depth + 1);
    split(mid + 1, hi, depth + 1);
  };
  split(0, n - 1, 0);
  const D = Math.max(...parts.map((p) => p.depth));
  // A part at depth d: the deepest part holding each index at that depth, for single numbers that stop early.
  const partAt = (i: number, d: number) => parts.filter((p) => p.lo <= i && i <= p.hi && p.depth <= d).sort((x, y) => y.depth - x.depth)[0]!;
  const s = Math.min(64, boxSize(ctx, n));
  const xsAt = (d: number) => {
    const extra = Array.from({ length: n }, (_, i) => (i > 0 && partAt(i, d) !== partAt(i - 1, d) ? 26 : 0));
    return slots(ctx, n, s, 8, extra);
  };
  const rowY = (k: number) => 168 + k * Math.min(112, Math.floor(380 / Math.max(1, D)));
  const out: Scene[] = [];

  // Divide.
  {
    const b = new Board(ctx);
    sortHead(b, 'Divide', 'Split the list in the middle, again and again, until every part has one number.');
    let last: ReturnType<typeof label> | null = null;
    const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain') => {
      if (last) last.end = at;
      last = label(b, text, ctx.H - 96, at, null, tone);
    };
    row(b, vals, rowY(0), 200, { s, xs: xsAt(0), index: false });
    for (let d = 1; d <= D; d++) {
      const at = b.next(900);
      const xs = xsAt(d);
      vals.forEach((v, i) => box(b, v, xs[i]!, rowY(d), s, at).anims.push(anim('slideIn', at, 500, { direction: 'up', distance: 40 })));
      const sizes = parts.filter((p) => p.depth === d).map((p) => vals.slice(p.lo, p.hi + 1).join(' '));
      say(d === D ? 'Every part has one number — one number is already sorted' : `Split: ${sizes.map((x) => `[${x}]`).join('  ')}`, at, d === D ? 'ok' : 'plain');
    }
    out.push(b.done('Divide', `Merge sort keeps splitting ${list(vals)} in half until each part holds one number.`));
  }

  // Merge, from the deepest level up.
  {
    const b = new Board(ctx);
    sortHead(b, 'Merge', `Merge each pair of sorted parts: compare their front numbers and take the ${o === 'asc' ? 'smaller' : 'larger'} one.`);
    let last: ReturnType<typeof label> | null = null;
    const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain') => {
      if (last) last.end = at;
      last = label(b, text, ctx.H - 96, at, null, tone);
    };
    // Rows from the bottom: depth D at the lowest row, the whole list at the top.
    const yOf = (d: number) => rowY(d);
    // The numbers at each depth after its parts are merged: start with the single numbers.
    const cur = [...vals];
    const boxesAt = new Map<number, ReturnType<typeof box>[]>();
    boxesAt.set(D, cur.map((v, i) => box(b, v, xsAt(D)[i]!, yOf(D), s, 200)));
    for (let d = D - 1; d >= 0; d--) {
      const xs = xsAt(d);
      const below = boxesAt.get(d + 1)!;
      const xsBelow = xsAt(d + 1);
      const mine: ReturnType<typeof box>[] = new Array(n);
      // Parts at depth d whose children are at depth d + 1; single-number parts just carry up.
      for (const p of parts.filter((q) => q.depth === d)) {
        if (p.lo === p.hi) {
          const at = b.next(500);
          const c = box(b, cur[p.lo]!, xsBelow[p.lo]!, yOf(d + 1), s, at);
          slide(c, at, xs[p.lo]! - xsBelow[p.lo]!, yOf(d) - yOf(d + 1), 0, 600);
          mine[p.lo] = c;
          continue;
        }
        const mid = Math.floor((p.lo + p.hi) / 2);
        let i = p.lo;
        let j = mid + 1;
        let k = p.lo;
        const merged: number[] = [];
        while (i <= mid || j <= p.hi) {
          // Which side the next number comes from (by side, not by index: i and j can be equal numbers).
          let fromLeft: boolean;
          if (i <= mid && j <= p.hi) {
            const at = b.next(900);
            glow(below[i]!, at, 900, th.warm);
            glow(below[j]!, at, 900, th.warm);
            const left = cur[i]!;
            const right = cur[j]!;
            fromLeft = !wrong(left, right, o);
            say(`${left} ${sym(left, right)} ${right}  —  take ${fromLeft ? left : right}`, at, 'warm');
          } else {
            fromLeft = i <= mid;
            const at = b.next(400);
            say(`Copy the rest: ${cur[fromLeft ? i : j]}`, at, 'plain');
          }
          const take = fromLeft ? i : j;
          const at = b.next(700);
          const c = box(b, cur[take]!, xsBelow[take]!, yOf(d + 1), s, at);
          slide(c, at, xs[k]! - xsBelow[take]!, yOf(d) - yOf(d + 1), 0, 700);
          dim(below[take]!, at, 0.3);
          mine[k] = c;
          merged.push(cur[take]!);
          if (fromLeft) i++;
          else j++;
          k++;
        }
        merged.forEach((v, q) => (cur[p.lo + q] = v));
        const at = b.next(500);
        for (let q = p.lo; q <= p.hi; q++) paint(mine[q]!, at, th.accentWash);
        say(`Merged: [${merged.join(' ')}]`, at, 'ok');
      }
      boxesAt.set(d, mine);
    }
    out.push(b.done('Merge', `Merging the sorted parts back together gives ${list(cur)}.`));
  }
  return out;
}

/** Quick sort (last element as pivot): one scene per partition — smaller numbers move left of the pivot, then it settles. */
function quick(ctx: BuildContext, vals: number[], o: Order): Scene[] {
  const th = ctx.theme;
  const a = [...vals];
  const n = a.length;
  const out: Scene[] = [];
  const placed = new Set<number>();
  const todo: Array<[number, number]> = [[0, n - 1]];
  let calls = 0;
  while (todo.length && calls < 8) {
    const [lo, hi] = todo.shift()!;
    if (lo > hi) continue;
    if (lo === hi) {
      placed.add(lo);
      continue;
    }
    calls++;
    const b = new Board(ctx);
    sortHead(b, `Partition index ${lo}–${hi}`, `Pivot = the last number. Numbers ${o === 'asc' ? 'smaller' : 'larger'} than it go to its left.`);
    const r = row(b, a, ROW_Y, 200, { green: (k) => placed.has(k) });
    for (let k = 0; k < n; k++) if (k < lo || k > hi) dim(r.at[k]!, 200, placed.has(k) ? 0.55 : 0.3, 1);
    let last: ReturnType<typeof label> | null = null;
    const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain') => {
      if (last) last.end = at;
      last = label(b, text, LABEL_Y(r) + 58, at, null, tone);
    };
    const pv = a[hi]!;
    const at0 = b.next(800);
    paint(r.at[hi]!, at0, th.warmWash);
    say(`Pivot = ${pv}`, at0, 'warm');
    // i: the end of the "goes left of the pivot" part — before the part to begin with, shown once it moves in.
    let i = lo - 1;
    let iP: ReturnType<typeof pointer> | null = null;
    const jP = pointer(b, 'j', r, lo, at0, th.accent, 'over');
    for (let j = lo; j < hi; j++) {
      const at = b.next(1000);
      movePointer(jP, r, j, at);
      glow(r.at[j]!, at, 1100, th.warm);
      if (!wrong(a[j]!, pv, o)) {
        i++;
        if (!iP) iP = pointer(b, 'i', r, i, at + 250, th.ink);
        else movePointer(iP, r, i, at + 250);
        if (i !== j) {
          say(`${a[j]} ${sym(a[j]!, pv)} ${pv}  —  i = ${i}, swap ${a[i]} and ${a[j]}`, at, 'warm');
          swap(r, i, j, b.next(900));
          [a[i], a[j]] = [a[j]!, a[i]!];
        } else say(`${a[j]} ${sym(a[j]!, pv)} ${pv}  —  i = ${i}, already in place`, at, 'plain');
      } else say(`${a[j]} ${sym(a[j]!, pv)} ${pv}  —  leave it`, at, 'plain');
    }
    const at = b.next(900);
    const p = i + 1;
    if (p !== hi) {
      say(`Put the pivot ${pv} at index ${p}: swap with ${a[p]}`, at, 'warm');
      swap(r, p, hi, at + 200);
      [a[p], a[hi]] = [a[hi]!, a[p]!];
    } else say(`The pivot ${pv} is already at index ${p}`, at, 'plain');
    const at2 = b.next(600);
    paint(r.at[p]!, at2, th.accentWash);
    say(`${pv} is in its final place`, at2, 'ok');
    placed.add(p);
    out.push(b.done(`Partition ${lo}–${hi}`, `Partitioning index ${lo} to ${hi} around ${pv} puts it at index ${p}. The list is now ${list(a)}.`));
    todo.unshift([p + 1, hi]);
    todo.unshift([lo, p - 1]);
  }
  if (todo.some(([l, h]) => l < h)) ctx.note('Only the first 8 partitions are shown as scenes.');
  // Whatever is left is sorted too (single numbers); finish with the sorted list.
  const fin = [...vals].sort((x, y) => (o === 'asc' ? x - y : y - x));
  const b = new Board(ctx);
  sortHead(b, 'Sorted', 'Every pivot ended in its final place, so the whole list is sorted.');
  const r = row(b, fin, ROW_Y, 200, { green: () => true });
  void r;
  label(b, `Sorted: ${list(fin)}`, LABEL_Y(r), b.next(600), null, 'ok');
  out.push(b.done('Sorted', `The sorted list is ${list(fin)}.`));
  return out;
}

/** Counting sort: a count box for every value; add 1 per number; then write each value out as many times as counted. */
function counting(ctx: BuildContext, vals: number[], o: Order): Scene[] {
  const th = ctx.theme;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const range = hi - lo + 1;
  const counts = new Array<number>(range).fill(0);
  const out: Scene[] = [];
  const cs = Math.min(62, boxSize(ctx, range));
  const cxs = slots(ctx, range, cs, 8);
  const s = Math.min(66, boxSize(ctx, vals.length));
  const countRow = (b: Board, y: number, at: number, look: (i: number) => { fill?: string; stroke?: string } = () => ({})) => {
    line(b, 'value', { x: cxs[0]! - 90, y: y - 30, w: 80 }, at, { size: 15, color: th.muted, align: 'right', weight: 600 });
    line(b, 'count', { x: cxs[0]! - 90, y: y + cs / 2 - 13, w: 80 }, at, { size: 15, color: th.muted, align: 'right', weight: 600 });
    cxs.forEach((x, i) => line(b, String(lo + i), { x, y: y - 30, w: cs, h: 26 }, at, { size: 16, color: th.muted, align: 'center', weight: 600 }));
    return cxs.map((x, i) => box(b, counts[i]!, x, y, cs, at, look(i)));
  };
  {
    const b = new Board(ctx);
    sortHead(b, 'Count each value', `One count box for every value from ${lo} to ${hi}; add 1 for each number in the list.`);
    const r = row(b, vals, 196, 200, { s });
    const y = 390;
    const cells = countRow(b, y, 200);
    let last: ReturnType<typeof label> | null = null;
    const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
      if (last) last.end = at;
      last = label(b, text, ctx.H - 110, at, null, tone);
    };
    vals.forEach((v, i) => {
      const at = b.next(800);
      const k = v - lo;
      glow(r.at[i]!, at, 900, th.warm);
      counts[k]!++;
      cells[k]!.end = at;
      cells[k] = box(b, counts[k]!, cxs[k]!, y, cs, at, { fill: th.warmWash, stroke: th.warm });
      glow(cells[k]!, at, 900, th.warm);
      say(`${v}: count of ${v} becomes ${counts[k]}`, at);
    });
    say(`Counts done: ${counts.map((c, i) => (c ? `${lo + i}×${c}` : '')).filter(Boolean).join(', ')}`, b.next(700), 'ok');
    out.push(b.done('Count', `Counted how often each value appears in ${list(vals)}.`));
  }
  {
    const b = new Board(ctx);
    sortHead(b, 'Write the values out', `Go through the values ${o === 'asc' ? 'smallest to largest' : 'largest to smallest'}: write each one as many times as it was counted.`);
    const y = 196;
    const cells = countRow(b, y, 200, (i) => (counts[i] ? { fill: th.warmWash, stroke: th.warm } : {}));
    const oy = 420;
    const oxs = slots(ctx, vals.length, s, 12);
    oxs.forEach((x, i) => line(b, String(i), { x, y: oy - 30, w: s, h: 26 }, 200, { size: 16, color: th.muted, align: 'center', weight: 600 }));
    let last: ReturnType<typeof label> | null = null;
    const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
      if (last) last.end = at;
      last = label(b, text, ctx.H - 110, at, null, tone);
    };
    const idx = Array.from({ length: range }, (_, i) => i);
    let k = 0;
    const sortedVals: number[] = [];
    for (const i of o === 'asc' ? idx : idx.reverse()) {
      if (!counts[i]) continue;
      const at = b.next(900);
      glow(cells[i]!, at, 1000, th.accent);
      for (let c = 0; c < counts[i]!; c++) {
        const ob = box(b, lo + i, cxs[i]! + (cs - s) / 2, y, s, at + c * 160, { fill: th.accentWash, stroke: th.accent });
        slide(ob, at + c * 160, oxs[k]! - (cxs[i]! + (cs - s) / 2), oy - y, 0, 650);
        sortedVals.push(lo + i);
        k++;
      }
      paint(cells[i]!, at + 300, th.surface);
      say(`${lo + i} was counted ${counts[i]} time${counts[i] === 1 ? '' : 's'} — write it ${counts[i] === 1 ? 'once' : `${counts[i]} times`}`, at, 'ok');
    }
    say(`Sorted: ${list(sortedVals)}`, b.next(700), 'ok');
    out.push(b.done('Write out', `Writing the counted values out gives ${list(sortedVals)}.`));
  }
  return out;
}

/** Radix sort (least significant digit first): bucket by the ones digit, collect, then by tens, then hundreds. */
function radix(ctx: BuildContext, vals: number[], o: Order): Scene[] {
  const th = ctx.theme;
  const out: Scene[] = [];
  let cur = vals.map((v) => Math.abs(Math.round(v)));
  if (cur.some((v, i) => v !== vals[i])) ctx.note('Radix sort here works on whole numbers that are not negative, so the numbers were made that.');
  const digits = String(Math.max(...cur)).length;
  const place = ['ones', 'tens', 'hundreds', 'thousands', 'ten-thousands'];
  const bw = 92;
  const bh = 44;
  const bucketW = Math.min(104, Math.floor((ctx.W - M * 2 - 9 * 12) / 10));
  const bxs = slots(ctx, 10, bucketW, 12);
  const floor = ctx.H - 132;
  for (let p = 0; p < digits; p++) {
    const b = new Board(ctx);
    sortHead(b, `Pass ${p + 1}: by the ${place[p]} digit`, 'Drop each number into the bucket of that digit (0–9), then collect the buckets in order.');
    const n = cur.length;
    const xs = slots(ctx, n, bw, 10);
    const rowY = 150;
    const bucketTop = 282;
    // The buckets: a column each, its digit underneath.
    bxs.forEach((x, d) => {
      b.add(makeObject('rect', { x, y: bucketTop, w: bucketW, h: floor - bucketTop + bh + 6 }, { name: `Bucket ${d}`, start: 200, props: {}, style: { fill: th.background, stroke: th.line, strokeWidth: 2, radius: 8, dash: true }, anims: [anim('fadeIn', 200, 300)] }));
      line(b, String(d), { x, y: floor + bh + 12, w: bucketW, h: 26 }, 200, { size: 18, weight: 700, color: th.muted, align: 'center' });
    });
    const items = cur.map((v, i) => {
      const ob = box(b, v, xs[i]!, rowY, bh, 200);
      ob.w = bw;
      return ob;
    });
    const at0 = new Map<number, { x: number; y: number }>();
    let last: ReturnType<typeof label> | null = null;
    const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
      if (last) last.end = at;
      last = label(b, text, 212, at, null, tone);
    };
    const stacks: number[][] = Array.from({ length: 10 }, () => []);
    cur.forEach((v, i) => {
      const at = b.next(900);
      const d = Math.floor(v / 10 ** p) % 10;
      glow(items[i]!, at, 800, th.warm);
      const k = stacks[d]!.length;
      stacks[d]!.push(i);
      const tx = bxs[d]! + (bucketW - bw) / 2;
      const ty = floor - k * (bh + 6);
      slide(items[i]!, at + 150, tx - xs[i]!, ty - rowY, 0, 700);
      at0.set(i, { x: tx, y: ty });
      say(`${v}: ${place[p]} digit is ${d} — bucket ${d}`, at);
    });
    const at = b.next(1400);
    const order = o === 'asc' ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
    const next: number[] = [];
    let k = 0;
    for (const d of order)
      for (const i of stacks[d]!) {
        const from = at0.get(i)!;
        slide(items[i]!, at + k * 90, xs[k]! - from.x, rowY - from.y, 0, 700);
        next.push(cur[i]!);
        k++;
      }
    say(`Collect buckets ${o === 'asc' ? '0 to 9' : '9 to 0'}: ${list(next)}`, at, 'ok');
    cur = next;
    out.push(b.done(`Pass ${p + 1}`, `After sorting by the ${place[p]} digit: ${list(cur)}.`));
  }
  return out;
}

const SORTS: Partial<Record<Algo, { name: string; idea: string[]; run: (ctx: BuildContext, v: number[], o: Order) => Scene[]; cost: string[] }>> = {
  counting: {
    name: 'Counting sort',
    idea: ['Works for whole numbers in a small range.', 'Count how many times each value appears.', 'Then write each value out, in order, as many times as it was counted.', 'No comparisons between numbers at all.'],
    run: counting,
    cost: ['O(n + k): n numbers, k possible values.', 'Needs O(k) extra memory for the counts.', 'Best when k is small.'],
  },
  radix: {
    name: 'Radix sort',
    idea: ['Sort by one digit at a time, starting from the ones digit.', 'Put each number in the bucket of its digit (0–9).', 'Collect the buckets in order — keeping the order inside each bucket.', 'After the last digit, the list is sorted.'],
    run: radix,
    cost: ['O(d × (n + 10)): d digits, n numbers.', 'No comparisons between numbers.', 'Needs extra memory for the buckets.'],
  },
  bubble: {
    name: 'Bubble sort',
    idea: ['Compare each pair of neighbours, left to right.', 'Swap them when they are in the wrong order.', 'After each pass the largest remaining number has bubbled to the end.', 'Stop when a pass makes no swaps.'],
    run: bubble,
    cost: ['Up to n − 1 passes, each comparing neighbours: about n*n / 2 comparisons — O(n^2).', 'An already sorted list needs one pass — O(n).', 'It sorts in place: O(1) extra memory.'],
  },
  selection: {
    name: 'Selection sort',
    idea: ['Find the smallest number in the unsorted part.', 'Swap it to the front of the unsorted part.', 'The sorted part grows by one each pass.'],
    run: selection,
    cost: ['Always about n*n / 2 comparisons — O(n^2).', 'At most n − 1 swaps.', 'It sorts in place: O(1) extra memory.'],
  },
  insertion: {
    name: 'Insertion sort',
    idea: ['The left part is always sorted.', 'Take the next number out.', 'Shift every bigger number in the left part one place right.', 'Drop the number into the gap.'],
    run: insertion,
    cost: ['Worst case about n*n / 2 shifts — O(n^2).', 'Nearly sorted lists are fast — close to O(n).', 'It sorts in place: O(1) extra memory.'],
  },
  merge: {
    name: 'Merge sort',
    idea: ['Divide: split the list in half until each part has one number.', 'Conquer: one number on its own is sorted.', 'Merge: join two sorted parts by repeatedly taking the smaller front number.'],
    run: merge,
    cost: ['log2 n levels of splitting, n work to merge each level — O(n log n) always.', 'It needs O(n) extra memory for merging.'],
  },
  quick: {
    name: 'Quick sort',
    idea: ['Pick a pivot (here: the last number).', 'Partition: move smaller numbers to its left, larger to its right.', 'The pivot is now in its final place.', 'Quick sort the left part and the right part the same way.'],
    run: quick,
    cost: ['On average O(n log n).', 'Worst case (already sorted, last pivot) O(n^2).', 'In place: O(log n) extra memory for the recursion.'],
  },
};

function buildSorting(ctx: BuildContext): Scene[] {
  const ask = askOf(ctx);
  let algo = ask.algo && SORTS[ask.algo] ? ask.algo : 'bubble';
  const make = algo === 'counting' ? smallRepeats : algo === 'radix' ? (n: number) => radixNumbers(n) : unsorted;
  let vals = numbersFor(ctx, ask, make, algo === 'bubble' ? 5 : algo === 'radix' ? 8 : algo === 'counting' ? 8 : 6, algo === 'radix' || algo === 'counting' ? 10 : SORT_MAX);
  if (algo === 'counting' && (Math.max(...vals) - Math.min(...vals) > 15 || vals.some((v) => !Number.isInteger(v)))) {
    ctx.note('Counting sort needs whole numbers in a small range; these spread too far, so radix sort is shown instead.');
    algo = 'radix';
    vals = vals.map((v) => Math.abs(Math.round(v)));
  }
  const S = SORTS[algo]!;
  const o = ask.order;
  const fin = [...vals].sort((x, y) => (o === 'asc' ? x - y : y - x));
  const intro = bulletScene(ctx, 'The idea', `${S.name} — the idea`, S.idea);
  const start = (() => {
    const b = new Board(ctx);
    sortHead(b, `Sort ${list(vals)}`, `${S.name}, ${o === 'asc' ? 'smallest to largest' : 'largest to smallest'} — step by step.`);
    row(b, vals, ROW_Y, 200);
    return b.done('The list', `We sort ${list(vals)} with ${S.name.toLowerCase()}.`);
  })();
  const body = S.run(ctx, vals, o);
  const cost = ctx.input.level !== 'BEGINNER' ? [bulletScene(ctx, 'Cost', 'How much work?', S.cost)] : [];
  return [titleScene(ctx, ctx.input.title || S.name, `${S.name} on ${list(vals)}, step by step`), intro, start, ...body, ...cost, summaryScene(ctx, [`Sorted: ${list(fin)}.`, ...S.idea.slice(0, 2)])];
}

// ───────────── Searching ─────────────

function linear(ctx: BuildContext, vals: number[], target: number): Scene[] {
  const th = ctx.theme;
  const b = new Board(ctx);
  title(b, `Linear search for ${target}`);
  line(b, 'Check each number from the left until one matches.', { x: M, y: 86, w: ctx.W - M * 2 }, 200, { size: 20, color: th.muted });
  const r = row(b, vals, ROW_Y, 200);
  let last: ReturnType<typeof label> | null = null;
  const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain') => {
    if (last) last.end = at;
    last = label(b, text, LABEL_Y(r), at, null, tone);
  };
  const at0 = b.next(700);
  const p = pointer(b, 'i', r, 0, at0, th.accent);
  say(`Start at index 0`, at0, 'plain');
  let found = -1;
  for (let i = 0; i < vals.length; i++) {
    const at = b.next(1000);
    if (i > 0) movePointer(p, r, i, at);
    if (vals[i] === target) {
      paint(r.at[i]!, at + 300, th.accentWash);
      glow(r.at[i]!, at, 1400, th.accent);
      say(`a[${i}] = ${vals[i]} = ${target}  —  found at index ${i}`, at, 'ok');
      found = i;
      break;
    }
    glow(r.at[i]!, at, 1000, th.warm);
    say(`a[${i}] = ${vals[i]}, not ${target}  —  next`, at, 'plain');
    dim(r.at[i]!, at + 900, 0.45);
  }
  if (found < 0) say(`Reached the end — ${target} is not in the list`, b.next(800), 'warm');
  return [b.done('Searching', found >= 0 ? `${target} is found at index ${found} after ${found + 1} checks.` : `${target} is not in the list: all ${vals.length} numbers were checked.`)];
}

function binary(ctx: BuildContext, vals: number[], target: number): Scene[] {
  const th = ctx.theme;
  const b = new Board(ctx);
  title(b, `Binary search for ${target}`);
  line(b, 'The list is sorted: look at the middle, then keep only the half that can hold the number.', { x: M, y: 86, w: ctx.W - M * 2 }, 200, { size: 20, color: th.muted });
  const r = row(b, vals, ROW_Y + 30, 200);
  let last: ReturnType<typeof label> | null = null;
  const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain') => {
    if (last) last.end = at;
    last = label(b, text, LABEL_Y(r) + 64, at, null, tone);
  };
  let lo = 0;
  let hi = vals.length - 1;
  const at0 = b.next(800);
  const loP = pointer(b, 'low', r, lo, at0, th.accent);
  const hiP = pointer(b, 'high', r, hi, at0, th.warm, 'under', 1);
  say(`low = 0, high = ${hi}`, at0, 'plain');
  let mP: ReturnType<typeof pointer> | null = null;
  let found = -1;
  let steps = 0;
  while (lo <= hi) {
    steps++;
    const mid = Math.floor((lo + hi) / 2);
    const at = b.next(1000);
    if (!mP) mP = pointer(b, 'mid', r, mid, at, th.ink, 'over');
    else movePointer(mP, r, mid, at);
    glow(r.at[mid]!, at, 2200, th.warm);
    say(`mid = (${lo} + ${hi}) / 2 = ${mid}`, at, 'plain');
    const at2 = b.next(1000);
    const v = vals[mid]!;
    if (v === target) {
      paint(r.at[mid]!, at2, th.accentWash);
      say(`a[${mid}] = ${v} = ${target}  —  found at index ${mid}`, at2, 'ok');
      found = mid;
      break;
    }
    if (v < target) {
      say(`a[${mid}] = ${v} < ${target}  —  go right: low = ${mid + 1}`, at2, 'warm');
      for (let k = lo; k <= mid; k++) dim(r.at[k]!, at2 + 300);
      lo = mid + 1;
      if (lo < vals.length) movePointer(loP, r, lo, at2 + 300);
    } else {
      say(`a[${mid}] = ${v} > ${target}  —  go left: high = ${mid - 1}`, at2, 'warm');
      for (let k = mid; k <= hi; k++) dim(r.at[k]!, at2 + 300);
      hi = mid - 1;
      if (hi >= 0) movePointer(hiP, r, hi, at2 + 300);
    }
  }
  if (found < 0) say(`low > high  —  ${target} is not in the list`, b.next(800), 'warm');
  return [b.done('Searching', found >= 0 ? `${target} is found at index ${found} in ${steps} step${steps === 1 ? '' : 's'}.` : `${target} is not in the list — found out in ${steps} steps.`)];
}

function buildSearching(ctx: BuildContext): Scene[] {
  const ask = askOf(ctx);
  const isBinary = ask.algo === 'binary' || (!ask.algo && /binary/i.test(ctx.a.lower));
  const seed = seedOf(`${ctx.input.title}|${ctx.input.topic}`);
  let vals = numbersFor(ctx, ask, isBinary ? sorted : unsorted, isBinary ? 9 : 7, SEARCH_MAX);
  if (isBinary && vals.some((v, i) => i > 0 && v < vals[i - 1]!)) {
    vals = [...vals].sort((a, b) => a - b);
    ctx.note('Binary search needs a sorted list, so the numbers were sorted first.');
  }
  // Not the first middle (binary) / not the first number (linear), so the search takes a few steps.
  const k = isBinary ? Math.max(0, Math.round(vals.length * 0.3) - (vals.length % 2 ? 0 : 1)) : Math.min(vals.length - 1, Math.max(1, Math.round(vals.length * 0.6)));
  let target = ask.target;
  if (target != null && ask.values == null && !ask.missing && !vals.includes(target)) {
    // Made-up numbers, a number asked for: it goes among them, so it can be found.
    vals[k] = target;
    if (isBinary) vals = [...new Set(vals)].sort((x, y) => x - y);
  }
  if (target == null) {
    // "not found": a number between two of them (the made-up gaps are at least 2), so the search really fails.
    target = ask.missing ? (isBinary ? vals[k]! + 1 : Math.max(...vals) + 3) : vals[k]!;
    while (ask.missing && vals.includes(target)) target += 1;
    ctx.note(`No number to find was given, so ${target} is searched for.`);
  }
  void seed;
  const name = isBinary ? 'Binary search' : 'Linear search';
  const idea = isBinary
    ? ['Works only on a sorted list.', 'Look at the middle number.', 'If the number you want is bigger, keep the right half; if smaller, the left half.', 'Repeat until it is found or nothing is left.']
    : ['Start at the first number.', 'Compare each number with the one you want.', 'Stop when they match — or at the end of the list.'];
  const body = isBinary ? binary(ctx, vals, target) : linear(ctx, vals, target);
  const cost = ctx.input.level !== 'BEGINNER' ? [bulletScene(ctx, 'Cost', 'How many checks?', isBinary ? ['Each step halves the range: at most about log2 n checks — O(log n).', `For ${vals.length} numbers that is at most ${Math.floor(Math.log2(vals.length)) + 1} checks.`] : ['Worst case every number is checked — O(n).', 'It works on unsorted lists too.'])] : [];
  return [titleScene(ctx, ctx.input.title || name, `${name} for ${target} in ${list(vals)}`), bulletScene(ctx, 'The idea', `${name} — the idea`, idea), ...body, ...cost, summaryScene(ctx, [isBinary ? 'Binary search halves the range at every step.' : 'Linear search checks the numbers one by one.', ...idea.slice(0, 2)])];
}

// ───────────── Two pointers ─────────────

/**
 * Two pointers, one at each end, walking towards each other: a pair with a given sum in a sorted list (too small: left
 * moves right; too big: right moves left), reversing a list (swap, then both step in), or checking a palindrome.
 */
function buildTwoPointers(ctx: BuildContext): Scene[] {
  const th = ctx.theme;
  const ask = askOf(ctx);
  const text = [ctx.input.title, ctx.input.topic, ctx.input.script ?? ''].join(' ').toLowerCase();
  const mode = /palindrome/.test(text) ? 'palindrome' : /\breverse/.test(text) ? 'reverse' : 'pair';
  const b = new Board(ctx);
  let last: ReturnType<typeof label> | null = null;
  // Below both pointer lanes (R sits one lane lower than L so the two never overlap when they meet).
  let ly = ROW_Y + 210;
  const say = (text: string, at: number, tone: 'warm' | 'ok' | 'plain' = 'plain') => {
    if (last) last.end = at;
    last = label(b, text, ly, at, null, tone);
  };
  let summary: string;
  let idea: string[];
  let sub: string;
  if (mode === 'palindrome') {
    const word = (ask.word ?? (ask.values ? ask.values.join('') : null) ?? 'racecar').slice(0, 14);
    if (!ask.word && !ask.values) ctx.note('No word was given, so "racecar" is checked.');
    const chars = [...word.toUpperCase()];
    sortHead(b, `Is "${word}" a palindrome?`, 'Compare the letters at both ends; if they match, step both pointers in.');
    const r = row(b, chars, ROW_Y, 200);
    ly = LABEL_Y(r) + 58;
    let L = 0;
    let Rr = chars.length - 1;
    const at0 = b.next(800);
    const lp = pointer(b, 'L', r, L, at0, th.accent);
    const rp = pointer(b, 'R', r, Rr, at0, th.warm, 'under', 1);
    say(`L = 0, R = ${Rr}`, at0);
    let ok = true;
    while (L < Rr) {
      const at = b.next(900);
      movePointer(lp, r, L, at);
      movePointer(rp, r, Rr, at);
      glow(r.at[L]!, at, 900, th.warm);
      glow(r.at[Rr]!, at, 900, th.warm);
      if (chars[L] === chars[Rr]) {
        paint(r.at[L]!, at + 300, th.accentWash);
        paint(r.at[Rr]!, at + 300, th.accentWash);
        say(`${chars[L]} = ${chars[Rr]} — match, step both in`, at, 'ok');
        L++;
        Rr--;
      } else {
        paint(r.at[L]!, at + 300, th.warmWash);
        paint(r.at[Rr]!, at + 300, th.warmWash);
        say(`${chars[L]} and ${chars[Rr]} differ — not a palindrome`, at, 'warm');
        ok = false;
        break;
      }
    }
    if (ok) say(`The pointers met — "${word}" is a palindrome`, b.next(700), 'ok');
    summary = ok ? `"${word}" reads the same both ways.` : `"${word}" is not a palindrome.`;
    sub = `Palindrome check of "${word}"`;
    idea = ['L starts at the first letter, R at the last.', 'If they match, move L right and R left.', 'A mismatch: not a palindrome. If they meet: it is one.'];
  } else if (mode === 'reverse') {
    const vals = numbersFor(ctx, ask, unsorted, 6, 10);
    sortHead(b, `Reverse ${list(vals)}`, 'Swap the two ends, then step both pointers in, until they meet.');
    const r = row(b, vals, ROW_Y, 200);
    ly = LABEL_Y(r) + 58;
    const a = [...vals];
    let L = 0;
    let Rr = a.length - 1;
    const at0 = b.next(800);
    const lp = pointer(b, 'L', r, L, at0, th.accent);
    const rp = pointer(b, 'R', r, Rr, at0, th.warm, 'under', 1);
    say(`L = 0, R = ${Rr}`, at0);
    while (L < Rr) {
      const at = b.next(1100);
      movePointer(lp, r, L, at);
      movePointer(rp, r, Rr, at);
      say(`Swap a[${L}] = ${a[L]} and a[${Rr}] = ${a[Rr]}`, at, 'warm');
      swap(r, L, Rr, at + 250);
      [a[L], a[Rr]] = [a[Rr]!, a[L]!];
      paint(r.at[L]!, at + 900, th.accentWash);
      paint(r.at[Rr]!, at + 900, th.accentWash);
      L++;
      Rr--;
    }
    if (L === Rr) paint(r.at[L]!, b.t, th.accentWash);
    say(`The pointers met — reversed: ${list(a)}`, b.next(700), 'ok');
    summary = `Reversed: ${list(a)}.`;
    sub = `Reversing ${list(vals)} in place`;
    idea = ['L starts at the first number, R at the last.', 'Swap a[L] and a[R], then move L right and R left.', 'Stop when they meet — about n / 2 swaps, no extra list.'];
  } else {
    let vals = numbersFor(ctx, ask, sorted, 8, 12);
    if (vals.some((v, i) => i > 0 && v < vals[i - 1]!)) {
      vals = [...vals].sort((x, y) => x - y);
      ctx.note('The pair-sum method needs a sorted list, so the numbers were sorted first.');
    }
    const target = ask.target ?? (ask.missing ? vals[0]! + vals[1]! - 1 : vals[1]! + vals[vals.length - 3]!);
    if (ask.target == null) ctx.note(`No sum was given, so the pair adding up to ${target} is searched for.`);
    sortHead(b, `Find two numbers that add up to ${target}`, 'The list is sorted. Sum the two ends: too small — move L right; too big — move R left.');
    const r = row(b, vals, ROW_Y, 200);
    ly = LABEL_Y(r) + 58;
    let L = 0;
    let Rr = vals.length - 1;
    const at0 = b.next(800);
    const lp = pointer(b, 'L', r, L, at0, th.accent);
    const rp = pointer(b, 'R', r, Rr, at0, th.warm, 'under', 1);
    say(`L = 0, R = ${Rr}`, at0);
    let found = false;
    while (L < Rr) {
      const at = b.next(1000);
      movePointer(lp, r, L, at);
      movePointer(rp, r, Rr, at);
      glow(r.at[L]!, at, 900, th.warm);
      glow(r.at[Rr]!, at, 900, th.warm);
      const sum = vals[L]! + vals[Rr]!;
      if (sum === target) {
        paint(r.at[L]!, at + 300, th.accentWash);
        paint(r.at[Rr]!, at + 300, th.accentWash);
        say(`${vals[L]} + ${vals[Rr]} = ${sum} — found the pair`, at, 'ok');
        found = true;
        break;
      }
      if (sum < target) {
        say(`${vals[L]} + ${vals[Rr]} = ${sum} < ${target} — too small, move L right`, at, 'warm');
        L++;
      } else {
        say(`${vals[L]} + ${vals[Rr]} = ${sum} > ${target} — too big, move R left`, at, 'warm');
        Rr--;
      }
    }
    if (!found) say(`The pointers met — no two numbers add up to ${target}`, b.next(700), 'warm');
    summary = found ? `${vals[L]} + ${vals[Rr]} = ${target}.` : `No pair adds up to ${target}.`;
    sub = `A pair with sum ${target} in ${list(vals)}`;
    idea = ['Needs a sorted list.', 'L at the smallest number, R at the largest.', 'Sum too small: move L right (a bigger number). Too big: move R left.', 'Each step rules one number out — O(n), not O(n^2).'];
  }
  return [
    titleScene(ctx, ctx.input.title || 'Two pointers', sub),
    bulletScene(ctx, 'The idea', 'Two pointers — the idea', idea),
    b.done('Two pointers', summary),
    summaryScene(ctx, [summary, 'Two pointers walk in from both ends — one pass, O(n).', 'No extra list is needed.']),
  ];
}

// ───────────── Registration ─────────────

registerTemplate({
  id: 'two-pointers',
  name: 'Two pointers',
  category: 'programming',
  description: 'Two pointers walking in from both ends: a pair with a given sum in a sorted list, reversing a list, or a palindrome check — every move one click.',
  keywords: ['two pointers', 'two pointer', 'pair sum', 'two sum', 'palindrome', 'reverse array'],
  strong: ['two pointers', 'two pointer', 'two sum', 'palindrome'],
  fields: [{ key: 'values', label: 'Numbers (or a word)', kind: 'list', hint: '1, 2, 4, 7, 11, 15' }],
  match: (a, i) => (algoOf([i.title, i.topic, i.script ?? ''].join('\n')) === 'twopointer' ? 20 : keywordScore(a, i.title, ['two pointers', 'two pointer', 'two sum'])),
  build: buildTwoPointers,
});

const sortWords =['sort', 'sorting', 'bubble sort', 'selection sort', 'insertion sort', 'merge sort', 'quick sort', 'quicksort', 'sorting algorithm'];
const searchWords = ['search', 'searching', 'linear search', 'binary search', 'sequential search'];
const textOf = (i: { title: string; topic: string; script?: string | null }) => [i.title, i.topic, i.script ?? ''].join('\n');

registerTemplate({
  id: 'sorting',
  name: 'Sorting algorithms',
  category: 'programming',
  description: 'Bubble, selection, insertion, merge or quick sort on the numbers given — or made up from "with 5 numbers" — pass by pass: every comparison and swap one click at a time, numbers sliding into place.',
  keywords: sortWords,
  strong: ['bubble sort', 'selection sort', 'insertion sort', 'merge sort', 'quick sort', 'quicksort', 'sorting algorithm'],
  fields: [{ key: 'values', label: 'Numbers to sort', kind: 'list', hint: '7, 9, 1, 4, 2' }],
  match: (a, i) => (['bubble', 'selection', 'insertion', 'merge', 'quick', 'counting', 'radix'].includes(algoOf(textOf(i)) ?? '') ? 20 : keywordScore(a, i.title, sortWords)),
  build: buildSorting,
});

registerTemplate({
  id: 'searching',
  name: 'Searching algorithms',
  category: 'programming',
  description: 'Linear search checking each number, or binary search with low, mid and high pointers halving a sorted list — on the numbers and target given, or made up.',
  keywords: searchWords,
  strong: ['linear search', 'binary search', 'sequential search'],
  fields: [
    { key: 'values', label: 'Numbers', kind: 'list', hint: '6, 13, 14, 25, 33, 43, 51' },
    { key: 'target', label: 'Number to find', kind: 'number', hint: '33' },
  ],
  match: (a, i) => (['binary', 'linear'].includes(algoOf(textOf(i)) ?? '') ? 20 : keywordScore(a, i.title, searchWords)),
  build: buildSearching,
});
