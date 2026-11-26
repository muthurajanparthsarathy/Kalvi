/**
 * Programming templates. Their explanations are written here, once, and checked; the examples come from the teacher's own
 * code / numbers when the text has them, else from each template's documented example. Algorithms (sorting, searching,
 * recursion, loops, operator precedence) are really run here, step by step, so every frame shows a true state.
 */
import { anim } from '../factory.js';
import type { Scene, SceneObject } from '../types.js';
import { clean, keywordScore, type Analysis, type GenInput } from './analyze.js';
import { bulletScene, caption, connector, heading, M, obj, readMs, scene, summaryScene, titleScene, walk } from './compose.js';
import { registerTemplate, type BuildContext, type EduTemplate } from './registry.js';

type Lang = GenInput['codeLanguage'];
const LANG_NAME: Record<Lang, string> = { python: 'Python', javascript: 'JavaScript', c: 'C', cpp: 'C++', java: 'Java' };
const cLike = (l: Lang) => l === 'c' || l === 'cpp' || l === 'java';

function typeOf(value: string, lang: Lang): string {
  const v = value.trim();
  if (/^-?\d+$/.test(v)) return lang === 'python' ? 'int' : lang === 'javascript' ? 'number' : 'int';
  if (/^-?\d*\.\d+$/.test(v)) return lang === 'python' ? 'float' : lang === 'javascript' ? 'number' : 'double';
  if (/^["'].*["']$/.test(v)) return lang === 'python' ? 'str' : lang === 'java' ? 'String' : lang === 'javascript' ? 'string' : lang === 'cpp' ? 'std::string' : 'char[]';
  if (/^(True|False|true|false)$/.test(v)) return lang === 'python' ? 'bool' : lang === 'java' ? 'boolean' : 'bool';
  if (/^\[.*\]$/.test(v)) return lang === 'python' ? 'list' : 'array';
  return '';
}

function declare(lang: Lang, name: string, value: string): string {
  const t = typeOf(value, lang) || 'int';
  if (lang === 'python') return `${name} = ${value}`;
  if (lang === 'javascript') return `let ${name} = ${value};`;
  if (t === 'char[]') return `char ${name}[] = ${value};`;
  return `${t} ${name} = ${value};`;
}
const assign = (lang: Lang, name: string, value: string) => (lang === 'python' ? `${name} = ${value}` : `${name} = ${value};`);
const print = (lang: Lang, what: string) =>
  lang === 'python' ? `print(${what})` : lang === 'javascript' ? `console.log(${what});` : lang === 'java' ? `System.out.println(${what});` : lang === 'cpp' ? `std::cout << ${what} << std::endl;` : `printf("%d\\n", ${what});`;

function codeBox(ctx: BuildContext, code: string, box: { x: number; y: number; w: number; h: number }, at: number, extra: Partial<SceneObject> = {}) {
  return obj('code', box, { name: 'Code', props: { code, language: ctx.input.codeLanguage, lineNumbers: true }, style: { fontSize: ctx.W < 900 ? 16 : 20 }, anims: [anim('fadeIn', at, 400), anim('typewriter', at, Math.min(2600, code.length * 28), undefined, 'linear')], ...extra });
}

/** Two halves of the stage below the heading: left (code / text) and right (diagram). */
function halves(ctx: BuildContext) {
  const top = 130;
  const h = ctx.H - top - 170;
  const w = (ctx.W - M * 3) / 2;
  return { left: { x: M, y: top, w, h }, right: { x: M * 2 + w, y: top, w, h } };
}

const lit = (v: string) => /^(-?\d+(\.\d+)?|["'][^"']*["']|True|False|true|false)$/.test(v.trim());
const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10000) / 10000));

/** Overview in the teacher's own words, when they wrote a description. */
function overview(ctx: BuildContext): Scene[] {
  const s = ctx.a.sentences.filter((x) => x !== ctx.input.title).slice(0, 4);
  if (!s.length) return [];
  return [bulletScene(ctx, 'Overview', 'In this lesson', s.map((x) => clean(x, 110)), s.join(' '))];
}

function frame(ctx: BuildContext, subtitle: string, body: Scene[], takeaways: string[]): Scene[] {
  return [titleScene(ctx, ctx.input.title, subtitle), ...overview(ctx), ...body, summaryScene(ctx, takeaways)];
}

const prog = (t: Omit<EduTemplate, 'category'>) => registerTemplate({ ...t, category: 'programming', match: t.match ?? ((a, i) => keywordScore(a, i.title, t.keywords)) });

// ───────────── Variables and data types ─────────────

prog({
  id: 'variables',
  name: 'Variables and data types',
  description: 'Names, values, assignment and re-assignment, with the memory model of the chosen language and a table of its basic types.',
  keywords: ['variable', 'variables', 'assignment', 'assignments', 'assign', 'reassign', 'data type', 'data types', 'datatype'],
  strong: ['data type', 'data types', 'datatype', 'variable assignment'],
  fields: [{ key: 'code', label: 'Assignments (one per line)', kind: 'code', hint: 'age = 21' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const given = ctx.a.assignments.filter((x) => lit(x.value));
    let first = given.filter((x, i) => given.findIndex((y) => y.name === x.name) === i).slice(0, 3);
    let update = given.find((x, i) => given.findIndex((y) => y.name === x.name) !== i) ?? null;
    if (!first.length) {
      first = [{ name: 'age', value: '21' }, { name: 'name', value: '"Asha"' }];
      ctx.note('No assignments were found in the text, so the example age = 21, name = "Asha" is used.');
    }
    if (!update) {
      const n = first.find((x) => /^-?\d+$/.test(x.value)) ?? first[0]!;
      update = { name: n.name, value: /^-?\d+$/.test(n.value) ? String(Number(n.value) + 1) : n.value };
    }
    const { left, right } = halves(ctx);
    const code1 = first.map((x) => declare(lang, x.name, x.value)).join('\n');
    const scenes: Scene[] = [];
    const py = lang === 'python';

    if (ctx.input.level === 'BEGINNER')
      scenes.push(
        bulletScene(ctx, 'What is a variable', 'What is a variable?', py
          ? ['A variable is a name that refers to a value.', 'You create one by assigning: name = value.', 'Later, the name gives you the value back.', 'Assigning again makes the name refer to a new value.']
          : ['A variable is a named place in memory that holds a value.', `In ${LANG_NAME[lang]}, ${lang === 'javascript' ? 'you declare it with let or const.' : 'each variable has a declared type.'}`, 'Assigning stores a value in that place.', 'Assigning again replaces the value stored there.']),
      );

    // Creating them.
    const diag: SceneObject[] = [];
    const rowH = Math.min(120, right.h / first.length);
    first.forEach((x, i) => {
      const y = right.y + i * rowH;
      const at = 1400 + i * 900;
      if (py) {
        const tag = obj('rect', { x: right.x, y: y + 20, w: right.w * 0.32, h: 56 }, { name: `Name ${x.name}`, props: { text: x.name }, style: { fontFamily: 'mono', fontSize: 22, fill: ctx.theme.surface, stroke: ctx.theme.accent }, anims: [anim('zoomIn', at, 400, undefined, 'backOut')] });
        const val = obj('memory', { x: right.x + right.w * 0.58, y: y + 4, w: right.w * 0.42, h: Math.min(96, rowH - 8) }, { name: `Object ${x.value}`, props: { address: `${typeOf(x.value, lang)} object`, value: x.value, label: '' }, style: { fontSize: 22 }, anims: [anim('fadeIn', at + 250, 400)] });
        diag.push(tag, val, connector(tag, val, at + 650, 'refers to'));
      } else {
        diag.push(obj('variable', { x: right.x, y: y + 4, w: right.w * 0.7, h: Math.min(100, rowH - 8) }, { name: `Variable ${x.name}`, props: { name: x.name, value: x.value, dataType: typeOf(x.value, lang) }, style: { fontSize: 24 }, anims: [anim('slideIn', at, 500, { direction: 'right', distance: 60 })] }));
      }
    });
    scenes.push(
      scene('Creating variables', readMs(code1) + 900 * first.length + 2500, [
        heading(ctx, 'Creating variables'),
        codeBox(ctx, code1, { ...left, h: Math.min(left.h, 60 + first.length * 34) }, 500),
        ...diag,
        caption(ctx, py ? 'Each assignment creates a value object, and the name on the left now refers to it.' : 'Each declaration reserves a place in memory with a name and a type, and stores the value there.', 1400 + first.length * 900),
      ], py ? 'An assignment creates the value, then binds the name to it.' : 'A declaration names a place in memory; the value is stored in it.'),
    );

    // Re-assigning.
    const code2 = `${code1}\n${assign(lang, update.name, update.value)}`;
    const lastLine = code2.split('\n').length - 1;
    const u: SceneObject[] = [];
    const old = first.find((x) => x.name === update!.name) ?? first[0]!;
    const T = 2600;
    if (py) {
      const tag = obj('rect', { x: right.x, y: right.y + 40, w: right.w * 0.32, h: 56 }, { name: `Name ${update.name}`, props: { text: update.name }, style: { fontFamily: 'mono', fontSize: 22, fill: ctx.theme.surface, stroke: ctx.theme.accent } });
      const oldV = obj('memory', { x: right.x + right.w * 0.58, y: right.y, w: right.w * 0.42, h: 96 }, { name: 'Old object', props: { address: `${typeOf(old.value, lang)} object`, value: old.value }, anims: [anim('fadeOut', T + 2200, 700)] });
      const newV = obj('memory', { x: right.x + right.w * 0.58, y: right.y + 150, w: right.w * 0.42, h: 96 }, { name: 'New object', props: { address: `${typeOf(update.value, lang)} object`, value: update.value }, anims: [anim('zoomIn', T, 450, undefined, 'backOut')] });
      const c1 = connector(tag, oldV, 0, 'refers to', { anims: [anim('fadeOut', T + 500, 300)] });
      const c2 = connector(tag, newV, T + 700, 'refers to');
      u.push(tag, oldV, newV, c1, c2);
    } else {
      u.push(
        obj('variable', { x: right.x, y: right.y + 40, w: right.w * 0.7, h: 100 }, { name: 'Before', props: { name: update.name, value: old.value, dataType: typeOf(old.value, lang) }, end: T + 400, anims: [anim('highlight', T - 600, 1000)] }),
        obj('variable', { x: right.x, y: right.y + 40, w: right.w * 0.7, h: 100 }, { name: 'After', props: { name: update.name, value: update.value, dataType: typeOf(old.value, lang) }, start: T + 400, anims: [anim('pulse', T + 400, 700)] }),
      );
    }
    scenes.push(
      scene('Updating a variable', 9000, [
        heading(ctx, `Updating ${update.name}`),
        codeBox(ctx, code2, { ...left, h: Math.min(left.h, 60 + (lastLine + 1) * 34) }, 300, { props: { code: code2, language: lang, lineNumbers: true, active: [] }, anims: [anim('fadeIn', 300, 400), anim('highlight', T - 600, 5000, { index: lastLine }, 'linear')] }),
        ...u,
        caption(ctx, py
          ? `${update.name} now refers to a new object, ${update.value}. ${/^-?\d/.test(old.value) || /^["']/.test(old.value) ? 'Numbers and strings are immutable, so the old object is not changed; Python frees it once nothing refers to it.' : 'The old object is freed once nothing refers to it.'}`
          : `The new value ${update.value} replaces ${old.value} in the same place in memory.`, T + 1200),
      ], `When we assign ${update.name} again, ${py ? 'the name is re-bound to a new object' : 'the stored value is replaced'}.`),
    );

    // Aliasing (Python, past beginner): two names, one list.
    if (py && ctx.input.level !== 'BEGINNER') {
      const code3 = 'a = [1, 2]\nb = a\nb.append(3)\nprint(a)   # [1, 2, 3]';
      const na = obj('rect', { x: right.x, y: right.y + 10, w: 110, h: 54 }, { name: 'Name a', props: { text: 'a' }, style: { fontFamily: 'mono', fontSize: 22, fill: ctx.theme.surface, stroke: ctx.theme.accent }, anims: [anim('fadeIn', 1200, 300)] });
      const nb = obj('rect', { x: right.x, y: right.y + 170, w: 110, h: 54 }, { name: 'Name b', props: { text: 'b' }, style: { fontFamily: 'mono', fontSize: 22, fill: ctx.theme.surface, stroke: ctx.theme.accent }, anims: [anim('fadeIn', 2600, 300)] });
      const l1 = obj('array', { x: right.x + right.w * 0.42, y: right.y + 70, w: right.w * 0.5, h: 80 }, { name: 'List before', props: { values: ['1', '2'], showIndex: true }, end: 4400 });
      const l2 = obj('array', { x: right.x + right.w * 0.42, y: right.y + 70, w: right.w * 0.58, h: 80 }, { name: 'List after', props: { values: ['1', '2', '3'], showIndex: true, active: [2] }, start: 4400 });
      scenes.push(
        scene('Two names, one object', 10000, [
          heading(ctx, 'Two names, one object'),
          codeBox(ctx, code3, { ...left, h: 190 }, 300, { anims: [anim('fadeIn', 300, 300), ...walk([0, 1, 2, 3], 1200, 1500)] }),
          na, nb, l1, l2,
          connector(na, l1, 1500), connector(nb, l1, 2900, '', { end: 4400 }),
          connector(na, l2, 0, '', { start: 4400, anims: [] }), connector(nb, l2, 0, '', { start: 4400, anims: [] }),
          caption(ctx, 'b = a copies the reference, not the list. Changing the list through b is seen through a too.', 5200),
        ], 'Assigning one name to another shares the same object.'),
      );
    }

    // Types table.
    const rows: string[][] =
      lang === 'python'
        ? [['Type', 'Example', 'Holds'], ['int', '42', 'Whole numbers'], ['float', '3.14', 'Decimal numbers'], ['str', '"hello"', 'Text'], ['bool', 'True', 'True or False'], ['list', '[1, 2, 3]', 'An ordered collection']]
        : lang === 'javascript'
          ? [['Type', 'Example', 'Holds'], ['number', '42, 3.14', 'Numbers (whole and decimal)'], ['string', "'hello'", 'Text'], ['boolean', 'true', 'true or false'], ['undefined', 'let x;', 'No value assigned yet'], ['object', '{ a: 1 }', 'Keyed collections']]
          : [['Type', 'Example', 'Holds'], ['int', '42', 'Whole numbers'], ['double', '3.14', 'Decimal numbers'], ['char', "'A'", 'One character'], [lang === 'c' ? '_Bool / int' : 'bool' + (lang === 'java' ? 'ean' : ''), lang === 'c' ? '1' : 'true', 'True or false'], [lang === 'java' ? 'String' : lang === 'cpp' ? 'std::string' : 'char[]', '"hello"', 'Text']];
    scenes.push(
      scene('Data types', readMs(rows.flat().join(' ')) + 1500, [
        heading(ctx, `Common data types in ${LANG_NAME[lang]}`),
        obj('table', { x: M, y: 140, w: ctx.W - M * 2, h: Math.min(ctx.H - 330, rows.length * 56) }, { name: 'Types', props: { rows, header: true }, style: { fontSize: 22 }, anims: [anim('stagger', 500, 2600, { step: 420 })] }),
        caption(ctx, py || lang === 'javascript' ? 'The type belongs to the value, so the same name can later refer to a value of another type.' : 'The type is fixed when the variable is declared, and decides what values it can hold.', 3400),
      ], 'Every value has a type, which decides what you can do with it.'),
    );

    return frame(ctx, `${LANG_NAME[lang]} · how values are stored and changed`, scenes, py
      ? ['A variable is a name that refers to a value.', 'Assignment binds the name to a value.', 'Re-assigning binds it to a new value.', 'Values have types: int, float, str, bool, list …']
      : ['A variable is a named place in memory.', 'Its type decides what it can hold.', 'Assigning stores a value; re-assigning replaces it.']);
  },
});

// ───────────── Operators (expressions evaluated by precedence) ─────────────

type Tok = { k: 'n'; v: number } | { k: 'op'; v: string } | { k: 'p'; v: '(' | ')' };
function tokenize(expr: string): Tok[] | null {
  const out: Tok[] = [];
  const re = /\s*(\d+(?:\.\d+)?|\/\/|\*\*|[-+*/%()])/y;
  let i = 0;
  while (i < expr.trim().length) {
    re.lastIndex = i;
    const m = re.exec(expr.trim());
    if (!m) return null;
    const t = m[1]!;
    if (/^\d/.test(t)) out.push({ k: 'n', v: Number(t) });
    else if (t === '(' || t === ')') out.push({ k: 'p', v: t });
    else out.push({ k: 'op', v: t });
    i = re.lastIndex;
  }
  return out.length ? out : null;
}
const PREC: Record<string, number> = { '**': 3, '*': 2, '/': 2, '//': 2, '%': 2, '+': 1, '-': 1 };
function apply(op: string, a: number, b: number, lang: Lang): number | null {
  const ints = Number.isInteger(a) && Number.isInteger(b);
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '**': return lang === 'python' || lang === 'javascript' ? a ** b : null;
    case '/': if (b === 0) return null; return cLike(lang) && ints ? Math.trunc(a / b) : a / b;
    case '//': if (b === 0 || lang !== 'python') return null; return Math.floor(a / b);
    case '%': if (b === 0) return null; return lang === 'python' ? ((a % b) + b) % b : a % b;
  }
  return null;
}
const show = (ts: Tok[]) => ts.map((t) => (t.k === 'n' ? fmtNum(t.v) : t.v)).join(' ').replace(/\( /g, '(').replace(/ \)/g, ')');
/** Every intermediate form of an expression, reducing the highest-precedence operation first (left to right; ** right to left). */
export function evalSteps(expr: string, lang: Lang): string[] | null {
  let ts = tokenize(expr);
  if (!ts || !ts.some((t) => t.k === 'op')) return null;
  const out = [show(ts)];
  for (let guard = 0; guard < 30 && ts.length > 1; guard++) {
    // innermost parentheses
    let lo: number = 0;
    let hi: number = ts.length;
    for (let i = 0; i < ts.length; i++) {
      if (ts[i]!.k === 'p' && ts[i]!.v === '(') lo = i + 1;
      if (ts[i]!.k === 'p' && ts[i]!.v === ')') {
        hi = i;
        break;
      }
    }
    const seg = ts.slice(lo, hi);
    if (seg.length === 1 && lo > 0) {
      ts = [...ts.slice(0, lo - 1), seg[0]!, ...ts.slice(hi + 1)];
      continue;
    }
    // unary minus on a number at the start
    let best = -1;
    let bp = -1;
    for (let i = 1; i < seg.length - 1; i++) {
      const t = seg[i]!;
      if (t.k !== 'op' || seg[i - 1]!.k !== 'n' || seg[i + 1]!.k !== 'n') continue;
      const p = PREC[t.v] ?? 0;
      if (p > bp || (p === bp && t.v === '**')) {
        bp = p;
        best = i;
      }
    }
    if (best < 0) return null;
    const a = seg[best - 1] as { v: number };
    const b = seg[best + 1] as { v: number };
    const r = apply((seg[best] as { v: string }).v, a.v, b.v, lang);
    if (r == null || !Number.isFinite(r)) return null;
    const at = lo + best - 1;
    ts = [...ts.slice(0, at), { k: 'n', v: r }, ...ts.slice(at + 3)];
    out.push(show(ts));
  }
  return ts.length === 1 && ts[0]!.k === 'n' ? out : null;
}

prog({
  id: 'operators',
  name: 'Operators',
  description: 'Arithmetic, comparison and logical operators, and how an expression is evaluated step by step by precedence.',
  keywords: ['operator', 'operators', 'operator precedence', 'precedence', 'arithmetic operators', 'modulus', 'modulo', 'comparison operators', 'logical operators'],
  strong: ['operator precedence', 'modulo', 'modulus', 'logical operators', 'arithmetic operators'],
  fields: [{ key: 'expression', label: 'Expression to evaluate', kind: 'text', hint: '7 + 3 * 2' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const candidates = [ctx.fields.expression, ...ctx.a.assignments.map((x) => x.value), ...ctx.a.code].filter(Boolean) as string[];
    let steps: string[] | null = null;
    for (const c of candidates) if ((steps = evalSteps(c, lang))) break;
    if (!steps) {
      steps = evalSteps('7 + 3 * 2 - (8 - 4) / 2', lang)!;
      ctx.note('No arithmetic expression with numbers was found, so 7 + 3 * 2 - (8 - 4) / 2 is used.');
    }
    const logic = lang === 'python' ? ['and', 'or', 'not'] : ['&&', '||', '!'];
    const rows = [
      ['Kind', 'Operators', 'Example → result'],
      ['Arithmetic', lang === 'python' ? '+  -  *  /  //  %  **' : '+  -  *  /  %', lang === 'python' ? '7 // 2 → 3' : cLike(lang) ? '7 / 2 → 3 (integers)' : '7 % 2 → 1'],
      ['Comparison', '==  !=  <  >  <=  >=', '5 > 3 → ' + (lang === 'python' ? 'True' : 'true')],
      ['Logical', logic.join('  '), `${lang === 'python' ? 'True and False → False' : 'true && false → false'}`],
      ['Assignment', '=  +=  -=  *=', 'x += 2 adds 2 to x'],
    ];
    const lineH = 54;
    const lines = steps.map((s, i) =>
      obj('text', { x: M + 40, y: 150 + i * lineH, w: ctx.W - M * 2 - 80, h: lineH }, { name: `Step ${i + 1}`, props: { text: i === 0 ? s : `= ${s}` }, style: { fontFamily: 'mono', fontSize: 30, fontWeight: i === steps!.length - 1 ? 700 : 500, color: i === steps!.length - 1 ? ctx.theme.accent : undefined }, anims: [anim('slideIn', 600 + i * 1500, 500, { direction: 'up', distance: 20 })] }),
    );
    return frame(ctx, `${LANG_NAME[lang]} · operators and precedence`, [
      scene('Kinds of operators', readMs(rows.flat().join(' ')) + 1500, [heading(ctx, 'Kinds of operators'), obj('table', { x: M, y: 140, w: ctx.W - M * 2, h: 300 }, { name: 'Operators', props: { rows, header: true }, style: { fontSize: 21 }, anims: [anim('stagger', 500, 2400, { step: 450 })] })], 'Operators combine values into new values.'),
      scene('Evaluating an expression', 2600 + steps.length * 1500 + 2500, [
        heading(ctx, 'Evaluating step by step'),
        ...lines.slice(0, Math.floor((ctx.H - 330) / lineH)),
        caption(ctx, `Brackets first, then ${lang === 'python' || lang === 'javascript' ? '**, then ' : ''}* / % before + -, left to right.${cLike(lang) ? ' Dividing two integers keeps only the whole part.' : ''}`, 900 + steps.length * 1500),
      ], `The expression ${steps[0]} evaluates to ${steps[steps.length - 1]}.`),
    ], ['Operators turn values into new values.', 'Precedence decides the order: brackets, then * / %, then + -.', `The example evaluates to ${steps[steps.length - 1]}.`]);
  },
});

// ───────────── If / else ─────────────

function compare(a: number, op: string, b: number): boolean | null {
  switch (op) {
    case '>': return a > b;
    case '<': return a < b;
    case '>=': return a >= b;
    case '<=': return a <= b;
    case '==': return a === b;
    case '!=': return a !== b;
  }
  return null;
}

prog({
  id: 'if-else',
  name: 'If / else conditions',
  description: 'A decision in a flowchart and in code: the condition is checked, and only one branch runs.',
  keywords: ['if statement', 'if statements', 'if-else', 'if else', 'elif', 'else if', 'conditional statement', 'conditional statements', 'conditionals', 'branching'],
  strong: ['if statement', 'if-else', 'if else', 'elif', 'conditional statement'],
  fields: [{ key: 'condition', label: 'Condition', kind: 'text', hint: 'marks >= 40' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const src = [ctx.fields.condition, ...ctx.a.code].filter(Boolean).join('\n');
    const m = /([A-Za-z_]\w*)\s*(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?)/.exec(src);
    let name = 'marks';
    let op = '>=';
    let limit = 40;
    if (m) [name, op, limit] = [m[1]!, m[2]!, Number(m[3])];
    else ctx.note('No condition like "x > 5" was found, so marks >= 40 is used.');
    const known = ctx.a.assignments.find((x) => x.name === name && /^-?\d+(\.\d+)?$/.test(x.value));
    const value = known ? Number(known.value) : limit + 25;
    const pass = compare(value, op, limit)!;
    const cond = `${name} ${op} ${limit}`;
    const yes = lang === 'python' ? 'print("Yes")' : print(lang, '"Yes"');
    const no = lang === 'python' ? 'print("No")' : print(lang, '"No"');
    const code = lang === 'python' ? `${name} = ${value}\nif ${cond}:\n    ${yes}\nelse:\n    ${no}` : `${declare(lang, name, String(value))}\nif (${cond}) {\n    ${yes}\n} else {\n    ${no}\n}`;
    const { left, right } = halves(ctx);
    const cx = right.x + right.w / 2;
    const start = obj('flow', { x: cx - 90, y: right.y, w: 180, h: 54 }, { name: 'Start', props: { shape: 'terminator', text: `${name} = ${value}` }, style: { fontSize: 20 }, anims: [anim('fadeIn', 400, 400)] });
    const dec = obj('flow', { x: cx - 120, y: right.y + 90, w: 240, h: 110 }, { name: 'Decision', props: { shape: 'decision', text: `${cond} ?` }, style: { fontSize: 20 }, anims: [anim('zoomIn', 1000, 500, undefined, 'backOut'), anim('highlight', 2600, 1600)] });
    const yb = obj('flow', { x: right.x, y: right.y + 250, w: right.w * 0.42, h: 64 }, { name: 'Yes branch', props: { shape: 'process', text: 'Yes' }, style: { fontSize: 20 }, anims: [anim('fadeIn', 1800, 400), ...(pass ? [anim('highlight', 4600, 3500)] : [])] });
    const nb = obj('flow', { x: right.x + right.w * 0.58, y: right.y + 250, w: right.w * 0.42, h: 64 }, { name: 'No branch', props: { shape: 'process', text: 'No' }, style: { fontSize: 20 }, anims: [anim('fadeIn', 1800, 400), ...(!pass ? [anim('highlight', 4600, 3500)] : [])] });
    const lines = code.split('\n');
    const condLine = lines.findIndex((l) => l.includes('if'));
    const branchLine = lines.findIndex((l) => l.includes(pass ? yes : no));
    return frame(ctx, `${LANG_NAME[lang]} · making decisions`, [
      ...(ctx.input.level === 'BEGINNER' ? [bulletScene(ctx, 'Why conditions', 'Why do we need conditions?', ['Programs often need to choose what to do.', 'A condition is a check that is either true or false.', 'If it is true, one block runs; otherwise the else block runs.'])] : []),
      scene('The decision', 12000, [
        heading(ctx, 'Checking a condition'),
        codeBox(ctx, code, { ...left, h: Math.min(left.h, 50 + lines.length * 32) }, 300, { anims: [anim('fadeIn', 300, 300), anim('highlight', 2600, 1800, { index: condLine }), anim('highlight', 4600, 3500, { index: branchLine })] }),
        start, dec, yb, nb,
        connector(start, dec, 800), connector(dec, yb, 2000, 'true'), connector(dec, nb, 2000, 'false'),
        caption(ctx, `${name} is ${value}, so ${cond} is ${pass ? (lang === 'python' ? 'True' : 'true') : lang === 'python' ? 'False' : 'false'} — only the ${pass ? 'if' : 'else'} block runs.`, 4800),
      ], `With ${name} equal to ${value}, the condition ${cond} is ${pass}, so the ${pass ? 'if' : 'else'} branch runs.`),
    ], ['A condition is either true or false.', 'if runs its block when the condition is true.', 'else runs when it is false — exactly one branch runs.']);
  },
});

// ───────────── Loops ─────────────

const LOOPING = /\b(?:loop|loops|looping|iterate|iterates|iterating|iteration|iterations|traverse|traversing|for each|foreach|(?:each|every) (?:element|number|item|value)s?|one by one|step by step|oru oru|ovvoru|ovvonna|ovonna)\b/i;
const SUMMING = /\b(?:sum|sums|summing|summation|total|add|adds|adding|addition|kootu|koottu|kuttu)\b/i;
// "5 numbers", "4 elements": how many, not one of them (unless it's the end of the list itself: "5, 2, 1, 4 numbers").
const COUNTED = /(?<![\d.,]\s*)\b\d{1,2}\s*(?:numbers?|elements?|values?|items?|integers?)\b/gi;
const RUN = /(?<![\w.])-?\d+(?:\.\d+)?(?:\s*(?:,|;|\band\b|&|\s)\s*-?\d+(?:\.\d+)?)+(?![\w.])/g;

/**
 * "Iterate each element and sum it — numbers are 5,2,1,4", "oru oru number ah eduthu sum pannu: 4 8 15 16 23": a loop
 * adding up the teacher's own numbers. The for-loop template works out every pass from them (each value, the running
 * total), so the text gets it as is — a small model would only guess the totals. The numbers (up to 7), or null when the
 * text isn't that.
 */
export function loopSumOf(text: string): number[] | null {
  if (!LOOPING.test(text) || !SUMMING.test(text)) return null;
  const runs = [...text.replace(COUNTED, ' ').matchAll(RUN)].map((m) => m[0].split(/\s*(?:,|;|\band\b|&)\s*|\s+/).filter(Boolean).map(Number).filter(Number.isFinite));
  const best = runs.sort((a, b) => b.length - a.length)[0];
  return best && best.length >= 2 ? best.slice(0, 7) : null;
}

function numbers(ctx: BuildContext, fallback: number[], max = 8, key = 'values') {
  const f = ctx.fields[key]?.split(/[,\s]+/).map(Number).filter(Number.isFinite);
  if (f && f.length >= 2) return f.slice(0, max);
  const said = key === 'values' ? loopSumOf(ctx.a.text) : null;
  if (said) return said.slice(0, max);
  const l = ctx.a.numberLists.find((x) => x.length >= 2);
  if (l) return l.slice(0, max);
  ctx.note(`No list of numbers was found, so [${fallback.join(', ')}] is used.`);
  return fallback;
}

prog({
  id: 'for-loop',
  name: 'For loops',
  description: 'A for loop walking a list: the loop variable takes each value in turn while a running total is traced.',
  keywords: ['for loop', 'for loops', 'loop', 'loops', 'iterate', 'iteration', 'iterating', 'for each'],
  strong: ['for loop', 'for loops'],
  fields: [{ key: 'values', label: 'Values to loop over', kind: 'list', hint: '3, 5, 2, 8' }],
  match: (a, i) => keywordScore(a, i.title, ['for loop', 'for loops', 'iterate', 'iteration', 'for each']) * 1.2 + (/\bwhile (loop|loops)\b/.test(a.lower) ? 0 : keywordScore(a, i.title, ['loop', 'loops'])),
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const vals = numbers(ctx, [3, 5, 2, 8], 7);
    const code =
      lang === 'python'
        ? `nums = [${vals.join(', ')}]\ntotal = 0\nfor n in nums:\n    total = total + n\nprint(total)`
        : lang === 'javascript'
          ? `const nums = [${vals.join(', ')}];\nlet total = 0;\nfor (const n of nums) {\n    total = total + n;\n}\nconsole.log(total);`
          : `int nums[] = {${vals.join(', ')}};\nint total = 0;\nfor (int i = 0; i < ${vals.length}; i++) {\n    total = total + nums[i];\n}\n${print(lang, 'total')}`;
    const lines = code.split('\n');
    const loopLine = lines.findIndex((l) => l.trimStart().startsWith('for'));
    const bodyLine = loopLine + 1;
    const { left, right } = halves(ctx);
    const each = 1800;
    const t0 = 2400;
    let total = 0;
    const objs: SceneObject[] = [];
    const nName = cLike(lang) ? 'nums[i]' : 'n';
    const trace: string[][] = [[cLike(lang) ? 'i' : 'step', nName, `total + ${nName}`, 'total']];
    vals.forEach((v, i) => {
      const before = total;
      total += v;
      const s = t0 + i * each;
      // This pass's sum, worked out: "total = 0 + 5 = 5".
      objs.push(obj('text', { x: right.x, y: right.y + 250, w: right.w, h: 44 }, { name: `Sum ${i + 1}`, props: { text: `total = ${fmtNum(before)} + ${fmtNum(v)} = ${fmtNum(total)}` }, start: s + each * 0.5, end: i === vals.length - 1 ? null : s + each * 1.5, style: { fontFamily: 'mono', fontSize: 26, fontWeight: 600, color: ctx.theme.accent }, anims: [anim('fadeIn', s + each * 0.5, 300)] }));
      objs.push(obj('variable', { x: right.x, y: right.y + 130, w: right.w * 0.42, h: 96 }, { name: `${nName} = ${v}`, props: { name: nName, value: fmtNum(v) }, start: s, end: s + each, style: { fontSize: 24 } }));
      objs.push(obj('variable', { x: right.x + right.w * 0.55, y: right.y + 130, w: right.w * 0.42, h: 96 }, { name: `total = ${total}`, props: { name: 'total', value: fmtNum(total) }, start: s + each * 0.5, end: i === vals.length - 1 ? null : s + each * 1.5, style: { fontSize: 24 }, anims: [anim('pulse', s + each * 0.5, 500)] }));
      trace.push([String(i), fmtNum(v), `${fmtNum(before)} + ${fmtNum(v)}`, fmtNum(total)]);
    });
    objs.push(obj('variable', { x: right.x + right.w * 0.55, y: right.y + 130, w: right.w * 0.42, h: 96 }, { name: 'total = 0', props: { name: 'total', value: '0' }, end: t0 + each * 0.5, style: { fontSize: 24 } }));
    const arr = obj('array', { x: right.x, y: right.y, w: right.w, h: 90 }, { name: 'nums', props: { values: vals.map(fmtNum), showIndex: true }, style: { fontSize: 24 }, anims: [anim('stagger', 600, 900, { step: 120 }), ...walk(vals.map((_, i) => i), t0, each)] });
    const codeLines: SceneObject = codeBox(ctx, code, { ...left, h: Math.min(left.h, 50 + lines.length * 32) }, 300, {
      anims: [anim('fadeIn', 300, 300), ...vals.flatMap((_, i) => [anim('highlight', t0 + i * each, each * 0.5, { index: loopLine }, 'linear'), anim('highlight', t0 + i * each + each * 0.5, each * 0.5, { index: bodyLine }, 'linear')]), anim('highlight', t0 + vals.length * each, 1800, { index: lines.length - 1 })],
    });
    const traceScene = scene('Trace table', readMs(trace.flat().join(' ')) + 600 * vals.length, [heading(ctx, 'Tracing the loop'), obj('table', { x: M, y: 140, w: Math.min(640, ctx.W - M * 2), h: Math.min(ctx.H - 320, 48 * trace.length) }, { name: 'Trace', props: { rows: trace, header: true }, style: { fontSize: 22, fontFamily: 'mono' }, anims: [anim('stagger', 400, 600 * trace.length, { step: 600 })] }), caption(ctx, `After the last pass the loop ends, and total is ${fmtNum(total)}.`, 600 * trace.length + 500)], 'A trace table records every pass of the loop.');
    return frame(ctx, `${LANG_NAME[lang]} · repeating work for every item`, [
      scene('Looping over a list', t0 + vals.length * each + 3000, [heading(ctx, 'One pass for every item'), codeLines, arr, ...objs, caption(ctx, `The loop body runs ${vals.length} times — once for each value — and total ends at ${fmtNum(total)}.`, t0 + vals.length * each)], `The loop visits each of the ${vals.length} values in order and adds it to total.`),
      traceScene,
    ], ['A for loop runs its body once per item.', 'The loop variable holds the current item.', `Summing ${vals.map(fmtNum).join(', ')} gives ${fmtNum(total)}.`]);
  },
});

prog({
  id: 'while-loop',
  name: 'While loops',
  description: 'A while loop that checks its condition before every pass, counting down until the condition becomes false.',
  keywords: ['while loop', 'while loops', 'do while', 'do-while'],
  strong: ['while loop', 'while loops', 'do while', 'do-while'],
  fields: [{ key: 'start', label: 'Start value', kind: 'number', hint: '3' }],
  match: (a, i) => keywordScore(a, i.title, ['while loop', 'while loops', 'do while', 'do-while']) * 1.4,
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const given = Number(ctx.fields.start ?? ctx.a.assignments.find((x) => /^\d+$/.test(x.value))?.value);
    const n = Number.isInteger(given) && given > 0 && given <= 6 ? given : 3;
    const code = lang === 'python' ? `count = ${n}\nwhile count > 0:\n    print(count)\n    count = count - 1\nprint("Done")` : `${declare(lang, 'count', String(n))}\nwhile (count > 0) {\n    ${print(lang, 'count')}\n    count = count - 1;\n}\n${print(lang, '"Done"').replace('%d', '%s')}`;
    const lines = code.split('\n');
    const { left, right } = halves(ctx);
    const each = 2200;
    const t0 = 2000;
    const objs: SceneObject[] = [];
    const out: SceneObject[] = [];
    for (let k = 0; k <= n; k++) {
      const s = t0 + k * each;
      const c = n - k;
      objs.push(obj('variable', { x: right.x, y: right.y, w: right.w * 0.45, h: 96 }, { name: `count = ${c}`, props: { name: 'count', value: String(c) }, start: k === 0 ? 0 : s, end: k === n ? null : s + each, style: { fontSize: 26 } }));
      objs.push(obj('text', { x: right.x + right.w * 0.52, y: right.y + 20, w: right.w * 0.48, h: 60 }, { name: `Check ${k}`, props: { text: `${c} > 0 → ${c > 0 ? (lang === 'python' ? 'True' : 'true') : lang === 'python' ? 'False' : 'false'}` }, start: s, end: k === n ? null : s + each, style: { fontFamily: 'mono', fontSize: 24, color: c > 0 ? ctx.theme.accent : ctx.theme.warm } }));
      if (c > 0) out.push(obj('text', { x: right.x + 20, y: right.y + 170 + k * 38, w: 200, h: 36 }, { name: `Output ${c}`, props: { text: String(c) }, start: s + each * 0.4, style: { fontFamily: 'mono', fontSize: 24 } }));
    }
    out.push(obj('text', { x: right.x + 20, y: right.y + 170 + n * 38, w: 200, h: 36 }, { name: 'Output Done', props: { text: 'Done' }, start: t0 + n * each + 800, style: { fontFamily: 'mono', fontSize: 24 } }));
    const panel = obj('rect', { x: right.x, y: right.y + 150, w: right.w, h: Math.min(right.h - 150, 60 + (n + 1) * 38) }, { name: 'Output panel', props: {}, style: { fill: ctx.theme.surface, stroke: ctx.theme.line, radius: 10 }, anims: [anim('fadeIn', 1200, 400)] });
    const condLine = lines.findIndex((l) => l.includes('while'));
    return frame(ctx, `${LANG_NAME[lang]} · repeating while a condition holds`, [
      scene('Counting down', t0 + (n + 1) * each + 2500, [
        heading(ctx, 'Check, run, repeat'),
        codeBox(ctx, code, { ...left, h: Math.min(left.h, 50 + lines.length * 32) }, 300, { anims: [anim('fadeIn', 300, 300), ...Array.from({ length: n + 1 }, (_, k) => anim('highlight', t0 + k * each, 900, { index: condLine }, 'linear'))] }),
        panel, ...objs, ...out,
        caption(ctx, `The condition is checked ${n + 1} times: ${n} times true, then once false, which ends the loop.`, t0 + n * each + 1200),
      ], `The loop prints ${Array.from({ length: n }, (_, i) => n - i).join(', ')} and stops when count reaches 0.`),
      bulletScene(ctx, 'Careful', 'Avoiding endless loops', ['Something inside the loop must change the condition.', 'Here, count = count - 1 moves count towards 0.', 'Without it, count > 0 would stay true for ever.']),
    ], ['A while loop checks its condition before each pass.', 'It stops as soon as the condition is false.', 'The body must change something the condition depends on.']);
  },
});

// ───────────── Functions ─────────────

prog({
  id: 'functions',
  name: 'Functions',
  description: 'Defining a function, calling it with arguments, the parameters receiving them, and the value it returns.',
  keywords: ['function', 'functions', 'def', 'parameter', 'parameters', 'argument', 'arguments', 'return value', 'function call'],
  strong: ['return value', 'function call', 'def'],
  fields: [{ key: 'code', label: 'Function code', kind: 'code', hint: 'def add(a, b):\n    return a + b' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const own = ctx.a.defs[0];
    const name = own?.name ?? 'add';
    const params = own?.params.length ? own.params.slice(0, 3) : ['a', 'b'];
    const args = params.map((_, i) => [2, 3, 4][i]!);
    const knownSum = !own;
    if (own) ctx.note(`Your function ${name}(${params.join(', ')}) is shown as written; its result isn't worked out, since its body isn't run.`);
    const def =
      own && ctx.a.code.length
        ? ctx.a.code.join('\n')
        : lang === 'python'
          ? `def add(a, b):\n    result = a + b\n    return result\n\ntotal = add(2, 3)\nprint(total)`
          : lang === 'javascript'
            ? `function add(a, b) {\n    const result = a + b;\n    return result;\n}\n\nconst total = add(2, 3);\nconsole.log(total);`
            : `int add(int a, int b) {\n    int result = a + b;\n    return result;\n}\n\nint total = add(2, 3);\n${print(lang, 'total')}`;
    const { left, right } = halves(ctx);
    const caller = obj('flow', { x: right.x, y: right.y + 10, w: right.w * 0.42, h: 70 }, { name: 'Caller', props: { shape: 'process', text: `${name}(${args.join(', ')})` }, style: { fontFamily: 'mono', fontSize: 20 }, anims: [anim('fadeIn', 1500, 400)] });
    const fn = obj('rect', { x: right.x + right.w * 0.52, y: right.y, w: right.w * 0.48, h: right.h * 0.75 }, { name: 'Function frame', props: {}, style: { fill: ctx.theme.accentWash, stroke: ctx.theme.accent, radius: 12 }, anims: [anim('zoomIn', 2400, 500, undefined, 'backOut')] });
    const label = obj('text', { x: right.x + right.w * 0.52 + 14, y: right.y + 10, w: right.w * 0.44, h: 34 }, { name: 'Frame label', props: { text: `inside ${name}` }, style: { fontSize: 18, fontWeight: 700, color: ctx.theme.accent }, anims: [anim('fadeIn', 2700, 300)] });
    const pv = params.map((p, i) => obj('variable', { x: right.x + right.w * 0.52 + 14, y: right.y + 50 + i * 92, w: right.w * 0.44 - 28, h: 84 }, { name: `Parameter ${p}`, props: { name: p, value: String(args[i]) }, style: { fontSize: 22 }, anims: [anim('slideIn', 3000 + i * 500, 500, { direction: 'left', distance: 80 })] }));
    const ret = obj('flow', { x: right.x, y: right.y + right.h * 0.55, w: right.w * 0.42, h: 70 }, { name: 'Returned value', props: { shape: 'terminator', text: knownSum ? `returns ${args[0]! + args[1]!}` : 'returns its result' }, style: { fontSize: 20 }, anims: [anim('zoomIn', 5600, 500, undefined, 'backOut')] });
    const lines = def.split('\n');
    const callLine = lines.findIndex((l) => new RegExp(`=\\s*${name}\\(`).test(l));
    return frame(ctx, `${LANG_NAME[lang]} · packaging steps you can reuse`, [
      bulletScene(ctx, 'Anatomy', 'Parts of a function', [`Name: ${name} — how you call it.`, `Parameters: ${params.join(', ')} — names for the inputs.`, 'Body: the steps it runs.', 'return: the value it hands back to the caller.']),
      scene('Calling it', 10000, [
        heading(ctx, `Calling ${name}`),
        codeBox(ctx, def, { ...left, h: Math.min(left.h, 50 + lines.length * 30) }, 300, { anims: [anim('fadeIn', 300, 300), ...(callLine >= 0 ? [anim('highlight', 1500, 1500, { index: callLine })] : [])] }),
        caller, fn, label, ...pv, ret,
        connector(caller, fn, 2200, 'arguments'),
        connector(fn, ret, 5400, 'return'),
        caption(ctx, `The arguments ${args.join(' and ')} are copied into the parameters ${params.join(' and ')}; the function runs, and its return value goes back to the caller.`, 3600),
      ], 'Calling a function passes arguments in and gets a value back.'),
    ], ['A function is a named, reusable block of code.', 'Parameters receive the arguments of a call.', 'return sends a value back to the caller.']);
  },
});

// ───────────── Arrays / lists ─────────────

prog({
  id: 'arrays',
  name: 'Arrays and lists',
  description: 'Index positions from 0, reading and changing an element, and the length — with memory addresses for C-like languages.',
  keywords: ['array', 'arrays', 'list', 'lists', 'list index', 'indexing', 'array index', 'python list', 'python lists'],
  strong: ['array', 'arrays', 'python list', 'python lists'],
  fields: [{ key: 'values', label: 'Values', kind: 'list', hint: '10, 20, 30, 40, 50' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const vals = numbers(ctx, [10, 20, 30, 40, 50], 8);
    const word = lang === 'python' ? 'list' : 'array';
    const k = Math.min(2, vals.length - 1);
    const j = Math.min(1, vals.length - 1);
    const len = lang === 'python' ? 'len(nums)' : lang === 'javascript' ? 'nums.length' : lang === 'java' ? 'nums.length' : `sizeof(nums) / sizeof(nums[0])`;
    const decl = lang === 'python' ? `nums = [${vals.join(', ')}]` : lang === 'javascript' ? `const nums = [${vals.join(', ')}];` : lang === 'java' ? `int[] nums = {${vals.join(', ')}};` : `int nums[] = {${vals.join(', ')}};`;
    const after = vals.map((v, i) => (i === j ? 99 : v));
    const W = ctx.W - M * 2;
    const arrBox = { x: M, y: 170, w: Math.min(W, vals.length * 120), h: 100 };
    const scenes: Scene[] = [
      scene('Indexes', 9000, [
        heading(ctx, `A ${word} keeps values in order`),
        obj('code', { x: M, y: 330, w: Math.min(W, 640), h: 60 }, { name: 'Declaration', props: { code: decl, language: lang, lineNumbers: false }, style: { fontSize: 20 }, anims: [anim('fadeIn', 300, 400)] }),
        obj('array', arrBox, { name: 'nums', props: { values: vals.map(fmtNum), showIndex: true, label: '' }, style: { fontSize: 28 }, anims: [anim('stagger', 800, 1500, { step: 180 }), ...walk(vals.map((_, i) => i), 2800, 500)] }),
        caption(ctx, `Positions are numbered from 0, so the last index is ${vals.length - 1} — one less than the length, ${vals.length}.`, 3000 + vals.length * 500),
      ], `Each element has an index, starting at 0.`),
      scene('Read and change', 10000, [
        heading(ctx, 'Reading and changing an element'),
        obj('array', arrBox, { name: 'Before', props: { values: vals.map(fmtNum), showIndex: true }, style: { fontSize: 28 }, end: 5200, anims: [anim('highlight', 1200, 1800, { index: k }), anim('highlight', 3600, 1600, { index: j })] }),
        obj('array', arrBox, { name: 'After', props: { values: after.map(fmtNum), showIndex: true, active: [j] }, style: { fontSize: 28 }, start: 5200 }),
        obj('text', { x: M, y: 320, w: W, h: 50 }, { name: 'Read', props: { text: `nums[${k}]  →  ${fmtNum(vals[k]!)}` }, style: { fontFamily: 'mono', fontSize: 28 }, anims: [anim('fadeIn', 1200, 400)] }),
        obj('text', { x: M, y: 380, w: W, h: 50 }, { name: 'Write', props: { text: `nums[${j}] = 99${lang === 'python' ? '' : ';'}` }, style: { fontFamily: 'mono', fontSize: 28 }, anims: [anim('fadeIn', 3600, 400)] }),
        obj('text', { x: M, y: 440, w: W, h: 50 }, { name: 'Length', props: { text: `${len}  →  ${vals.length}` }, style: { fontFamily: 'mono', fontSize: 24, color: ctx.theme.muted }, anims: [anim('fadeIn', 6400, 400)] }),
      ], `nums[${k}] reads ${vals[k]}; nums[${j}] = 99 replaces the second element.`),
    ];
    if (cLike(lang) && ctx.input.level !== 'BEGINNER') {
      const size = 4;
      scenes.push(
        scene('In memory', 9000, [
          heading(ctx, 'Side by side in memory'),
          ...vals.slice(0, 6).map((v, i) => obj('memory', { x: M + i * 150, y: 170, w: 140, h: 110 }, { name: `Cell ${i}`, props: { address: `0x${(0x1000 + i * size).toString(16)}`, value: fmtNum(v), label: `nums[${i}]` }, style: { fontSize: 24 }, anims: [anim('slideIn', 500 + i * 250, 400, { direction: 'up', distance: 30 })] })),
          caption(ctx, `An int takes ${size} bytes here, so element i sits at the start address + i × ${size}. That is why reading any index is equally fast.`, 2600),
        ], 'Array elements are stored next to each other.'),
      );
    }
    return frame(ctx, `${LANG_NAME[lang]} · ordered values in one variable`, scenes, [`A ${word} holds many values in order.`, 'Indexes start at 0.', 'nums[i] reads or changes one element.']);
  },
});

// ───────────── Strings ─────────────

prog({
  id: 'strings',
  name: 'Strings',
  description: 'A string as a row of characters: indexing, slicing and why strings are immutable (or, in C, end with \\0).',
  keywords: ['string', 'strings', 'slicing', 'substring', 'concatenation', 'string methods'],
  strong: ['substring', 'string slicing', 'string methods'],
  fields: [{ key: 'text', label: 'Example string', kind: 'text', hint: 'HELLO' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const q = ctx.fields.text || /["']([^"'\n]{2,12})["']/.exec(ctx.a.text)?.[1] || 'HELLO';
    const chars = [...q.slice(0, 10)];
    if (!ctx.fields.text && !/["']([^"'\n]{2,12})["']/.test(ctx.a.text)) ctx.note('No quoted string was found, so "HELLO" is used.');
    const a = Math.min(1, chars.length - 1);
    const b = Math.min(4, chars.length);
    const cells = lang === 'c' ? [...chars, '\\0'] : chars;
    const W = Math.min(ctx.W - M * 2, cells.length * 100);
    const slice = lang === 'python' ? `s[${a}:${b}]` : lang === 'javascript' ? `s.slice(${a}, ${b})` : lang === 'java' ? `s.substring(${a}, ${b})` : lang === 'cpp' ? `s.substr(${a}, ${b - a})` : `copy chars ${a}..${b - 1}`;
    const result = chars.slice(a, b).join('');
    return frame(ctx, `${LANG_NAME[lang]} · working with text`, [
      scene('Characters', 9000, [
        heading(ctx, 'A string is a row of characters'),
        obj('array', { x: M, y: 170, w: W, h: 100 }, { name: 's', props: { values: cells, showIndex: true }, style: { fontSize: 30 }, anims: [anim('stagger', 500, 1500, { step: 150 })] }),
        obj('text', { x: M, y: 320, w: ctx.W - M * 2, h: 50 }, { name: 'Index', props: { text: `s[0] → '${chars[0]}'     s[${chars.length - 1}] → '${chars[chars.length - 1]}'` }, style: { fontFamily: 'mono', fontSize: 26 }, anims: [anim('fadeIn', 2600, 400)] }),
        caption(ctx, lang === 'c' ? 'In C a string is an array of char that ends with the null character \\0, which marks where it stops.' : 'Each character has an index, starting at 0, just like a list.', 3400),
      ], 'Strings are sequences of characters with indexes from 0.'),
      scene('Slicing', 9000, [
        heading(ctx, 'Taking a part'),
        obj('array', { x: M, y: 170, w: W, h: 100 }, { name: 's', props: { values: cells, showIndex: true }, style: { fontSize: 30 }, anims: walk(Array.from({ length: b - a }, (_, i) => a + i), 1000, 3000 / Math.max(1, b - a)).map((x) => ({ ...x, duration: 6000 })) }),
        obj('text', { x: M, y: 320, w: ctx.W - M * 2, h: 50 }, { name: 'Slice', props: { text: `${slice}  →  "${result}"` }, style: { fontFamily: 'mono', fontSize: 26 }, anims: [anim('fadeIn', 3600, 400)] }),
        caption(ctx, `The part starts at index ${a} and stops before index ${b}. ${lang === 'c' ? 'C has no slice operator; you copy the characters you need.' : `The original string is not changed — ${lang === 'cpp' ? 'substr returns a new string' : 'strings are immutable, so a new string is made'}.`}`, 4200),
      ], `Slicing from ${a} up to ${b} gives "${result}".`),
    ], ['Strings are sequences of characters.', 'Indexes start at 0.', lang === 'c' ? 'C strings end with \\0.' : 'Slicing makes a new string.']);
  },
});

// ───────────── Object-oriented programming ─────────────

prog({
  id: 'oop',
  name: 'Object-oriented programming',
  description: 'A class as a blueprint, objects as its instances with their own attribute values, and a method call.',
  keywords: ['class', 'classes', 'oop', 'object-oriented', 'object oriented', 'instance', 'inheritance', 'encapsulation', 'polymorphism', 'constructor'],
  strong: ['oop', 'object-oriented', 'object oriented', 'polymorphism', 'encapsulation', 'constructor'],
  fields: [{ key: 'class', label: 'Class name', kind: 'text', hint: 'Student' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const own = /class\s+([A-Z]\w*)/.exec(ctx.a.text)?.[1];
    const cls = ctx.fields.class || own || 'Student';
    const T = ctx.theme;
    const blueprint = obj('rect', { x: M, y: 150, w: 340, h: 300 }, { name: 'Class', props: {}, style: { fill: T.surface, stroke: T.accent, radius: 12, strokeWidth: 2.5, dash: true }, anims: [anim('draw', 400, 900)] });
    const bp = [
      obj('text', { x: M + 20, y: 165, w: 300, h: 40 }, { name: 'Class name', props: { text: `class ${cls}` }, style: { fontFamily: 'mono', fontSize: 24, fontWeight: 700 }, anims: [anim('fadeIn', 900, 300)] }),
      obj('text', { x: M + 20, y: 220, w: 300, h: 110 }, { name: 'Attributes', props: { text: 'attributes\n  name\n  marks' }, style: { fontFamily: 'mono', fontSize: 20 }, anims: [anim('fadeIn', 1300, 300)] }),
      obj('text', { x: M + 20, y: 340, w: 300, h: 90 }, { name: 'Methods', props: { text: 'methods\n  describe()' }, style: { fontFamily: 'mono', fontSize: 20 }, anims: [anim('fadeIn', 1700, 300)] }),
    ];
    const o1 = obj('table', { x: ctx.W - M - 380, y: 150, w: 380, h: 130 }, { name: 'Object 1', props: { rows: [['s1', ''], ['name', '"Asha"'], ['marks', '86']], header: true }, style: { fontSize: 20 }, anims: [anim('zoomIn', 2600, 500, undefined, 'backOut')] });
    const o2 = obj('table', { x: ctx.W - M - 380, y: 320, w: 380, h: 130 }, { name: 'Object 2', props: { rows: [['s2', ''], ['name', '"Ravi"'], ['marks', '74']], header: true }, style: { fontSize: 20 }, anims: [anim('zoomIn', 3400, 500, undefined, 'backOut')] });
    const code =
      lang === 'python'
        ? `class ${cls}:\n    def __init__(self, name, marks):\n        self.name = name\n        self.marks = marks\n\n    def describe(self):\n        return f"{self.name}: {self.marks}"\n\ns1 = ${cls}("Asha", 86)\nprint(s1.describe())`
        : lang === 'javascript'
          ? `class ${cls} {\n    constructor(name, marks) {\n        this.name = name;\n        this.marks = marks;\n    }\n    describe() {\n        return \`\${this.name}: \${this.marks}\`;\n    }\n}\nconst s1 = new ${cls}("Asha", 86);\nconsole.log(s1.describe());`
          : lang === 'java'
            ? `class ${cls} {\n    String name;\n    int marks;\n    ${cls}(String name, int marks) {\n        this.name = name;\n        this.marks = marks;\n    }\n    String describe() {\n        return name + ": " + marks;\n    }\n}\n${cls} s1 = new ${cls}("Asha", 86);`
            : `class ${cls} {\npublic:\n    std::string name;\n    int marks;\n    ${cls}(std::string n, int m) : name(n), marks(m) {}\n    std::string describe() {\n        return name + ": " + std::to_string(marks);\n    }\n};\n${cls} s1("Asha", 86);`;
    if (lang === 'c') ctx.note('C has no classes; the example code is shown in C++.');
    const scenes: Scene[] = [
      scene('Blueprint and objects', 10000, [heading(ctx, 'A class is a blueprint'), blueprint, ...bp, o1, o2, connector(blueprint, o1, 2400, 'instance'), connector(blueprint, o2, 3200, 'instance'), caption(ctx, `Each object made from ${cls} has the same attributes and methods, but its own values.`, 4200)], 'Objects are instances of a class.'),
      scene('In code', readMs(code) + 3000, [heading(ctx, 'Defining and using the class'), codeBox(ctx, code, { x: M, y: 130, w: ctx.W - M * 2, h: Math.min(ctx.H - 300, 40 + code.split('\n').length * 27) }, 300, { props: { code, language: lang === 'c' ? 'cpp' : lang, lineNumbers: true }, style: { fontSize: ctx.W < 900 ? 14 : 17 } })], 'The class definition and creating an object.'),
    ];
    if (ctx.input.level !== 'BEGINNER')
      scenes.push(bulletScene(ctx, 'Four ideas', 'The four main ideas', ['Encapsulation: keep data and the methods that use it together.', 'Abstraction: expose what an object does, hide how.', 'Inheritance: a class can extend another and reuse it.', 'Polymorphism: one method name, behaviour chosen by the object.']));
    return frame(ctx, `${LANG_NAME[lang === 'c' ? 'cpp' : lang]} · classes and objects`, scenes, ['A class describes attributes and methods.', 'Objects are instances with their own values.', 'Methods act on the object they are called on.']);
  },
});

// ───────────── Recursion ─────────────

prog({
  id: 'recursion',
  name: 'Recursion',
  description: 'Factorial computed recursively: calls pile up on the call stack until the base case, then return values flow back.',
  keywords: ['recursion', 'recursive', 'factorial', 'base case', 'call stack'],
  strong: ['recursion', 'recursive', 'base case', 'call stack'],
  fields: [{ key: 'n', label: 'n', kind: 'number', hint: '4' }],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const given = Number(ctx.fields.n ?? /(?:factorial|fact)\s*\(?\s*(\d)/i.exec(ctx.a.text)?.[1]);
    const n = Number.isInteger(given) && given >= 2 && given <= 6 ? given : 4;
    const code = lang === 'python' ? `def fact(n):\n    if n == 1:\n        return 1\n    return n * fact(n - 1)\n\nprint(fact(${n}))` : lang === 'javascript' ? `function fact(n) {\n    if (n === 1) return 1;\n    return n * fact(n - 1);\n}\nconsole.log(fact(${n}));` : `int fact(int n) {\n    if (n == 1) return 1;\n    return n * fact(n - 1);\n}`;
    const { left, right } = halves(ctx);
    const each = 1200;
    const stackObjs: SceneObject[] = [];
    const labels: SceneObject[] = [];
    const frames: string[] = [];
    let t = 1500;
    for (let k = n; k >= 1; k--) {
      frames.push(`fact(${k})`);
      stackObjs.push(obj('stack', { x: right.x, y: right.y, w: right.w * 0.7, h: right.h }, { name: `Stack: ${frames.length} calls`, props: { values: [...frames] }, start: t, end: t + each, style: { fontSize: 20 } }));
      t += each;
    }
    const results: number[] = [];
    let acc = 1;
    for (let k = 1; k <= n; k++) {
      acc = k === 1 ? 1 : acc * k;
      results.push(acc);
    }
    for (let k = 1; k <= n; k++) {
      const val = results[k - 1]!;
      labels.push(obj('text', { x: right.x + right.w * 0.05, y: right.y + right.h + 6, w: right.w, h: 40 }, { name: `fact(${k}) returns ${val}`, props: { text: k === 1 ? `fact(1) returns 1 (base case)` : `fact(${k}) returns ${k} × ${results[k - 2]} = ${val}` }, start: t, end: k === n ? null : t + each, style: { fontFamily: 'mono', fontSize: 20, color: ctx.theme.accent } }));
      frames.pop();
      stackObjs.push(obj('stack', { x: right.x, y: right.y, w: right.w * 0.7, h: right.h }, { name: `Stack: ${frames.length} calls`, props: { values: [...frames] }, start: t, end: k === n ? null : t + each, style: { fontSize: 20 } }));
      t += each;
    }
    return frame(ctx, `${LANG_NAME[lang]} · a function that calls itself`, [
      bulletScene(ctx, 'Two parts', 'Every recursive function has two parts', ['Base case: a simple input answered directly — fact(1) is 1.', 'Recursive case: solve a smaller version — n × fact(n - 1).', 'Each call waits on the call stack until the smaller one returns.']),
      scene('The call stack', t + 3000, [
        heading(ctx, `Computing fact(${n})`),
        codeBox(ctx, code, { ...left, h: Math.min(left.h, 50 + code.split('\n').length * 32) }, 300),
        ...stackObjs, ...labels,
        caption(ctx, `${n} calls are stacked, then they return in reverse order: fact(${n}) = ${results[n - 1]}.`, t - each),
      ], `fact(${n}) calls fact(${n - 1}) and so on down to fact(1); then the results multiply back up to ${results[n - 1]}.`),
    ], ['Recursion solves a problem through a smaller version of itself.', 'The base case stops it.', `fact(${n}) = ${results[n - 1]}.`]);
  },
});

// ───────────── Sorting ─────────────

type Ev = { kind: 'cmp' | 'swap' | 'set'; i: number; j: number; state: number[] };
function sortEvents(vals: number[], algo: 'bubble' | 'selection' | 'insertion'): { passes: Array<{ before: number[]; events: Ev[]; after: number[] }> } {
  const a = [...vals];
  const passes: Array<{ before: number[]; events: Ev[]; after: number[] }> = [];
  const n = a.length;
  if (algo === 'bubble') {
    for (let p = 0; p < n - 1; p++) {
      const before = [...a];
      const events: Ev[] = [];
      let swapped = false;
      for (let i = 0; i < n - 1 - p; i++) {
        events.push({ kind: 'cmp', i, j: i + 1, state: [...a] });
        if (a[i]! > a[i + 1]!) {
          [a[i], a[i + 1]] = [a[i + 1]!, a[i]!];
          swapped = true;
          events.push({ kind: 'swap', i, j: i + 1, state: [...a] });
        }
      }
      passes.push({ before, events, after: [...a] });
      if (!swapped) break;
    }
  } else if (algo === 'selection') {
    for (let p = 0; p < n - 1; p++) {
      const before = [...a];
      const events: Ev[] = [];
      let min = p;
      for (let i = p + 1; i < n; i++) {
        events.push({ kind: 'cmp', i: min, j: i, state: [...a] });
        if (a[i]! < a[min]!) min = i;
      }
      if (min !== p) {
        [a[p], a[min]] = [a[min]!, a[p]!];
        events.push({ kind: 'swap', i: p, j: min, state: [...a] });
      }
      passes.push({ before, events, after: [...a] });
    }
  } else {
    for (let p = 1; p < n; p++) {
      const before = [...a];
      const events: Ev[] = [];
      let i = p;
      while (i > 0) {
        events.push({ kind: 'cmp', i: i - 1, j: i, state: [...a] });
        if (a[i - 1]! > a[i]!) {
          [a[i - 1], a[i]] = [a[i]!, a[i - 1]!];
          events.push({ kind: 'swap', i: i - 1, j: i, state: [...a] });
          i--;
        } else break;
      }
      passes.push({ before, events, after: [...a] });
    }
  }
  return { passes };
}
export const _sortEvents = sortEvents;

// ───────────── Memory allocation and pointers ─────────────

prog({
  id: 'memory',
  name: 'Memory allocation',
  description: 'Stack and heap: local variables on the stack, dynamically allocated data on the heap, and freeing it.',
  keywords: ['memory allocation', 'malloc', 'heap memory', 'stack memory', 'garbage collection', 'dynamic memory'],
  strong: ['malloc', 'heap memory', 'garbage collection', 'dynamic memory', 'memory allocation'],
  fields: [],
  build(ctx) {
    const lang = ctx.input.codeLanguage;
    const manual = lang === 'c' || lang === 'cpp';
    const code = lang === 'c' ? 'int x = 5;\nint *p = malloc(sizeof(int));\n*p = 10;\nfree(p);' : lang === 'cpp' ? 'int x = 5;\nint *p = new int;\n*p = 10;\ndelete p;' : lang === 'python' ? 'x = 5\nnums = [1, 2, 3]\nnums = None   # list no longer used' : lang === 'javascript' ? 'let x = 5;\nlet nums = [1, 2, 3];\nnums = null; // array no longer used' : 'int x = 5;\nint[] nums = new int[3];\nnums = null; // array no longer used';
    const { left, right } = halves(ctx);
    const T = ctx.theme;
    const stack = obj('rect', { x: right.x, y: right.y, w: right.w * 0.45, h: right.h }, { name: 'Stack area', props: {}, style: { fill: T.surface, stroke: T.line, radius: 10 } });
    const heap = obj('rect', { x: right.x + right.w * 0.55, y: right.y, w: right.w * 0.45, h: right.h }, { name: 'Heap area', props: {}, style: { fill: T.surface, stroke: T.line, radius: 10 } });
    const lbl = (t: string, x: number) => obj('text', { x, y: right.y - 34, w: right.w * 0.45, h: 30 }, { name: t, props: { text: t }, style: { fontSize: 20, fontWeight: 700, align: 'center', color: T.muted } });
    const x = obj('memory', { x: right.x + 14, y: right.y + 20, w: right.w * 0.45 - 28, h: 96 }, { name: 'x', props: { address: 'x', value: '5' }, anims: [anim('zoomIn', 1500, 400, undefined, 'backOut')] });
    const p = obj('memory', { x: right.x + 14, y: right.y + 140, w: right.w * 0.45 - 28, h: 96 }, { name: manual ? 'p' : 'nums', props: { address: manual ? 'p (pointer)' : 'nums (reference)', value: manual ? '→' : '→' }, end: manual ? null : 5200, anims: [anim('zoomIn', 2600, 400, undefined, 'backOut')] });
    const pNull = manual ? null : obj('memory', { x: right.x + 14, y: right.y + 140, w: right.w * 0.45 - 28, h: 96 }, { name: 'nums = null', props: { address: 'nums (reference)', value: lang === 'python' ? 'None' : 'null' }, start: 5200 });
    const h = obj('memory', { x: right.x + right.w * 0.55 + 14, y: right.y + 140, w: right.w * 0.45 - 28, h: 96 }, { name: 'Heap block', props: { address: 'heap block', value: manual ? '?' : '[1, 2, 3]' }, end: manual ? 3800 : null, anims: [anim('zoomIn', 2900, 400, undefined, 'backOut'), ...(!manual ? [anim('fadeOut', 6400, 900)] : [])] });
    const h2 = manual ? obj('memory', { x: right.x + right.w * 0.55 + 14, y: right.y + 140, w: right.w * 0.45 - 28, h: 96 }, { name: 'Heap block = 10', props: { address: 'heap block', value: '10' }, start: 3800, anims: [anim('fadeOut', 5600, 700)] }) : null;
    const link = connector(p, h, 3200, '', manual ? { anims: [anim('draw', 3200, 500), anim('fadeOut', 5600, 500)] } : { end: 5200 });
    const lines = code.split('\n');
    return frame(ctx, manual ? 'Stack, heap and freeing memory' : 'Stack, heap and garbage collection', [
      scene('Stack and heap', 9500, [
        heading(ctx, 'Where values live'),
        codeBox(ctx, code, { ...left, h: Math.min(left.h, 50 + lines.length * 34) }, 300, { anims: [anim('fadeIn', 300, 300), ...walk(lines.map((_, i) => i), 1500, manual ? 1200 : 1600)] }),
        lbl('Stack', right.x), lbl('Heap', right.x + right.w * 0.55), stack, heap, x, p, ...(pNull ? [pNull] : []), h, ...(h2 ? [h2] : []), link,
        caption(ctx, manual ? `Local variables live on the stack and vanish when the function returns. Memory from ${lang === 'c' ? 'malloc' : 'new'} lives on the heap until you ${lang === 'c' ? 'free' : 'delete'} it.` : 'Local names live on the stack; objects live on the heap. Once nothing refers to an object, the garbage collector reclaims it.', 5800),
      ], 'Stack memory is automatic; heap memory lasts until it is freed or collected.'),
    ], manual ? ['The stack holds local variables automatically.', 'The heap holds memory you request.', `Every ${lang === 'c' ? 'malloc' : 'new'} needs a matching ${lang === 'c' ? 'free' : 'delete'}.`] : ['The stack holds local names.', 'The heap holds objects.', 'Unreachable objects are garbage collected.']);
  },
});

prog({
  id: 'pointers',
  name: 'Pointers',
  description: 'A pointer holding another variable’s address, and changing that variable through the pointer (C / C++).',
  keywords: ['pointer', 'pointers', 'memory address', 'dereference', 'dereferencing'],
  strong: ['pointer', 'pointers', 'dereference', 'dereferencing'],
  fields: [],
  build(ctx) {
    if (ctx.input.codeLanguage !== 'c' && ctx.input.codeLanguage !== 'cpp') ctx.note('Pointers are shown in C, which has them; Python, Java and JavaScript use references instead.');
    const code = 'int x = 10;\nint *p = &x;\n*p = 20;\nprintf("%d", x);  // 20';
    const { left, right } = halves(ctx);
    const xb = obj('memory', { x: right.x, y: right.y + 20, w: right.w * 0.42, h: 110 }, { name: 'x = 10', props: { address: '0x1000', value: '10', label: 'x' }, end: 5200, anims: [anim('zoomIn', 1300, 400, undefined, 'backOut')] });
    const xb2 = obj('memory', { x: right.x, y: right.y + 20, w: right.w * 0.42, h: 110 }, { name: 'x = 20', props: { address: '0x1000', value: '20', label: 'x' }, start: 5200, anims: [anim('pulse', 5200, 700)] });
    const pb = obj('memory', { x: right.x + right.w * 0.58, y: right.y + 200, w: right.w * 0.42, h: 110 }, { name: 'p', props: { address: '0x1008', value: '0x1000', label: 'p' }, anims: [anim('zoomIn', 2600, 400, undefined, 'backOut')] });
    return frame(ctx, 'Variables that hold addresses', [
      scene('Pointing', 10000, [
        heading(ctx, 'A pointer holds an address'),
        codeBox(ctx, code, { ...left, h: 190 }, 300, { props: { code, language: 'c', lineNumbers: true }, anims: [anim('fadeIn', 300, 300), ...walk([0, 1, 2, 3], 1300, 1300)] }),
        xb, xb2, pb, connector(pb, xb, 3100, 'points to', { end: 5200 }), connector(pb, xb2, 0, 'points to', { start: 5200, anims: [] }),
        caption(ctx, '&x is the address of x. p stores it, so *p means "the int at that address" — writing *p = 20 changes x itself.', 4000),
      ], 'p stores the address of x; writing through *p changes x.'),
      bulletScene(ctx, 'Rules', 'Using pointers safely', ['Declare: int *p — p can hold the address of an int.', 'Take an address with &, follow it with *.', 'Set unused pointers to NULL and never follow a NULL or freed pointer.']),
    ], ['A pointer stores an address.', '&x gives the address of x.', '*p reads or writes the value it points to.']);
  },
});

export const PROGRAMMING_IDS = ['variables', 'operators', 'if-else', 'for-loop', 'while-loop', 'functions', 'arrays', 'strings', 'oop', 'recursion', 'stack', 'queue', 'linked-list', 'sorting', 'searching', 'memory', 'pointers'];
export const _typeOf = typeOf;
export type { Analysis };
