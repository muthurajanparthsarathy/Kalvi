/**
 * A traced program (python.ts) → editable scenes: the program typed in; then the run, one step at a time — the line
 * that runs lit up, the list item it reads lit up, every variable's box changing as it changes, the working written out
 * underneath ("product = 10 × 4 = 40") and the output appearing; then a table of every pass; then the result. Every
 * value comes from the trace, so it is exactly what the program computes. Each step is a pause point for the
 * step-through player.
 *
 * Asked for no code ("no code", "code venam"), the same run is shown with no code anywhere — like a slide build-up: the
 * boxes and lists changing, and each step said in words ("remainder of 8 ÷ 2 = 0 — yes"); the program stays hidden.
 */
import { anim, makeObject } from '../../factory.js';
import type { Scene, SceneObject } from '../../types.js';
import { clean } from '../analyze.js';
import { bulletScene, heading, M, readMs, scene, titleScene } from '../compose.js';
import type { BuildContext } from '../registry.js';
import { human, type Trace, type TraceStep, type VarView } from './python.js';

export type ProgramInfo = { title: string; summary: string; code: string };
/** A teacher's picture: the name a program uses for it ("apple"), its uploaded asset, its size when known. */
export type Picture = { name: string; assetId: string; w: number | null; h: number | null };

// Words that say there is something to work out — a program can show it step by step.
const WORK = /\b(?:loops?|looping|iterat\w*|for each|while|sum|sums|summing|total|add|adding|addition|multipl\w*|product|factorial|fibonacci|largest|smallest|biggest|greatest|maximum|minimum|max|min|average|mean|count|counting|reverse|reversing|palindrome|prime|primes|even|odd|squares?|cubes?|times table|multiplication table|sort|sorting|sorted|search|searching|find|finding|calculate|calculating|compute|computing|digits?|gcd|hcf|lcm|power|swap|swapping|vowels?|consonants?|pattern|frequency|occurrences?|convert\w*|conversion|binary|decimal|octal|hexa?\w*|celsius|fahrenheit|interest|percentage|percent|area|perimeter|discount|bill|grade|step by step|kootu|koottu|perukku|ennu|periya|siriya|kazhi|vaghu|sarasari|kandupidi)\b/i;

/**
 * Whether a request may have something to work out — a word for it, a number or a quoted word ("convert 13 to binary",
 * "count the letters in 'banana'"). The AI then writes a program for it, or answers that it's a concept to explain.
 */
export function asksForProgram(text: string): boolean {
  return WORK.test(text) || /\d/.test(text) || /["'“‘][^"'”’\n]{1,40}["'”’]/.test(text);
}

const NO_CODE = [
  /\bno\s+(?:\w+\s+)?code\b/i,
  /\bwithout\s+(?:any\s+|the\s+)?(?:\w+\s+)?code\b/i,
  /\b(?:don'?t|do\s+not|dont|never)\s+(?:show|display|put|include|use|add|need|want)\s+(?:any\s+|the\s+)?code\b/i,
  /\b(?:hide|skip|remove|avoid)\s+(?:the\s+|any\s+)?code\b/i,
  /\bcode\s*(?:ah?|um|e)?\s*(?:venam|vendam|vendaam|venaam|vaendam|venda|vaenam|thevai\s*illa\w*|thevaiyillai|illama|illaama|illamal|illaamal|kaatta?\s*(?:venam|vendam|koodathu|kudathu)|poda\s*(?:venam|vendam)|podatha|podathe)\b/i,
  /\bcode[\s-]*(?:free|less)\b/i,
  /\bcode\s*[:=-]\s*(?:no|none|off|nil)\b/i,
];

/** Whether the request asks for no code on screen: "no code", "without code", "code venam", "don't show the code". */
export function wantsNoCode(text: string): boolean {
  return NO_CODE.some((re) => re.test(text));
}

/** Steps shown one by one; a longer run shows its start and end with the middle summed up. */
const MAX_SHOWN = 48;
/** Steps to a "running" scene. */
const PER_SCENE = 16;

type Box = { x: number; y: number; w: number; h: number };
type Slot = { name: string; kind: 'list' | 'dict' | 'scalar'; score: number; first: number };

const stepMs = (s: TraceStep) => (s.kind === 'loop' ? Math.min(1800, 1300 + s.text.length * 8) : Math.max(1700, Math.min(3400, 1300 + s.text.length * 30)));

function pickSteps(steps: TraceStep[]): TraceStep[] {
  if (steps.length <= MAX_SHOWN) return steps;
  const head = steps.slice(0, MAX_SHOWN - 8);
  const tail = steps.slice(-8);
  const gap = steps.length - head.length - tail.length;
  const before = steps[steps.length - tail.length - 1]!;
  return [...head, { ...before, kind: 'expr', text: `… ${gap} more steps run the same way …`, say: `… ${gap} more steps, the same way …`, changed: [], focus: null }, ...tail];
}

function codeFont(lines: number, room: number, width = Infinity, longest = 0) {
  const byWidth = Math.floor((width - 36) / (0.62 * longest + 2.4));
  for (const fs of [20, 18, 16, 15, 14, 13]) if (26 + 12 + lines * fs * 1.5 + 8 <= room && fs <= byWidth) return fs;
  return Math.max(11, Math.min(13, byWidth));
}
const codeHeight = (lines: number, fs: number) => Math.round(26 + 12 + lines * fs * 1.5 + 8);

function layout(ctx: BuildContext, lines: number, prints: boolean, longest: number) {
  const { W, H } = ctx;
  const top = 120;
  const bar: Box = { x: M, y: H - 108, w: W - M * 2, h: 80 };
  const bottom = bar.y - 18;
  if (W >= H) {
    const colW = (W - M * 3) / 2;
    const outH = prints ? Math.min(150, Math.max(96, (bottom - top) * 0.3)) : 0;
    const fs = codeFont(lines, bottom - top - (prints ? outH + 16 : 0), colW, longest);
    const code: Box = { x: M, y: top, w: colW, h: Math.min(codeHeight(lines, fs), bottom - top - (prints ? outH + 16 : 0)) };
    const out: Box | null = prints ? { x: M, y: code.y + code.h + 16, w: colW, h: Math.min(outH, bottom - code.y - code.h - 16) } : null;
    return { fs, code, out, panel: { x: M * 2 + colW, y: top, w: colW, h: bottom - top }, bar };
  }
  // Portrait: the code on top, the variables under it.
  const w = W - M * 2;
  const fs = codeFont(lines, (bottom - top) * 0.42, w, longest);
  const code: Box = { x: M, y: top, w, h: Math.min(codeHeight(lines, fs), (bottom - top) * 0.42) };
  const out: Box | null = prints ? { x: M, y: code.y + code.h + 14, w, h: 110 } : null;
  const py = (out ? out.y + out.h : code.y + code.h) + 18;
  return { fs, code, out, panel: { x: M, y: py, w, h: bottom - py }, bar };
}

/** No code on screen: the lists and boxes take the width, printed answers go in a card at the side. */
function layoutPlain(ctx: BuildContext, prints: boolean) {
  const { W, H } = ctx;
  const top = 120;
  const bar: Box = { x: M, y: H - 112, w: W - M * 2, h: 84 };
  const bottom = bar.y - 18;
  if (W >= H) {
    const side = prints ? Math.round(Math.min(380, (W - M * 2) * 0.32)) : 0;
    return { panel: { x: M, y: top, w: W - M * 2 - (prints ? side + 32 : 0), h: bottom - top }, result: prints ? { x: W - M - side, y: top, w: side, h: bottom - top } : null, bar };
  }
  const panelH = prints ? Math.round((bottom - top) * 0.68) : bottom - top;
  return { panel: { x: M, y: top, w: W - M * 2, h: panelH }, result: prints ? { x: M, y: top + panelH + 16, w: W - M * 2, h: bottom - top - panelH - 16 } : null, bar };
}

function chooseSlots(steps: TraceStep[]) {
  const m = new Map<string, Slot>();
  const focused = new Set(steps.map((s) => s.focus?.name).filter(Boolean) as string[]);
  steps.forEach((s, i) => {
    for (const v of s.vars) {
      const kind: Slot['kind'] = v.kind === 'scalar' && v.type === 'str' && focused.has(v.name) ? 'list' : v.kind;
      const slot = m.get(v.name) ?? { name: v.name, kind, score: 0, first: i };
      if (s.changed.includes(v.name)) slot.score += 1;
      if (s.focus?.name === v.name) slot.score += 0.5;
      m.set(v.name, slot);
    }
  });
  const all = [...m.values()];
  const byUse = (a: Slot, b: Slot) => b.score - a.score || a.first - b.first;
  const byFirst = (a: Slot, b: Slot) => a.first - b.first;
  return {
    lists: all
      .filter((x) => x.kind !== 'scalar')
      .sort(byUse)
      .slice(0, 2)
      .sort(byFirst),
    scalars: all.filter((x) => x.kind === 'scalar' && x.name !== '_').sort(byUse),
  };
}

/** Consecutive steps where `key` stays the same: one object each. */
function runs<T>(steps: TraceStep[], key: (s: TraceStep) => T | null): Array<{ from: number; to: number; value: T }> {
  const out: Array<{ from: number; to: number; value: T; k: string }> = [];
  steps.forEach((s, i) => {
    const v = key(s);
    if (v === null) return;
    const k = JSON.stringify(v);
    const last = out[out.length - 1];
    if (last && last.to === i - 1 && last.k === k) last.to = i;
    else out.push({ from: i, to: i, value: v, k });
  });
  return out;
}

const listItems = (v: VarView | undefined) => (v ? (v.kind === 'list' || v.kind === 'scalar' ? (v.items ?? null) : null) : null);

// ───────────── Lists drawn with the teacher's pictures ─────────────

/** "baskets" keeps things in "basket" pictures: the list's last word is the picture's last word, or its plural. */
function holds(list: string, pic: string) {
  const l = list.toLowerCase().split(/[^a-z]+/).filter(Boolean).pop() ?? '';
  const p = pic.toLowerCase().split(/\s+/).pop() ?? '';
  if (!l || !p) return false;
  return l === p || l === `${p}s` || l === `${p}es` || (p.endsWith('y') && l === `${p.slice(0, -1)}ies`) || (p.endsWith('f') && l === `${p.slice(0, -1)}ves`) || (p.endsWith('fe') && l === `${p.slice(0, -2)}ves`);
}

/**
 * Whether a list is drawn with the teacher's pictures — most of what it holds are their names, or it is named after a
 * picture that holds things ("baskets" and a "basket" picture) — with its most places over the whole run and that holder.
 */
function pictureLook(name: string, trace: Trace, pics: Map<string, Picture>): { n: number; holder: Picture | null } | null {
  if (!pics.size) return null;
  let hits = 0;
  let filled = 0;
  let n = 0;
  const inside = new Set<string>();
  for (const s of trace.steps) {
    const v = s.vars.find((x) => x.name === name);
    if (!v || v.kind !== 'list' || !v.values) continue;
    n = Math.max(n, v.values.length);
    for (const x of v.values) {
      if (!x) continue;
      filled++;
      if (pics.has(x)) {
        hits++;
        inside.add(x);
      }
    }
  }
  const holder = [...pics.values()].find((p) => !inside.has(p.name) && holds(name, p.name)) ?? null;
  if (!holder && (!hits || hits / Math.max(1, filled) < 0.5)) return null;
  return { n: Math.max(1, Math.min(n, 14)), holder };
}

type Placed = { obj: SceneObject; k: number; value: string };

/**
 * A list drawn with pictures: each place a holder picture (or an outlined cell), each item its picture inside it, the
 * place the program is looking at marked with an arrow. Between steps the items really move — one taken out lifts away,
 * one put in drops in from above, one moved slides across in an arc — so "take the apple out" is seen happening, step by
 * step, on the teacher's own pictures. Returns where the next thing on the panel goes.
 */
function drawPictureList(objs: SceneObject[], ctx: BuildContext, o: { name: string; steps: TraceStep[]; at: number[]; P: Box; y: number; code: boolean; label: string; pics: Map<string, Picture>; holder: Picture | null; n: number }): number {
  const { name, steps, at, P, code, pics, holder, n } = o;
  const th = ctx.theme;
  // Up to 14 places fit across the panel: a long list closes up the gaps and takes smaller places.
  const gap = n > 8 ? 6 : 14;
  const cellW = Math.max(24, Math.min(code ? 120 : 160, Math.floor((P.w - (n - 1) * gap) / n)));
  const ratio = holder?.w && holder.h ? Math.min(1.3, Math.max(0.6, holder.h / holder.w)) : 1;
  const cellH = Math.round(cellW * ratio);
  const x0 = P.x + Math.max(0, Math.round((P.w - (n * cellW + (n - 1) * gap)) / 2));
  const xs = Array.from({ length: n }, (_, k) => x0 + k * (cellW + gap));
  const top = o.y + 30;
  const values = (s: TraceStep) => s.vars.find((v) => v.name === name)?.values ?? null;
  const spanOf = (from: number, to: number) => ({ start: at[from]!, end: to + 1 < steps.length ? at[to + 1]! : null });
  objs.push(makeObject('text', { x: P.x, y: o.y, w: P.w, h: 24 }, { name: `Label ${name}`, props: { text: o.label }, style: { ...(code ? { fontFamily: 'mono' as const } : {}), fontSize: 18, fontWeight: 600 }, anims: [anim('fadeIn', 300, 300)] }));

  // The places — while the list is that long.
  for (let k = 0; k < n; k++)
    for (const r of runs(steps, (s) => ((values(s)?.length ?? 0) > k ? true : null))) {
      const box = { x: xs[k]!, y: top, w: cellW, h: cellH };
      const span = spanOf(r.from, r.to);
      objs.push(
        holder
          ? makeObject('image', box, { name: `${name}[${k}] ${holder.name}`, props: { assetId: holder.assetId, fit: 'contain' }, style: {}, ...span, anims: [anim('fadeIn', at[r.from]!, 250)] })
          : makeObject('rect', box, { name: `${name}[${k}]`, props: {}, style: { fill: th.surface, stroke: th.line, strokeWidth: 2, radius: 12 }, ...span, anims: [anim('fadeIn', at[r.from]!, 250)] }),
      );
      if (code) objs.push(makeObject('text', { x: xs[k]!, y: top + cellH + 2, w: cellW, h: 20 }, { name: `${name} index ${k}`, props: { text: String(k) }, style: { fontSize: 14, fontWeight: 600, color: th.muted, align: 'center' }, ...span, anims: [anim('fadeIn', at[r.from]!, 250)] }));
    }

  // The items — each one object for as long as it stays in the list, so it can move.
  const iw = Math.round(cellW * (holder ? 0.62 : 0.84));
  const ih = Math.round(cellH * (holder ? 0.62 : 0.84));
  const ix = (k: number) => xs[k]! + Math.round((cellW - iw) / 2);
  const iy = top + Math.round(holder ? cellH * 0.04 : (cellH - ih) / 2);
  // Across from place a to place b, in an arc: going right over the top, going left underneath — two that trade places
  // never meet.
  const arc = (a: number, b: number) => {
    const dx = xs[b]! - xs[a]!;
    return [{ x: dx / 2, y: dx > 0 ? -Math.round(cellH * 0.45) : Math.round(cellH * 0.3) }, { x: dx, y: 0 }];
  };
  const make = (value: string, k: number, t: number, drop: boolean): SceneObject => {
    const pic = pics.get(value);
    const box = { x: ix(k), y: iy, w: iw, h: ih };
    const enter = drop ? anim('slideIn', t, 650, { direction: 'up', distance: Math.round(cellH * 0.9) }) : anim('fadeIn', t, 250);
    const item = pic
      ? makeObject('image', box, { name: `${name}: ${value}`, props: { assetId: pic.assetId, fit: 'contain' }, style: {}, start: t, anims: [enter] })
      : makeObject('rect', box, { name: `${name}: ${value}`, props: { text: value }, style: { fill: th.surface, stroke: th.ink, strokeWidth: 2, radius: 10, fontSize: Math.max(12, Math.round(Math.min(iw, ih) * 0.3)), fontWeight: 700, color: th.ink }, start: t, anims: [enter] });
    objs.push(item);
    return item;
  };
  const snaps: Array<Array<Placed | null>> = [];
  let live: Array<Placed | null> = (values(steps[0]!) ?? []).slice(0, n).map((v, k) => (v ? { obj: make(v, k, at[0]!, false), k, value: v } : null));
  snaps.push(live);
  for (let i = 1; i < steps.length; i++) {
    const prev = values(steps[i - 1]!) ?? [];
    const cur = (values(steps[i]!) ?? []).slice(0, n);
    if (JSON.stringify(prev.slice(0, n)) === JSON.stringify(cur)) {
      snaps.push(live);
      continue;
    }
    const t = at[i]!;
    const next: Array<Placed | null> = cur.map(() => null);
    const kept = new Set<Placed>();
    // Still in its place …
    cur.forEach((v, j) => {
      const L = live[j];
      if (v && L && L.value === v) {
        next[j] = L;
        kept.add(L);
      }
    });
    // … moved to another (the nearest of the same kind), arcing over …
    cur.forEach((v, j) => {
      if (!v || next[j]) return;
      let best: Placed | null = null;
      for (const L of live) if (L && !kept.has(L) && L.value === v && (!best || Math.abs(L.k - j) < Math.abs(best.k - j))) best = L;
      if (!best) return;
      kept.add(best);
      best.obj.anims.push(anim('movePath', t + 100, 750, { points: arc(best.k, j) }, 'easeInOut'));
      best.k = j;
      next[j] = best;
    });
    // … taken out: it lifts away …
    for (const L of live)
      if (L && !kept.has(L)) {
        L.obj.anims.push(anim('slideOut', t + 100, 650, { direction: 'up', distance: Math.round(cellH * 0.9) }));
        L.obj.end = t + 800;
      }
    // … or put in: copied from another place ("arr[i] = arr[i - 1]") it slides across from there, the original staying;
    // anything new drops in from above.
    cur.forEach((v, j) => {
      if (!v || next[j]) return;
      let from = -1;
      prev.slice(0, n).forEach((pv, s) => {
        if (pv === v && s !== j && (from < 0 || Math.abs(s - j) < Math.abs(from - j))) from = s;
      });
      if (from < 0) {
        next[j] = { obj: make(v, j, t + 150, true), k: j, value: v };
        return;
      }
      const copy = make(v, from, t + 100, false);
      copy.anims.push(anim('movePath', t + 100, 750, { points: arc(from, j) }, 'easeInOut'));
      next[j] = { obj: copy, k: j, value: v };
    });
    live = next;
    snaps.push(live);
  }

  // The place the program is looking at: an arrow under it, and the item there gives a little pulse.
  const focusAt = (i: number) => (steps[i]!.focus?.name === name && steps[i]!.focus!.index < n ? steps[i]!.focus!.index : null);
  const ay = top + cellH + (code ? 22 : 6);
  for (const r of runs(steps, (s) => (s.focus?.name === name ? true : null))) {
    let k = focusAt(r.from);
    if (k === null) continue;
    const arrow = makeObject('arrow', { x: xs[k]! + Math.round(cellW / 2) - 12, y: ay, w: 24, h: 30 }, { name: `${name}: the place being looked at`, props: { x1: 0.5, y1: 1, x2: 0.5, y2: 0, headEnd: true }, style: { stroke: th.accent, strokeWidth: 3 }, ...spanOf(r.from, r.to), anims: [anim('fadeIn', at[r.from]!, 200)] });
    for (let i = r.from + 1; i <= r.to; i++) {
      const kk = focusAt(i);
      if (kk === null || kk === k) continue;
      arrow.anims.push(anim('movePath', at[i]!, 450, { points: [{ x: xs[kk]! - xs[k]!, y: 0 }] }, 'easeInOut'));
      k = kk;
    }
    objs.push(arrow);
  }
  steps.forEach((s, i) => {
    const k = focusAt(i);
    const L = k === null ? null : snaps[i]?.[k];
    if (L && s.kind !== 'assign') L.obj.anims.push(anim('pulse', at[i]!, 600));
  });
  return ay + 30 + 14;
}

/** One "running" scene for these steps — with its code (code), or with no code at all, in words. */
function runScene(ctx: BuildContext, info: ProgramInfo, trace: Trace, steps: TraceStep[], name: string, title: string, code: boolean, pics: Map<string, Picture> = new Map()): Scene {
  const lines = info.code.split('\n');
  const prints = trace.output.length > 0;
  const L = layout(ctx, lines.length, prints, Math.max(...lines.map((l) => l.length)));
  // No code: a Result card only when something is printed along the way (an answer printed at the end is in the bar).
  const along = trace.steps.some((s, i) => s.kind === 'print' && i < trace.steps.length - 3);
  const Lp = layoutPlain(ctx, along);
  const lead = 700;
  const at: number[] = [];
  let t = lead;
  for (const s of steps) {
    at.push(t);
    t += stepMs(s);
  }
  const end = t + 1200;
  const span = (from: number, to: number) => ({ start: at[from]!, end: to + 1 < steps.length ? at[to + 1]! : null });
  const objs: SceneObject[] = [heading(ctx, title)];

  // The code, its line lit at each step.
  if (code)
    objs.push(
    makeObject('code', L.code, {
      name: 'Code',
      props: { code: info.code, language: 'python', lineNumbers: true },
      style: { fontSize: L.fs },
      anims: [anim('fadeIn', 150, 400), ...steps.map((s, i) => anim('highlight', at[i]!, stepMs(s), { index: s.line - 1 }, 'linear'))],
    }),
  );

  // The output so far.
  const outBox = code ? L.out : null;
  if (outBox) {
    const outFs = 15;
    const fit = Math.max(1, Math.floor((outBox.h - 40) / (outFs * 1.5)));
    for (const r of runs(steps, (s) => s.out)) {
      const shown = trace.output.slice(0, r.value).slice(-fit);
      objs.push(
        makeObject('code', outBox, {
          name: `Output (${r.value} line${r.value === 1 ? '' : 's'})`,
          props: { code: shown.join('\n'), language: 'output', lineNumbers: false },
          style: { fontSize: outFs },
          ...span(r.from, r.to),
          anims: r.from > 0 || r.value > 0 ? [anim('fadeIn', at[r.from]!, 250)] : [anim('fadeIn', 150, 400)],
        }),
      );
    }
  }

  // No code: what it printed so far, in a Result card.
  const card = code ? null : Lp.result;
  if (card) {
    const fits = Math.max(1, Math.floor(card.h / 38) - 1);
    for (const r of runs(steps, (s) => (s.out > 0 ? s.out : null))) {
      const shown = trace.output.slice(0, r.value).slice(-fits);
      objs.push(
        makeObject('table', { ...card, h: Math.min(card.h, 38 * (shown.length + 1)) }, {
          name: `Result (${r.value} line${r.value === 1 ? '' : 's'})`,
          props: { rows: [['Result'], ...shown.map((l) => [l || ' '])], header: true },
          style: { fontSize: 18 },
          ...span(r.from, r.to),
          anims: [anim('fadeIn', at[r.from]!, 250)],
        }),
      );
    }
  }

  // Lists (and dicts) on top of the panel, then the variables' boxes.
  const { lists, scalars } = chooseSlots(steps);
  const P = code ? L.panel : Lp.panel;
  let y = P.y;
  const label = (n: string) => (code ? n : human(n));
  for (const slot of lists) {
    const view = (s: TraceStep) => s.vars.find((v) => v.name === slot.name);
    // Its items are the teacher's pictures (or it's named after one that holds things): drawn with them.
    const look = slot.kind === 'list' ? pictureLook(slot.name, trace, pics) : null;
    if (look) {
      y = drawPictureList(objs, ctx, { name: slot.name, steps, at, P: code ? L.panel : Lp.panel, y, code, label: label(slot.name), pics, ...look });
      continue;
    }
    if (slot.kind === 'dict') {
      const rows = Math.min(6, Math.max(1, ...steps.map((s) => view(s)?.items?.length ?? 0)));
      const box = { x: P.x, y: y + 26, w: P.w, h: 30 * (rows + 1) };
      objs.push(makeObject('text', { x: P.x, y, w: P.w, h: 24 }, { name: `Label ${slot.name}`, props: { text: label(slot.name) }, style: { ...(code ? { fontFamily: 'mono' as const } : {}), fontSize: 18, fontWeight: 600 }, anims: [anim('fadeIn', 300, 300)] }));
      for (const r of runs(steps, (s) => view(s)?.items ?? null)) {
        const body = r.value.slice(0, rows).map((e) => {
          const i = e.indexOf(': ');
          return [e.slice(0, i), e.slice(i + 2)];
        });
        objs.push(makeObject('table', box, { name: `${slot.name} (dict)`, props: { rows: [['key', 'value'], ...body], header: true }, style: { ...(code ? { fontFamily: 'mono' as const } : {}), fontSize: 17 }, ...span(r.from, r.to), anims: [anim('fadeIn', at[r.from]!, 250)] }));
      }
      y = box.y + box.h + 18;
      continue;
    }
    const box = { x: P.x, y, w: P.w, h: code ? 84 : 104 };
    for (const r of runs(steps, (s) => listItems(view(s)))) {
      const hl = steps.flatMap((s, i) => (i >= r.from && i <= r.to && s.focus?.name === slot.name ? [s.focus.index, ...(s.focus.more ?? [])].map((index) => anim('highlight', at[i]!, stepMs(s), { index }, 'linear')) : []));
      const grew = r.from > 0 && steps[r.from]!.changed.includes(slot.name);
      objs.push(
        makeObject('array', box, {
          name: `${slot.name} = [${r.value.join(', ')}]`,
          props: { values: r.value.length ? r.value : [' '], showIndex: code, label: label(slot.name) },
          style: { fontSize: r.value.length > 9 ? (code ? 17 : 20) : code ? 21 : 30 },
          ...span(r.from, r.to),
          anims: [anim('fadeIn', at[r.from]!, 250), ...(grew ? [anim('pulse', at[r.from]!, 600)] : []), ...hl],
        }),
      );
    }
    y += box.h + 18;
  }

  // Inside a function: which call.
  if (steps.some((s) => s.depth > 0)) {
    for (const r of runs(steps, (s) => (s.call ? `Inside ${s.call}` : null)))
      objs.push(makeObject('text', { x: P.x, y, w: P.w, h: 28 }, { name: r.value, props: { text: r.value }, style: { fontFamily: 'mono', fontSize: 18, fontWeight: 600, color: ctx.theme.accent }, ...span(r.from, r.to), anims: [anim('fadeIn', at[r.from]!, 250)] }));
    y += 36;
  }

  const cols = !code && P.w >= 700 ? 3 : P.w >= 420 ? 2 : 1;
  const cellW = (P.w - (cols - 1) * 24) / cols;
  const pitch = code ? 102 : 116;
  const rowsFit = Math.max(1, Math.floor((P.y + P.h - y) / pitch));
  scalars.slice(0, rowsFit * cols).forEach((slot, k) => {
    const box = { x: P.x + (k % cols) * (cellW + 24), y: y + Math.floor(k / cols) * pitch, w: cellW, h: code ? 86 : 98 };
    for (const r of runs(steps, (s) => {
      const v = s.vars.find((x) => x.name === slot.name);
      return v ? [v.text, v.type] : null;
    })) {
      const changed = steps[r.from]!.changed.includes(slot.name);
      // Holding one of the teacher's pictures' names ("fruit = 'apple'"): the picture shows in its box.
      const pic = pics.get(steps[r.from]!.vars.find((x) => x.name === slot.name)?.raw ?? '');
      const fs = r.value[0]!.length > 14 ? 18 : code ? 24 : 30;
      objs.push(
        makeObject('variable', box, {
          name: `${slot.name} = ${r.value[0]}`,
          props: { name: label(slot.name), value: pic ? '' : r.value[0], dataType: code ? r.value[1] : '' },
          style: { fontSize: fs },
          ...span(r.from, r.to),
          anims: [anim('fadeIn', at[r.from]!, 250), ...(changed && r.from > 0 ? [anim('pulse', at[r.from]!, 600)] : [])],
        }),
      );
      if (pic) {
        const by = Math.min(box.h * 0.32, fs * 1.4) + 6;
        objs.push(makeObject('image', { x: box.x + 8, y: box.y + by + 4, w: box.w - 16, h: box.h - by - 8 }, { name: `${slot.name}: ${pic.name}`, props: { assetId: pic.assetId, fit: 'contain' }, style: {}, ...span(r.from, r.to), anims: [anim('fadeIn', at[r.from]!, 250)] }));
      }
    }
  });

  // The working, step by step.
  steps.forEach((s, i) =>
    objs.push(
      makeObject('callout', code ? L.bar : Lp.bar, {
        name: `Step ${i + 1}`,
        props: { text: code ? s.text : s.say, tail: 'up' },
        style: code ? { fontSize: s.text.length > 70 ? 19 : 22, fontFamily: 'mono' } : { fontSize: s.say.length > 80 ? 21 : 24 },
        start: at[i]!,
        end: i + 1 < steps.length ? at[i + 1]! : null,
        anims: [anim('fadeIn', at[i]!, 200)],
      }),
    ),
  );

  // Narration notes stay short: the working is on screen, step by step.
  const sc = scene(name, end, objs, code ? 'The program runs one line at a time, and the boxes show every value as it changes.' : 'Each step appears in turn, and the boxes show every value as it changes.');
  sc.steps = at.slice(1);
  return sc;
}

/** The trace as a table: one row per pass of the busiest loop — or, with no loop, the steps that changed something. */
function traceTable(ctx: BuildContext, trace: Trace, code = true): Scene | null {
  const label = (n: string) => (code ? n : human(n));
  const steps = trace.steps;
  const loops = new Map<string, number>();
  for (const s of steps) if (s.kind === 'loop') loops.set(`${s.line}:${s.depth}`, (loops.get(`${s.line}:${s.depth}`) ?? 0) + 1);
  const busiest = [...loops.entries()].sort((a, b) => b[1] - a[1])[0];
  let rows: string[][];
  let head: string;
  if (busiest && busiest[1] >= 2) {
    const [line, depth] = busiest[0].split(':').map(Number) as [number, number];
    const idx = steps.flatMap((s, i) => (s.kind === 'loop' && s.line === line && s.depth === depth ? [i] : []));
    const ends = idx.map((i) => {
      const n = steps.findIndex((s, j) => j > i && s.line === line && s.depth === depth && (s.kind === 'loop' || s.kind === 'loopEnd'));
      return (n < 0 ? steps.length : n) - 1;
    });
    const first = steps[idx[0]!]!.text.replace(/^Pass[^:]*:\s*/, '');
    const loopVar = first.split(' = ')[0]!;
    // Columns: the loop variable, then what changes inside the loop.
    const counts = new Map<string, number>();
    idx.forEach((i, k) => {
      for (let j = i + 1; j <= ends[k]!; j++) for (const n of steps[j]!.changed) if (!loopVar.split(', ').includes(n) && steps[j]!.depth === depth) counts.set(n, (counts.get(n) ?? 0) + 1);
    });
    // Single values first; a whole list only when nothing else changes (bubble sort's arr).
    const kindOf = (n: string) => steps.find((s) => s.vars.some((v) => v.name === n))?.vars.find((v) => v.name === n)?.kind;
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    const singles = ranked.filter((n) => kindOf(n) === 'scalar');
    const names = (singles.length ? singles : ranked).slice(0, 3);
    const pick = idx.length > 10 ? [...idx.slice(0, 8).map((_, k) => k), -1, idx.length - 1] : idx.map((_, k) => k);
    // The working of the busiest variable in that pass: "5 × 2 = 10".
    const main = names[0];
    const workingOf = (k: number) => {
      if (!main) return '';
      for (let j = ends[k]!; j > idx[k]!; j--) {
        const st = steps[j]!;
        if (st.changed.includes(main) && st.kind === 'assign') {
          const said = code ? st.text : st.say;
          const w = said.includes(' = ') ? said.slice(said.indexOf(' = ') + 3) : said;
          return w.length > 26 ? `${w.slice(0, 25)}…` : w;
        }
      }
      return '—';
    };
    rows = [
      [code ? 'pass' : 'step', label(loopVar), ...(main ? ['working'] : []), ...names.map(label)],
      ...pick.map((k) => {
        if (k < 0) return ['…', '…', ...(main ? ['…'] : []), ...names.map(() => '…')];
        const endState = steps[ends[k]!]!;
        const val = (n: string) => {
          const v = endState.vars.find((x) => x.name === n);
          return v ? (v.text.length > 22 ? `${v.text.slice(0, 21)}…` : v.text) : '';
        };
        return [String(k + 1), steps[idx[k]!]!.text.replace(/^Pass[^:]*:\s*/, '').split(' = ').slice(1).join(' = '), ...(main ? [workingOf(k)] : []), ...names.map(val)];
      }),
    ];
    head = code ? 'Every pass of the loop' : 'Every step at a glance';
  } else {
    const done = steps.filter((s) => s.kind === 'assign' || s.kind === 'return' || s.kind === 'print').slice(0, 10);
    if (done.length < 2) return null;
    rows = code ? [['line', 'what happened'], ...done.map((s) => [String(s.line), s.text])] : [['#', 'what happened'], ...done.map((s, i) => [String(i + 1), s.say])];
    head = 'What happened, step by step';
  }
  const rh = Math.min(44, Math.floor((ctx.H - 140 - 150) / rows.length));
  const w = Math.min(ctx.W - M * 2, rows[0]!.length * 190 + (rows[0]!.length === 2 ? 420 : rows[0]!.includes('working') ? 120 : 0));
  return scene(
    'Trace table',
    readMs(rows.flat().join(' ')) + 500 * rows.length,
    [
      heading(ctx, head),
      makeObject('table', { x: M, y: 130, w, h: rh * rows.length }, { name: 'Trace', props: { rows, header: true }, style: { ...(code ? { fontFamily: 'mono' as const } : {}), fontSize: Math.min(20, Math.round(rh * 0.45)) }, anims: [anim('stagger', 400, 450 * rows.length, { step: 450 })] }),
    ],
    code ? 'A trace table records the values after every pass.' : 'The table shows the values after every step.',
  );
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Within the document's limits: object names, table cells. */
function fit(scenes: Scene[]): Scene[] {
  for (const s of scenes)
    for (const o of s.objects) {
      o.name = cut(o.name, 80);
      if (Array.isArray(o.props.rows)) o.props.rows = (o.props.rows as string[][]).slice(0, 30).map((r) => r.slice(0, 12).map((c) => cut(String(c), 120)));
      if (Array.isArray(o.props.values)) o.props.values = (o.props.values as string[]).slice(0, 40).map((v) => cut(String(v), 80));
    }
  return scenes;
}

/** code: false — nothing code-like on screen (asked for "no code"): no program scene, no code panel, steps in words. */
export function traceScenes(ctx: BuildContext, info: ProgramInfo, trace: Trace, opts: { code?: boolean; pictures?: Picture[] } = {}): Scene[] {
  const code = opts.code !== false;
  const pics = new Map((opts.pictures ?? []).map((p) => [p.name, p]));
  const title = clean(info.title || ctx.input.title, 80);
  const summary = clean(info.summary, 200) || 'A short program, run one step at a time.';
  const lines = info.code.split('\n');
  const prints = trace.output.length > 0;
  const L = layout(ctx, lines.length, prints, Math.max(...lines.map((l) => l.length)));
  const typing = Math.min(3200, info.code.length * 22);

  const intro = scene(
    'The program',
    Math.max(readMs(summary) + 1200, typing + 2600),
    [
      heading(ctx, 'The program'),
      makeObject('code', { ...L.code, w: ctx.W >= ctx.H ? Math.min(ctx.W - M * 2, L.code.w * 1.4) : L.code.w }, { name: 'Code', props: { code: info.code, language: 'python', lineNumbers: true }, style: { fontSize: L.fs }, anims: [anim('fadeIn', 200, 400), anim('typewriter', 200, typing, undefined, 'linear')] }),
      makeObject('callout', L.bar, { name: 'What it does', props: { text: summary, tail: 'up' }, style: { fontSize: 22 }, anims: [anim('fadeIn', typing + 300, 500)] }),
    ],
    summary,
  );

  const shown = pickSteps(trace.steps);
  const running: Scene[] = [];
  const parts = Math.ceil(shown.length / PER_SCENE);
  for (let p = 0; p < parts; p++) {
    const chunk = shown.slice(p * PER_SCENE, (p + 1) * PER_SCENE);
    if (code) running.push(runScene(ctx, info, trace, chunk, parts > 1 ? `Running it (${p + 1} of ${parts})` : 'Running it', parts > 1 ? `Running it step by step (${p + 1}/${parts})` : 'Running it step by step', true, pics));
    else running.push(runScene(ctx, info, trace, chunk, parts > 1 ? `Step by step (${p + 1} of ${parts})` : 'Step by step', parts > 1 ? `Step by step (${p + 1}/${parts})` : 'Step by step', false, pics));
  }

  const table = traceTable(ctx, trace, code);
  // The values the program worked out — not its loop counters.
  const loopVars = new Set(trace.steps.filter((s) => s.kind === 'loop').flatMap((s) => s.text.replace(/^Pass[^:]*:\s*/, '').split(' = ')[0]!.split(', ')));
  const finals = trace.final.filter((v) => v.kind === 'scalar' && v.name !== '_' && !loopVars.has(v.name)).slice(-3);
  const points = [...trace.output.slice(-4).map((l) => (code ? `Output: ${clean(l, 90) || '(empty line)'}` : clean(l, 90) || '(empty line)')), ...finals.map((v) => `${code ? v.name : human(v.name)} = ${v.text}`)].slice(0, 6);
  const result = bulletScene(ctx, 'Result', 'The result', points.length ? points : ['The program finished.'], points.join('. '));

  return fit([titleScene(ctx, title, summary), ...(code ? [intro] : []), ...running, ...(table ? [table] : []), result]);
}
