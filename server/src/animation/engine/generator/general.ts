/**
 * General education templates. Unlike the programming ones they explain nothing on their own: every word on screen comes
 * from the teacher's text (steps, dated lines, "label: value" pairs, comparisons, causes). `ready` says whether the text
 * has what the template needs; if not, the generator won't pick it (and a teacher who picks it is asked for an outline).
 */
import { anim } from '../factory.js';
import { ICONS } from '../icons.js';
import type { Scene, SceneObject } from '../types.js';
import { clean, keywordScore, type Analysis } from './analyze.js';
import { bulletScene, caption, connector, heading, M, obj, readMs, scene, titleScene, walk } from './compose.js';
import { registerTemplate, type BuildContext, type EduTemplate } from './registry.js';

const gen = (t: Omit<EduTemplate, 'category'>) => registerTemplate({ ...t, category: 'general', match: t.match ?? ((a, i) => (t.ready?.(a, {}) === false ? 0 : keywordScore(a, i.title, t.keywords))) });

const pointsOf = (ctx: BuildContext, max = 8) => {
  const f = ctx.fields.points?.split('\n').map((s) => s.trim()).filter(Boolean);
  return (f?.length ? f : ctx.a.steps.filter((s) => s !== ctx.input.title)).slice(0, max).map((s) => clean(s, 90));
};
const wrap = (ctx: BuildContext, body: Scene[], subtitle?: string) => [titleScene(ctx, ctx.input.title, subtitle ?? clean(ctx.a.sentences[0] ?? '', 160)), ...body];

gen({
  id: 'process-flow',
  name: 'Process flow',
  description: 'The teacher’s steps as a flowchart: boxes in order, joined by arrows drawn one after another.',
  keywords: ['process', 'flow', 'workflow', 'procedure', 'pipeline', 'cycle', 'stages', 'lifecycle'],
  fields: [{ key: 'points', label: 'Steps (one per line)', kind: 'list' }],
  ready: (a, f) => (f.points?.split('\n').filter(Boolean).length ?? a.steps.length) >= 3,
  build(ctx) {
    const steps = pointsOf(ctx, 8);
    const perRow = steps.length > 4 ? Math.ceil(steps.length / 2) : steps.length;
    const gap = 50;
    const bw = (ctx.W - M * 2 - gap * (perRow - 1)) / perRow;
    const bh = 110;
    const boxes: SceneObject[] = steps.map((s, i) => {
      const row = Math.floor(i / perRow);
      const col = row % 2 === 0 ? i % perRow : perRow - 1 - (i % perRow);
      return obj('flow', { x: M + col * (bw + gap), y: 170 + row * (bh + 90), w: bw, h: bh }, { name: `Step ${i + 1}`, props: { shape: i === 0 || i === steps.length - 1 ? 'terminator' : 'process', text: s }, style: { fontSize: steps.length > 5 ? 17 : 20 }, anims: [anim('zoomIn', 600 + i * 1400, 450, undefined, 'backOut')] });
    });
    const links = boxes.slice(1).map((b, i) => connector(boxes[i]!, b, 600 + i * 1400 + 900));
    const end = 600 + steps.length * 1400;
    return wrap(ctx, [scene('The process', end + 3000, [heading(ctx, clean(ctx.input.title, 60)), ...boxes, ...links], steps.join('. ')), bulletScene(ctx, 'Steps', 'The steps in order', steps.slice(0, 6))]);
  },
});

gen({
  id: 'step-by-step',
  name: 'Step-by-step explanation',
  description: 'A numbered list of the teacher’s steps, each highlighted in turn as it is explained.',
  keywords: ['step', 'steps', 'how to', 'procedure', 'method', 'instructions', 'guide'],
  fields: [{ key: 'points', label: 'Steps (one per line)', kind: 'list' }],
  ready: (a, f) => (f.points?.split('\n').filter(Boolean).length ?? a.steps.length) >= 2,
  build(ctx) {
    const steps = pointsOf(ctx, 7);
    const each = Math.max(2600, Math.min(6000, readMs(...steps) / steps.length + 600));
    return wrap(ctx, [
      scene('Steps', 800 + steps.length * each + 1500, [heading(ctx, clean(ctx.input.title, 60)), obj('steps', { x: M, y: 140, w: ctx.W - M * 2, h: Math.min(ctx.H - 200, steps.length * 72) }, { name: 'Steps', props: { items: steps.map((s) => ({ title: s })) }, style: { fontSize: 24 }, anims: [anim('stagger', 600, each * steps.length, { step: each }), ...walk(steps.map((_, i) => i), 800, each)] })], steps.join('. ')),
    ]);
  },
});

gen({
  id: 'timeline',
  name: 'Timeline',
  description: 'Dated or ordered events on an animated timeline (lines like "1947: Independence").',
  keywords: ['timeline', 'history', 'chronology', 'evolution', 'events', 'era', 'century', 'milestones'],
  fields: [{ key: 'points', label: 'Events — "when: what", one per line', kind: 'list' }],
  ready: (a, f) => (f.points?.split('\n').filter(Boolean).length ?? Math.max(a.dated.length, 0)) >= 2,
  build(ctx) {
    const items = (ctx.fields.points ? ctx.fields.points.split('\n').map((l) => /^(.{1,20}?)\s*[:–-]\s*(.+)$/.exec(l.trim())).filter(Boolean).map((m) => ({ when: m![1]!, what: m![2]! })) : ctx.a.dated).slice(0, 6);
    return wrap(ctx, [
      scene('Timeline', 1000 + items.length * 2200 + 2500, [heading(ctx, clean(ctx.input.title, 60)), obj('timeline', { x: M, y: 170, w: ctx.W - M * 2, h: ctx.H - 300 }, { name: 'Timeline', props: { items: items.map((x) => ({ title: clean(x.when, 20), text: clean(x.what, 80) })) }, style: { fontSize: 24 }, anims: [anim('draw', 400, 1200), anim('stagger', 1000, items.length * 2200, { step: 2200 })] })], items.map((x) => `${x.when}: ${x.what}`).join('. ')),
    ]);
  },
});

gen({
  id: 'comparison',
  name: 'Comparison',
  description: 'Two things side by side: the teacher’s points about each, in a two-column table.',
  keywords: ['compare', 'comparison', 'versus', 'vs', 'difference', 'differences', 'contrast', 'pros and cons'],
  fields: [{ key: 'left', label: 'First item', kind: 'text' }, { key: 'right', label: 'Second item', kind: 'text' }, { key: 'points', label: 'Rows — "aspect | first | second"', kind: 'list' }],
  ready: (a, f) => !!(f.points || (a.versus && a.sentences.length >= 2)),
  build(ctx) {
    const [A, B] = ctx.fields.left && ctx.fields.right ? [ctx.fields.left, ctx.fields.right] : (ctx.a.versus ?? ['A', 'B']);
    let rows: string[][];
    if (ctx.fields.points) rows = ctx.fields.points.split('\n').map((l) => l.split('|').map((x) => clean(x, 40))).filter((r) => r.length === 3);
    else {
      const aboutA = ctx.a.sentences.filter((s) => s.toLowerCase().includes(A.toLowerCase()) && !s.toLowerCase().includes(B.toLowerCase()));
      const aboutB = ctx.a.sentences.filter((s) => s.toLowerCase().includes(B.toLowerCase()) && !s.toLowerCase().includes(A.toLowerCase()));
      const n = Math.max(aboutA.length, aboutB.length, 1);
      rows = Array.from({ length: Math.min(n, 5) }, (_, i) => [String(i + 1), clean(aboutA[i] ?? '—', 60), clean(aboutB[i] ?? '—', 60)]);
      if (!aboutA.length && !aboutB.length) ctx.note('The text names the two things but no sentence speaks of only one of them; fill the rows in the editor.');
    }
    const table = [['', A, B], ...rows];
    const card = (t: string, x: number, i: number) => obj('rect', { x, y: 140, w: (ctx.W - M * 3) / 2, h: 70 }, { name: t, props: { text: clean(t, 30) }, style: { fontSize: 28, fontWeight: 700, fill: i ? ctx.theme.warmWash : ctx.theme.accentWash, stroke: 'none' }, anims: [anim('slideIn', 400 + i * 300, 500, { direction: i ? 'right' : 'left', distance: 80 })] });
    return wrap(ctx, [
      scene('Side by side', readMs(table.flat().join(' ')) + 2500, [heading(ctx, `${A} vs ${B}`), card(A, M, 0), card(B, M * 2 + (ctx.W - M * 3) / 2, 1), obj('table', { x: M, y: 240, w: ctx.W - M * 2, h: Math.min(ctx.H - 280, table.length * 60) }, { name: 'Comparison', props: { rows: table, header: true }, style: { fontSize: 20 }, anims: [anim('stagger', 1200, table.length * 900, { step: 900 })] })], table.slice(1).map((r) => `${r[1]} — ${r[2]}`).join('. ')),
    ]);
  },
});

gen({
  id: 'cause-effect',
  name: 'Cause and effect',
  description: 'Causes leading to effects, from sentences with "because", "leads to", "causes", "results in".',
  keywords: ['cause', 'causes', 'effect', 'effects', 'because', 'leads to', 'results in', 'impact', 'consequence', 'consequences'],
  fields: [{ key: 'points', label: 'Pairs — "cause -> effect", one per line', kind: 'list' }],
  ready: (a, f) => !!f.points || pairsOf(a).length >= 1,
  build(ctx) {
    const pairs = (ctx.fields.points ? ctx.fields.points.split('\n').map((l) => l.split(/->|→/)).filter((p) => p.length === 2).map((p) => ({ cause: p[0]!.trim(), effect: p[1]!.trim() })) : pairsOf(ctx.a)).slice(0, 4);
    const rowH = Math.min(120, (ctx.H - 260) / pairs.length);
    const objs: SceneObject[] = [];
    pairs.forEach((p, i) => {
      const y = 150 + i * rowH;
      const at = 600 + i * 2400;
      const c = obj('flow', { x: M, y, w: (ctx.W - M * 2) * 0.38, h: rowH - 20 }, { name: `Cause ${i + 1}`, props: { shape: 'process', text: clean(p.cause, 80) }, style: { fontSize: 19 }, anims: [anim('slideIn', at, 500, { direction: 'left', distance: 60 })] });
      const e = obj('flow', { x: ctx.W - M - (ctx.W - M * 2) * 0.38, y, w: (ctx.W - M * 2) * 0.38, h: rowH - 20 }, { name: `Effect ${i + 1}`, props: { shape: 'terminator', text: clean(p.effect, 80) }, style: { fontSize: 19 }, anims: [anim('slideIn', at + 1100, 500, { direction: 'right', distance: 60 })] });
      objs.push(c, e, connector(c, e, at + 600, 'leads to'));
    });
    return wrap(ctx, [scene('Cause and effect', 600 + pairs.length * 2400 + 2500, [heading(ctx, clean(ctx.input.title, 60)), ...objs], pairs.map((p) => `${p.cause} leads to ${p.effect}`).join('. '))]);
  },
});

function pairsOf(a: Analysis) {
  const out: Array<{ cause: string; effect: string }> = [];
  for (const s of a.sentences) {
    let m = /^(.+?)\s+(?:leads? to|causes?|results? in|produces?)\s+(.+?)[.]?$/i.exec(s);
    if (m) out.push({ cause: m[1]!, effect: m[2]! });
    else if ((m = /^(.+?)\s+because\s+(?:of\s+)?(.+?)[.]?$/i.exec(s))) out.push({ cause: m[2]!, effect: m[1]! });
  }
  return out;
}

gen({
  id: 'hierarchy',
  name: 'Hierarchy',
  description: 'An indented outline drawn as a tree (top item, its children, their children).',
  keywords: ['hierarchy', 'hierarchical', 'classification', 'types of', 'categories', 'tree', 'organisation', 'organization', 'structure'],
  fields: [{ key: 'points', label: 'Outline — indent children by two spaces', kind: 'list' }],
  ready: (a, f) => (f.points ? f.points.split('\n').filter(Boolean).length >= 3 : a.outline.length >= 3 && a.outline.some((o) => o.depth > 0)),
  build(ctx) {
    const lines = ctx.fields.points ? ctx.fields.points.split('\n').filter((l) => l.trim()).map((l) => ({ depth: Math.floor((l.match(/^\s*/)?.[0].length ?? 0) / 2), text: l.trim() })) : ctx.a.outline;
    const nodes = lines.slice(0, 12);
    const parents: number[] = [];
    nodes.forEach((n, i) => {
      let p = -1;
      for (let k = i - 1; k >= 0; k--) if (nodes[k]!.depth < n.depth) { p = k; break; }
      parents.push(i === 0 ? -1 : p < 0 ? 0 : p);
    });
    return wrap(ctx, [scene('Hierarchy', 1500 + nodes.length * 700 + 3000, [heading(ctx, clean(ctx.input.title, 60)), obj('tree', { x: M, y: 140, w: ctx.W - M * 2, h: ctx.H - 200 }, { name: 'Tree', props: { values: nodes.map((n) => clean(n.text, 18)), parents }, style: { fontSize: 15 }, anims: [anim('stagger', 600, nodes.length * 700, { step: 700 })] })], nodes.map((n) => n.text).join(', '))]);
  },
});

gen({
  id: 'concept',
  name: 'Concept diagram',
  description: 'A central idea with its related ideas around it, joined by lines — from the teacher’s points.',
  keywords: ['concept', 'concepts', 'idea', 'overview', 'introduction', 'what is', 'basics', 'mind map', 'components', 'parts of'],
  fields: [{ key: 'center', label: 'Central idea', kind: 'text' }, { key: 'points', label: 'Related ideas (one per line)', kind: 'list' }],
  ready: (a, f) => (f.points?.split('\n').filter(Boolean).length ?? a.steps.length) >= 3,
  build(ctx) {
    const pts = pointsOf(ctx, 6).map((p) => clean(p, 60));
    const cx = ctx.W / 2;
    const cy = ctx.H / 2 + 30;
    const center = obj('ellipse', { x: cx - 150, y: cy - 60, w: 300, h: 120 }, { name: 'Centre', props: { text: clean(ctx.fields.center || ctx.input.title, 40) }, style: { fontSize: 24, fontWeight: 700, fill: ctx.theme.accent, color: '#FFFFFF', stroke: 'none' }, anims: [anim('zoomIn', 400, 600, undefined, 'backOut')] });
    const rx = ctx.W / 2 - M - 140;
    const ry = ctx.H / 2 - 120;
    const around = pts.map((p, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / pts.length;
      return obj('rect', { x: cx + Math.cos(ang) * rx - 140, y: cy + Math.sin(ang) * ry - 40, w: 280, h: 80 }, { name: `Idea ${i + 1}`, props: { text: p }, style: { fontSize: 17, fill: ctx.theme.surface, stroke: ctx.theme.accent }, anims: [anim('fadeIn', 1400 + i * 1300, 500)] });
    });
    const links = around.map((o, i) => connector(center, o, 1200 + i * 1300, '', { props: { from: center.id, to: o.id, headEnd: false } }));
    return wrap(ctx, [scene('Concept map', 1400 + pts.length * 1300 + 3000, [...links, center, ...around], pts.join('. '))]);
  },
});

gen({
  id: 'infographic',
  name: 'Infographic',
  description: 'Key figures as stat cards — each number with its label and an icon (lines like "Students: 1200").',
  keywords: ['infographic', 'statistics', 'stats', 'facts', 'figures', 'numbers', 'percent', 'percentage', 'key facts'],
  fields: [{ key: 'points', label: 'Figures — "label: number", one per line', kind: 'list' }],
  ready: (a, f) => (f.points ? f.points.split('\n').length >= 2 : a.pairs.length >= 2),
  build(ctx) {
    const pairs = (ctx.fields.points ? ctx.fields.points.split('\n').map((l) => /^(.+?)\s*[:=]\s*(-?[\d.]+)/.exec(l)).filter(Boolean).map((m) => ({ label: m![1]!.trim(), value: Number(m![2]) })) : ctx.a.pairs).slice(0, 6);
    const icons = Object.keys(ICONS).filter((k) => ['chart', 'user', 'star', 'target', 'globe', 'clock', 'flag', 'bulb'].includes(k));
    const cols = Math.min(3, pairs.length);
    const cw = (ctx.W - M * 2 - 30 * (cols - 1)) / cols;
    const ch = 170;
    const objs = pairs.flatMap((p, i) => {
      const x = M + (i % cols) * (cw + 30);
      const y = 150 + Math.floor(i / cols) * (ch + 30);
      const at = 600 + i * 900;
      return [
        obj('rect', { x, y, w: cw, h: ch }, { name: `Card ${p.label}`, props: {}, style: { fill: ctx.theme.surface, stroke: ctx.theme.line, radius: 14 }, anims: [anim('fadeIn', at, 400)] }),
        obj('icon', { x: x + 20, y: y + 20, w: 44, h: 44 }, { name: 'Icon', props: { icon: icons[i % icons.length] }, anims: [anim('zoomIn', at + 200, 400, undefined, 'backOut')] }),
        obj('text', { x: x + 20, y: y + 70, w: cw - 40, h: 54 }, { name: `Value ${p.label}`, props: { text: String(p.value) }, style: { fontSize: 44, fontWeight: 700, color: ctx.theme.accent }, anims: [anim('slideIn', at + 300, 500, { direction: 'up', distance: 20 })] }),
        obj('text', { x: x + 20, y: y + 126, w: cw - 40, h: 36 }, { name: `Label ${p.label}`, props: { text: clean(p.label, 40) }, style: { fontSize: 20, color: ctx.theme.muted }, anims: [anim('fadeIn', at + 500, 400)] }),
      ];
    });
    return wrap(ctx, [scene('Key figures', 600 + pairs.length * 900 + 3500, [heading(ctx, clean(ctx.input.title, 60)), ...objs], pairs.map((p) => `${p.label}: ${p.value}`).join('. '))]);
  },
});

gen({
  id: 'math',
  name: 'Mathematical explanation',
  description: 'The teacher’s working, one line at a time, each new line highlighted as it appears.',
  keywords: ['math', 'maths', 'mathematics', 'equation', 'equations', 'solve', 'formula', 'algebra', 'calculate', 'proof', 'derivation'],
  fields: [{ key: 'points', label: 'Lines of working (one per line)', kind: 'list' }],
  ready: (a, f) => (f.points ? f.points.split('\n').filter(Boolean).length >= 2 : a.equations.length >= 2),
  build(ctx) {
    const lines = (ctx.fields.points ? ctx.fields.points.split('\n').filter((l) => l.trim()) : ctx.a.equations).slice(0, 8);
    const each = 2200;
    return wrap(ctx, [
      scene('Working', 800 + lines.length * each + 2500, [
        heading(ctx, clean(ctx.input.title, 60)),
        obj('steps', { x: M, y: 140, w: ctx.W - M * 2, h: Math.min(ctx.H - 200, lines.length * 66) }, { name: 'Working', props: { items: lines.map((l) => ({ title: clean(l, 70) })) }, style: { fontSize: 26, fontFamily: 'mono' }, anims: [anim('stagger', 800, lines.length * each, { step: each }), ...walk(lines.map((_, i) => i), 800, each)] }),
      ], lines.join('. ')),
    ]);
  },
});

gen({
  id: 'chart',
  name: 'Chart animation',
  description: 'The teacher’s numbers as a growing column chart, with the largest value called out.',
  keywords: ['chart', 'graph', 'data', 'bar chart', 'statistics', 'trend', 'growth', 'distribution', 'survey', 'results'],
  fields: [{ key: 'points', label: 'Data — "label: value", one per line', kind: 'list' }],
  ready: (a, f) => (f.points ? f.points.split('\n').length >= 2 : a.pairs.length >= 2),
  build(ctx) {
    const pairs = (ctx.fields.points ? ctx.fields.points.split('\n').map((l) => /^(.+?)\s*[:=]\s*(-?[\d.]+)/.exec(l)).filter(Boolean).map((m) => ({ label: m![1]!.trim(), value: Number(m![2]) })) : ctx.a.pairs).slice(0, 10);
    const max = pairs.reduce((b, p, i) => (p.value > pairs[b]!.value ? i : b), 0);
    return wrap(ctx, [
      scene('Chart', 1000 + pairs.length * 500 + 5000, [
        heading(ctx, clean(ctx.input.title, 60)),
        obj('chart', { x: M, y: 140, w: ctx.W - M * 2, h: ctx.H - 330 }, { name: 'Chart', props: { chartType: 'column', labels: pairs.map((p) => clean(p.label, 14)), data: pairs.map((p) => p.value) }, style: { fontSize: 24 }, anims: [anim('stagger', 600, pairs.length * 500 + 600, { step: 500 }, 'easeOut'), anim('highlight', 1600 + pairs.length * 500, 3000, { index: max })] }),
        caption(ctx, `The largest value is ${pairs[max]!.label}: ${pairs[max]!.value}.`, 1600 + pairs.length * 500),
      ], pairs.map((p) => `${p.label}: ${p.value}`).join('. ')),
    ]);
  },
});

export const GENERAL_IDS = ['process-flow', 'step-by-step', 'timeline', 'comparison', 'cause-effect', 'hierarchy', 'concept', 'infographic', 'math', 'chart'];
