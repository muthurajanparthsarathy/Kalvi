/**
 * A small Python interpreter for teaching animations. It runs a short program — variables, numbers, strings, lists,
 * tuples, dicts, if / for / while, functions, print, f-strings — one statement at a time and records every step: the
 * line that ran, the working it did ("total = 5 + 2 = 7"), every variable after it, the list item in focus and the
 * output so far. The animation is drawn from that record (trace/scenes.ts), so every value on screen is computed by
 * running the program — never guessed.
 *
 * It runs nothing else: no imports, classes, files, input or network, and a step limit stops endless loops. A program
 * that needs anything outside this subset is refused with a plain message, which the caller can hand back to the AI.
 */

export class PyError extends Error {
  constructor(
    readonly detail: string,
    readonly line: number,
    readonly kind: 'syntax' | 'unsupported' | 'runtime' | 'limit',
  ) {
    super(line ? `Line ${line}: ${detail}` : detail);
    this.name = 'PyError';
  }
}
const runtime = (msg: string) => new PyError(msg, 0, 'runtime');
const unsupported = (what: string, line = 0) => new PyError(`${what} can’t be used here — write it with plain variables, lists, loops and if`, line, 'unsupported');

// ───────────── Values ─────────────

export class PyList {
  constructor(public items: PyVal[]) {}
}
export class PyTuple {
  constructor(readonly items: PyVal[]) {}
}
export class PyDict {
  readonly map = new Map<string, [PyVal, PyVal]>();
  get(k: PyVal) {
    return this.map.get(keyOf(k))?.[1];
  }
  set(k: PyVal, v: PyVal) {
    this.map.set(keyOf(k), [k, v]);
  }
  keys() {
    return [...this.map.values()].map((e) => e[0]);
  }
}
export class PyRange {
  constructor(
    readonly start: bigint,
    readonly stop: bigint,
    readonly step: bigint,
  ) {}
  get length() {
    const n = this.step > 0n ? (this.stop - this.start + this.step - 1n) / this.step : (this.start - this.stop - this.step - 1n) / -this.step;
    return n > 0n ? Number(n) : 0;
  }
}
class PyIter {
  constructor(
    readonly label: string,
    readonly gen: Iterator<PyVal>,
  ) {}
}
class PyFunc {
  constructor(
    readonly name: string,
    readonly params: Param[],
    readonly body: Stmt[],
    readonly line: number,
  ) {}
}
class PyBuiltin {
  constructor(
    readonly name: string,
    readonly fn: (m: Machine, args: PyVal[], kw: Record<string, PyVal>) => PyVal,
  ) {}
}
class PyMethod {
  constructor(
    readonly self: PyVal,
    readonly name: string,
    readonly owner: string | null,
  ) {}
}
export type PyVal = null | boolean | bigint | number | string | PyList | PyTuple | PyDict | PyRange | PyIter | PyFunc | PyBuiltin | PyMethod;

const LIMIT = 10n ** 60n;
const MAX_LEN = 10000;

export function typeName(v: PyVal): string {
  if (v === null) return 'NoneType';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'bigint') return 'int';
  if (typeof v === 'number') return 'float';
  if (typeof v === 'string') return 'str';
  if (v instanceof PyList) return 'list';
  if (v instanceof PyTuple) return 'tuple';
  if (v instanceof PyDict) return 'dict';
  if (v instanceof PyRange) return 'range';
  if (v instanceof PyIter) return v.label;
  return 'function';
}

function floatRepr(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const a = Math.abs(x);
  if (a >= 1e16 || a < 1e-4) return x.toExponential().replace(/e([+-])(\d)$/, 'e$10$2');
  const s = String(x);
  return s.includes('.') ? s : `${s}.0`;
}
function strRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  return q + s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(q === "'" ? /'/g : /"/g, `\\${q}`) + q;
}
export function repr(v: PyVal, depth = 0): string {
  if (depth > 6) return '…';
  if (v === null) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'bigint') return String(v);
  if (typeof v === 'number') return floatRepr(v);
  if (typeof v === 'string') return strRepr(v);
  if (v instanceof PyList) return `[${v.items.map((x) => repr(x, depth + 1)).join(', ')}]`;
  if (v instanceof PyTuple) return v.items.length === 1 ? `(${repr(v.items[0]!, depth + 1)},)` : `(${v.items.map((x) => repr(x, depth + 1)).join(', ')})`;
  if (v instanceof PyDict) return `{${[...v.map.values()].map(([k, x]) => `${repr(k, depth + 1)}: ${repr(x, depth + 1)}`).join(', ')}}`;
  if (v instanceof PyRange) return v.step === 1n ? (v.start === 0n ? `range(${v.stop})` : `range(${v.start}, ${v.stop})`) : `range(${v.start}, ${v.stop}, ${v.step})`;
  if (v instanceof PyIter) return `<${v.label} object>`;
  if (v instanceof PyFunc) return `<function ${v.name}>`;
  if (v instanceof PyBuiltin) return `<built-in function ${v.name}>`;
  return `<method ${v.name}>`;
}
export const pyStr = (v: PyVal) => (typeof v === 'string' ? v : repr(v));

function keyOf(k: PyVal): string {
  if (k === null) return 'N';
  if (typeof k === 'boolean' || typeof k === 'bigint') return `n${String(typeof k === 'boolean' ? (k ? 1 : 0) : k)}`;
  if (typeof k === 'number') return Number.isInteger(k) && Math.abs(k) < 2 ** 53 ? `n${BigInt(k)}` : `f${k}`;
  if (typeof k === 'string') return `s${k}`;
  if (k instanceof PyTuple) return `t(${k.items.map(keyOf).join(',')})`;
  throw runtime(`a ${typeName(k)} can’t be a dictionary key`);
}

export function truthy(v: PyVal): boolean {
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'bigint') return v !== 0n;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.length > 0;
  if (v instanceof PyList || v instanceof PyTuple) return v.items.length > 0;
  if (v instanceof PyDict) return v.map.size > 0;
  if (v instanceof PyRange) return v.length > 0;
  return true;
}

const numOf = (v: PyVal): bigint | number | null => (typeof v === 'boolean' ? (v ? 1n : 0n) : typeof v === 'bigint' || typeof v === 'number' ? v : null);
function big(x: bigint): bigint {
  if (x > LIMIT || x < -LIMIT) throw new PyError('the numbers got too big to show (more than 60 digits)', 0, 'limit');
  return x;
}
function fl(x: number): number {
  if (!Number.isFinite(x)) throw runtime('the number got too big (overflow)');
  return x;
}
const zero = () => runtime('division by zero');

function arith(op: string, x: bigint | number, y: bigint | number): PyVal {
  if (typeof x === 'bigint' && typeof y === 'bigint') {
    switch (op) {
      case '+':
        return big(x + y);
      case '-':
        return big(x - y);
      case '*':
        return big(x * y);
      case '/':
        if (y === 0n) throw zero();
        return fl(Number(x) / Number(y));
      case '//': {
        if (y === 0n) throw zero();
        let q = x / y;
        if (x % y !== 0n && x < 0n !== y < 0n) q -= 1n;
        return q;
      }
      case '%':
        if (y === 0n) throw zero();
        return ((x % y) + y) % y;
      case '**':
        if (y < 0n) {
          if (x === 0n) throw zero();
          return fl(Math.pow(Number(x), Number(y)));
        }
        if (y > 400n && x !== 0n && x !== 1n && x !== -1n) throw new PyError('the numbers got too big to show', 0, 'limit');
        return big(x ** y);
      case '&':
        return x & y;
      case '|':
        return x | y;
      case '^':
        return x ^ y;
      case '<<':
        if (y < 0n) throw runtime('negative shift count');
        if (y > 200n) throw new PyError('the numbers got too big to show', 0, 'limit');
        return big(x << y);
      case '>>':
        if (y < 0n) throw runtime('negative shift count');
        return x >> y;
    }
  }
  const a = Number(x);
  const b = Number(y);
  switch (op) {
    case '+':
      return fl(a + b);
    case '-':
      return fl(a - b);
    case '*':
      return fl(a * b);
    case '/':
      if (b === 0) throw zero();
      return fl(a / b);
    case '//':
      if (b === 0) throw zero();
      return fl(Math.floor(a / b));
    case '%':
      if (b === 0) throw zero();
      return fl(a - b * Math.floor(a / b));
    case '**':
      if (a < 0 && !Number.isInteger(b)) throw runtime('a negative number to a fractional power isn’t a real number');
      if (a === 0 && b < 0) throw zero();
      return fl(Math.pow(a, b));
  }
  throw runtime(`${op} can’t be used with float`);
}

function capList(items: PyVal[]): PyVal[] {
  if (items.length > MAX_LEN) throw new PyError(`a list got longer than ${MAX_LEN} items`, 0, 'limit');
  return items;
}
function capStr(s: string): string {
  if (s.length > MAX_LEN) throw new PyError(`a string got longer than ${MAX_LEN} characters`, 0, 'limit');
  return s;
}

function binop(op: string, a: PyVal, b: PyVal): PyVal {
  const x = numOf(a);
  const y = numOf(b);
  if (x !== null && y !== null) return arith(op, x, y);
  if (op === '+') {
    if (typeof a === 'string' && typeof b === 'string') return capStr(a + b);
    if (a instanceof PyList && b instanceof PyList) return new PyList(capList([...a.items, ...b.items]));
    if (a instanceof PyTuple && b instanceof PyTuple) return new PyTuple(capList([...a.items, ...b.items]));
  }
  if (op === '*') {
    const seq = typeof a === 'string' || a instanceof PyList || a instanceof PyTuple ? a : b;
    const n = seq === a ? y : x;
    if (typeof n === 'bigint') {
      const k = Number(n < 0n ? 0n : n);
      if (typeof seq === 'string') return capStr(seq.length * k > MAX_LEN ? 'x'.repeat(MAX_LEN + 1) : seq.repeat(k));
      if (seq instanceof PyList || seq instanceof PyTuple) {
        if (seq.items.length * k > MAX_LEN) capList(new Array(MAX_LEN + 1));
        const items: PyVal[] = [];
        for (let i = 0; i < k; i++) items.push(...seq.items);
        return seq instanceof PyList ? new PyList(items) : new PyTuple(items);
      }
    }
  }
  if (op === '%' && typeof a === 'string') return percentFormat(a, b);
  throw runtime(`${op} can’t be used between ${typeName(a)} and ${typeName(b)}`);
}

export function pyEq(a: PyVal, b: PyVal): boolean {
  const x = numOf(a);
  const y = numOf(b);
  if (x !== null && y !== null) return typeof x === 'bigint' && typeof y === 'bigint' ? x === y : Number(x) === Number(y);
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  if (a === null || b === null) return a === b;
  if ((a instanceof PyList && b instanceof PyList) || (a instanceof PyTuple && b instanceof PyTuple)) return a.items.length === b.items.length && a.items.every((v, i) => pyEq(v, b.items[i]!));
  if (a instanceof PyDict && b instanceof PyDict) return a.map.size === b.map.size && [...a.map.entries()].every(([k, [, v]]) => b.map.has(k) && pyEq(v, b.map.get(k)![1]));
  if (a instanceof PyRange && b instanceof PyRange) return a.start === b.start && a.stop === b.stop && a.step === b.step;
  return a === b;
}

function order(a: PyVal, b: PyVal): number {
  const x = numOf(a);
  const y = numOf(b);
  if (x !== null && y !== null) {
    if (typeof x === 'bigint' && typeof y === 'bigint') return x < y ? -1 : x > y ? 1 : 0;
    const p = Number(x);
    const q = Number(y);
    return p < q ? -1 : p > q ? 1 : 0;
  }
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if ((a instanceof PyList && b instanceof PyList) || (a instanceof PyTuple && b instanceof PyTuple)) {
    for (let i = 0; i < Math.min(a.items.length, b.items.length); i++) if (!pyEq(a.items[i]!, b.items[i]!)) return order(a.items[i]!, b.items[i]!);
    return a.items.length - b.items.length;
  }
  throw runtime(`${typeName(a)} and ${typeName(b)} can’t be compared with < or >`);
}

function contains(seq: PyVal, x: PyVal): boolean {
  if (typeof seq === 'string') {
    if (typeof x !== 'string') throw runtime(`'in <string>' needs a string on the left, not ${typeName(x)}`);
    return seq.includes(x);
  }
  if (seq instanceof PyList || seq instanceof PyTuple) return seq.items.some((v) => pyEq(v, x));
  if (seq instanceof PyDict) return seq.map.has(keyOf(x));
  if (seq instanceof PyRange) {
    const n = numOf(x);
    if (typeof n !== 'bigint') return false;
    return seq.step > 0n ? n >= seq.start && n < seq.stop && (n - seq.start) % seq.step === 0n : n <= seq.start && n > seq.stop && (seq.start - n) % -seq.step === 0n;
  }
  throw runtime(`'in' can’t look inside a ${typeName(seq)}`);
}

function compare(op: string, a: PyVal, b: PyVal): boolean {
  switch (op) {
    case '==':
      return pyEq(a, b);
    case '!=':
      return !pyEq(a, b);
    case 'is':
      return a === b || (typeof a !== 'object' && typeof a === typeof b && pyEq(a, b));
    case 'is not':
      return !compare('is', a, b);
    case 'in':
      return contains(b, a);
    case 'not in':
      return !contains(b, a);
  }
  const c = order(a, b);
  return op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c >= 0;
}

function toInt(v: PyVal, what = 'an index'): bigint {
  if (typeof v === 'boolean') return v ? 1n : 0n;
  if (typeof v === 'bigint') return v;
  throw runtime(`${what} must be a whole number, not ${typeName(v)}`);
}
function seqItems(v: PyVal): PyVal[] | string {
  if (typeof v === 'string') return v;
  if (v instanceof PyList || v instanceof PyTuple) return v.items;
  throw runtime(`a ${typeName(v)} can’t be indexed`);
}
function normIndex(i: bigint, len: number): number {
  const n = Number(i < 0n ? i + BigInt(len) : i);
  if (n < 0 || n >= len) throw runtime('index out of range');
  return n;
}

function getItem(obj: PyVal, idx: PyVal): PyVal {
  if (obj instanceof PyDict) {
    const v = obj.get(idx);
    if (v === undefined) throw runtime(`key ${repr(idx)} isn’t in the dictionary`);
    return v;
  }
  if (obj instanceof PyRange) {
    const i = normIndex(toInt(idx), obj.length);
    return obj.start + BigInt(i) * obj.step;
  }
  const items = seqItems(obj);
  const i = normIndex(toInt(idx), items.length);
  return items[i]!;
}

function sliceOf(obj: PyVal, lo: PyVal, hi: PyVal, st: PyVal): PyVal {
  if (obj instanceof PyRange && obj.length > MAX_LEN) throw new PyError(`a range longer than ${MAX_LEN} can’t be sliced here`, 0, 'limit');
  const items = obj instanceof PyRange ? [...rangeValues(obj)] : seqItems(obj);
  const len = items.length;
  const step = st === null ? 1 : Number(toInt(st, 'a slice step'));
  if (step === 0) throw runtime('slice step can’t be zero');
  const clamp = (v: PyVal, d: number) => {
    if (v === null) return d;
    let n = Number(toInt(v, 'a slice bound'));
    if (n < 0) n += len;
    return step > 0 ? Math.max(0, Math.min(len, n)) : Math.max(-1, Math.min(len - 1, n));
  };
  const start = clamp(lo, step > 0 ? 0 : len - 1);
  const stop = clamp(hi, step > 0 ? len : -1);
  const idx: number[] = [];
  for (let i = start; step > 0 ? i < stop : i > stop; i += step) idx.push(i);
  if (typeof items === 'string') return idx.map((i) => items[i]).join('');
  const out = idx.map((i) => items[i]!);
  return obj instanceof PyTuple ? new PyTuple(out) : new PyList(out);
}

function* rangeValues(r: PyRange): Generator<bigint> {
  for (let x = r.start; r.step > 0n ? x < r.stop : x > r.stop; x += r.step) yield x;
}

/** The values a for loop (or list(), sum() …) goes through. Lists are read live, as Python does. */
function* iterOf(v: PyVal): Generator<PyVal> {
  if (v instanceof PyList) for (let i = 0; i < v.items.length; i++) yield v.items[i]!;
  else if (v instanceof PyTuple) yield* v.items;
  else if (typeof v === 'string') yield* [...v];
  else if (v instanceof PyRange) yield* rangeValues(v);
  else if (v instanceof PyDict) yield* v.keys();
  else if (v instanceof PyIter) {
    for (let r = v.gen.next(); !r.done; r = v.gen.next()) yield r.value;
  } else throw runtime(`a ${typeName(v)} can’t be looped over`);
}
function listOf(v: PyVal): PyVal[] {
  const out: PyVal[] = [];
  for (const x of iterOf(v)) {
    out.push(x);
    if (out.length > MAX_LEN) capList(out);
  }
  return out;
}
const lengthOf = (v: PyVal): number | null =>
  typeof v === 'string' ? v.length : v instanceof PyList || v instanceof PyTuple ? v.items.length : v instanceof PyDict ? v.map.size : v instanceof PyRange ? v.length : null;

// ───────────── Formatting (f-strings, format(), %) ─────────────

function groupDigits(s: string, sep: string) {
  const [i, f] = s.split('.');
  const g = i!.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return f === undefined ? g : `${g}.${f}`;
}
function formatSpec(v: PyVal, spec: string): string {
  if (!spec) return pyStr(v);
  const m = /^(?:(.)?([<>^=]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/.exec(spec);
  if (!m) throw runtime(`the format “${spec}” isn’t supported`);
  const [, fillCh, alignCh, sign, , zeroPad, width, group, prec, type] = m;
  const n = numOf(v);
  const isNum = n !== null && typeof v !== 'string';
  let body: string;
  const p = prec === undefined ? undefined : Number(prec);
  switch (type) {
    case 'f':
    case 'F':
      if (n === null) throw runtime(`“${spec}” needs a number`);
      body = Number(n).toFixed(p ?? 6);
      break;
    case '%':
      if (n === null) throw runtime(`“${spec}” needs a number`);
      body = `${(Number(n) * 100).toFixed(p ?? 6)}%`;
      break;
    case 'e':
    case 'E':
      if (n === null) throw runtime(`“${spec}” needs a number`);
      body = Number(n)
        .toExponential(p ?? 6)
        .replace(/e([+-])(\d)$/, 'e$10$2');
      if (type === 'E') body = body.toUpperCase();
      break;
    case 'g':
    case 'G':
      if (n === null) throw runtime(`“${spec}” needs a number`);
      body = String(Number(Number(n).toPrecision(p || 6)));
      break;
    case 'd':
    case 'n':
      if (typeof n !== 'bigint') throw runtime(`“${spec}” needs a whole number`);
      body = String(n);
      break;
    case 'b':
    case 'o':
    case 'x':
    case 'X':
      if (typeof n !== 'bigint') throw runtime(`“${spec}” needs a whole number`);
      body = n.toString(type === 'b' ? 2 : type === 'o' ? 8 : 16);
      if (type === 'X') body = body.toUpperCase();
      break;
    case 'c':
      body = typeof n === 'bigint' ? String.fromCodePoint(Number(n)) : pyStr(v);
      break;
    default:
      body = p !== undefined && typeof v === 'number' ? String(Number(v.toPrecision(Math.max(1, p)))) : pyStr(v);
      if (p !== undefined && typeof v === 'string') body = body.slice(0, p);
  }
  if (group && isNum) body = body.startsWith('-') ? `-${groupDigits(body.slice(1), group)}` : groupDigits(body, group);
  if (isNum && sign === '+' && !body.startsWith('-')) body = `+${body}`;
  if (isNum && sign === ' ' && !body.startsWith('-')) body = ` ${body}`;
  const w = width ? Number(width) : 0;
  if (body.length >= w) return body;
  const fill = fillCh ?? (zeroPad && !alignCh ? '0' : ' ');
  const align = alignCh ?? (zeroPad ? '=' : isNum ? '>' : '<');
  const pad = w - body.length;
  if (align === '<') return body + fill.repeat(pad);
  if (align === '^') return fill.repeat(Math.floor(pad / 2)) + body + fill.repeat(Math.ceil(pad / 2));
  if (align === '=' && /^[+\- ]/.test(body)) return body[0] + fill.repeat(pad) + body.slice(1);
  return fill.repeat(pad) + body;
}

function percentFormat(fmt: string, arg: PyVal): string {
  const args = arg instanceof PyTuple ? [...arg.items] : [arg];
  let k = 0;
  const out = fmt.replace(/%([-+ 0#]*)(\d+)?(?:\.(\d+))?([sdifrx%])/g, (_m, flags: string, width?: string, prec?: string, t?: string) => {
    if (t === '%') return '%';
    if (k >= args.length) throw runtime('not enough values for the % format');
    const v = args[k++]!;
    const spec = `${flags.includes('-') ? '<' : ''}${flags.includes('0') ? '0' : ''}${width ?? ''}${prec !== undefined ? `.${prec}` : ''}${t === 'i' ? 'd' : t === 's' || t === 'r' ? '' : t}`;
    return formatSpec(t === 'r' ? repr(v) : t === 'd' || t === 'i' ? (typeof v === 'number' ? BigInt(Math.trunc(v)) : v) : v, spec);
  });
  if (k < args.length) throw runtime('too many values for the % format');
  return out;
}

function strFormat(fmt: string, args: PyVal[], kw: Record<string, PyVal>): string {
  let auto = 0;
  return fmt.replace(/\{\{|\}\}|\{([^{}]*)\}/g, (m, inner?: string) => {
    if (m === '{{') return '{';
    if (m === '}}') return '}';
    const [field, spec = ''] = inner!.split(':', 2) as [string, string?];
    const name = field.trim();
    const v = name === '' ? args[auto++] : /^\d+$/.test(name) ? args[Number(name)] : kw[name];
    if (v === undefined) throw runtime(`format() has no value for “{${name}}”`);
    return formatSpec(v, spec);
  });
}

// ───────────── Lexer ─────────────

type TokKind = 'num' | 'str' | 'fstr' | 'name' | 'op' | 'nl' | 'indent' | 'dedent' | 'eof';
type Tok = { k: TokKind; v: string; line: number };

const OPS = ['**=', '//=', '>>=', '<<=', '...', '**', '//', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '->', '<<', '>>', ':=', '+', '-', '*', '/', '%', '<', '>', '=', '(', ')', '[', ']', '{', '}', ',', ':', '.', ';', '&', '|', '^', '~', '@'];
const AUG = new Set(['+=', '-=', '*=', '/=', '//=', '%=', '**=', '&=', '|=', '^=', '<<=', '>>=']);
const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'is', 'if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'def', 'return', 'pass', 'True', 'False', 'None', 'lambda', 'import', 'from', 'class', 'try', 'except', 'finally', 'with', 'as', 'global', 'nonlocal', 'yield', 'del', 'assert', 'raise', 'async', 'await']);
const REFUSED: Record<string, string> = {
  import: 'import',
  from: 'import',
  class: 'A class',
  try: 'try / except',
  except: 'try / except',
  finally: 'try / except',
  with: 'with',
  lambda: 'lambda',
  yield: 'yield',
  async: 'async',
  await: 'await',
  raise: 'raise',
  assert: 'assert',
  del: 'del',
  nonlocal: 'nonlocal',
};

function unescape(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[0-7]{1,3}|[\s\S])/g, (m, e: string) => {
    if (/^[0-7]{1,3}$/.test(e)) return String.fromCharCode(parseInt(e, 8));
    switch (e[0]) {
      case 'n':
        return '\n';
      case 't':
        return '\t';
      case 'r':
        return '\r';
      case '\\':
        return '\\';
      case "'":
        return "'";
      case '"':
        return '"';
      case '\n':
        return '';
      case 'x':
      case 'u':
        return e.length > 1 ? String.fromCharCode(parseInt(e.slice(1), 16)) : m;
      default:
        return m;
    }
  });
}

function lex(src: string, baseLine = 1): Tok[] {
  const s = src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  const out: Tok[] = [];
  const indents = [0];
  let i = 0;
  let line = baseLine;
  let depth = 0;
  let lineStart = true;
  const push = (k: TokKind, v: string, at = line) => out.push({ k, v, line: at });
  while (i < s.length) {
    if (lineStart) {
      lineStart = false;
      if (depth === 0) {
        let j = i;
        while (s[j] === ' ') j++;
        if (j >= s.length) {
          i = j;
          break;
        }
        if (s[j] === '\n' || s[j] === '#') {
          while (j < s.length && s[j] !== '\n') j++;
          i = j + 1;
          line++;
          lineStart = true;
          continue;
        }
        const col = j - i;
        if (col > indents[indents.length - 1]!) {
          indents.push(col);
          push('indent', '');
        } else {
          while (col < indents[indents.length - 1]!) {
            indents.pop();
            push('dedent', '');
          }
          if (col !== indents[indents.length - 1]) throw new PyError('the indentation doesn’t line up with the lines above', line, 'syntax');
        }
        i = j;
      }
    }
    const c = s[i]!;
    if (c === '\n') {
      if (depth === 0 && out.length && out[out.length - 1]!.k !== 'nl') push('nl', '');
      i++;
      line++;
      lineStart = true;
      continue;
    }
    if (c === ' ' || c === '\r') {
      i++;
      continue;
    }
    if (c === '#') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '\\' && s[i + 1] === '\n') {
      i += 2;
      line++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] ?? ''))) {
      const m = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*\.?[\d_]*(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)/.exec(s.slice(i))!;
      if (/[jJ]/.test(s[i + m[0].length] ?? '')) throw unsupported('Complex numbers', line);
      push('num', m[0].replace(/_/g, ''));
      i += m[0].length;
      continue;
    }
    const sm = /^([rRfFbBuU]{0,2})('''|"""|'|")/.exec(s.slice(i, i + 5));
    if (sm && (sm[1] === '' || /[A-Za-z]/.test(c))) {
      const prefix = sm[1]!.toLowerCase();
      if (prefix.includes('b')) throw unsupported('Bytes', line);
      const q = sm[2]!;
      const at = line;
      let j = i + sm[0].length;
      let body = '';
      // An f-string's {…} parts may hold strings of their own, even in the same quotes (Python 3.12+): f"{d["a"]}".
      const fmt = prefix.includes('f');
      let depth = 0;
      for (;;) {
        if (j >= s.length) throw new PyError('a string isn’t closed', at, 'syntax');
        if (fmt && depth > 0 && (s[j] === '"' || s[j] === "'")) {
          const iq = s.startsWith(s[j]!.repeat(3), j) ? s[j]!.repeat(3) : s[j]!;
          let k = j + iq.length;
          while (k < s.length && !s.startsWith(iq, k)) k += s[k] === '\\' ? 2 : 1;
          if (k >= s.length) throw new PyError('a string inside an f-string isn’t closed', at, 'syntax');
          body += s.slice(j, k + iq.length);
          j = k + iq.length;
          continue;
        }
        if (fmt && s[j] === '{') {
          if (depth === 0 && s[j + 1] === '{') {
            body += '{{';
            j += 2;
            continue;
          }
          depth++;
        } else if (fmt && s[j] === '}' && depth > 0) depth--;
        if (depth === 0 && s.startsWith(q, j)) break;
        if (s[j] === '\\') {
          body += s[j]! + (s[j + 1] ?? '');
          if (s[j + 1] === '\n') line++;
          j += 2;
          continue;
        }
        if (s[j] === '\n') {
          if (q.length === 1) throw new PyError('a string isn’t closed on its line', at, 'syntax');
          line++;
        }
        body += s[j];
        j++;
      }
      i = j + q.length;
      push(prefix.includes('f') ? 'fstr' : 'str', prefix.includes('r') ? body : unescape(body), at);
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))!;
      push('name', m[0]);
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => s.startsWith(o, i));
    if (!op) throw new PyError(`unexpected character “${c}”`, line, 'syntax');
    if (op === '(' || op === '[' || op === '{') depth++;
    if (op === ')' || op === ']' || op === '}') depth = Math.max(0, depth - 1);
    push('op', op);
    i += op.length;
  }
  if (out.length && out[out.length - 1]!.k !== 'nl') push('nl', '');
  while (indents.length > 1) {
    indents.pop();
    push('dedent', '');
  }
  push('eof', '');
  return out;
}

// ───────────── Syntax tree and parser ─────────────

type FPart = string | { e: Expr; spec: string; conv: string; src: string };
export type Expr =
  | { k: 'num'; v: bigint | number }
  | { k: 'str'; v: string }
  | { k: 'fstr'; parts: FPart[] }
  | { k: 'const'; v: boolean | null }
  | { k: 'name'; id: string }
  | { k: 'paren'; e: Expr }
  | { k: 'bin'; op: string; l: Expr; r: Expr }
  | { k: 'un'; op: string; e: Expr }
  | { k: 'bool'; op: 'and' | 'or'; l: Expr; r: Expr }
  | { k: 'cmp'; ops: string[]; items: Expr[] }
  | { k: 'cond'; test: Expr; a: Expr; b: Expr }
  | { k: 'call'; f: Expr; args: Expr[]; kw: Array<{ name: string; e: Expr }> }
  | { k: 'attr'; e: Expr; name: string }
  | { k: 'index'; e: Expr; i: Expr }
  | { k: 'slice'; e: Expr; lo?: Expr; hi?: Expr; step?: Expr }
  | { k: 'list'; items: Expr[] }
  | { k: 'tuple'; items: Expr[] }
  | { k: 'dict'; items: Array<[Expr, Expr]> }
  | { k: 'comp'; kind: 'list' | 'gen'; e: Expr; loops: Array<{ t: Target; iter: Expr; conds: Expr[] }> };
type Target = { k: 'name'; id: string } | { k: 'index'; e: Expr; i: Expr } | { k: 'tuple'; items: Target[] };
type Param = { name: string; def?: Expr };
type Branch = { test: Expr | null; body: Stmt[]; line: number };
export type Stmt =
  | { k: 'expr'; e: Expr; line: number }
  | { k: 'assign'; targets: Target[]; e: Expr; line: number }
  | { k: 'aug'; t: Target; op: string; e: Expr; line: number }
  | { k: 'if'; branches: Branch[]; line: number }
  | { k: 'for'; t: Target; iter: Expr; body: Stmt[]; orelse?: Stmt[]; line: number }
  | { k: 'while'; test: Expr; body: Stmt[]; line: number }
  | { k: 'def'; name: string; params: Param[]; body: Stmt[]; line: number }
  | { k: 'return'; e: Expr | null; line: number }
  | { k: 'global'; names: string[]; line: number }
  | { k: 'break' | 'continue' | 'pass'; line: number };

class Parser {
  private p = 0;
  constructor(private readonly t: Tok[]) {}
  private peek(o = 0) {
    return this.t[Math.min(this.p + o, this.t.length - 1)]!;
  }
  private next() {
    const k = this.peek();
    if (k.k !== 'eof') this.p++;
    return k;
  }
  private isOp(v: string, o = 0) {
    const k = this.peek(o);
    return k.k === 'op' && k.v === v;
  }
  private isKw(v: string, o = 0) {
    const k = this.peek(o);
    return k.k === 'name' && k.v === v;
  }
  private eatOp(v: string) {
    if (!this.isOp(v)) return false;
    this.p++;
    return true;
  }
  private eatKw(v: string) {
    if (!this.isKw(v)) return false;
    this.p++;
    return true;
  }
  private expectOp(v: string) {
    if (!this.eatOp(v)) this.fail(`expected “${v}”`);
  }
  private fail(msg: string): never {
    const k = this.peek();
    throw new PyError(`${msg}${k.k === 'eof' ? ' at the end' : k.v ? ` near “${k.v}”` : ''}`, k.line, 'syntax');
  }
  private refuse(k: Tok): never {
    throw unsupported(REFUSED[k.v] ?? k.v, k.line);
  }
  private atLineEnd() {
    const k = this.peek();
    return k.k === 'nl' || k.k === 'eof' || k.k === 'dedent' || (k.k === 'op' && k.v === ';');
  }

  file(): Stmt[] {
    const body: Stmt[] = [];
    while (this.peek().k !== 'eof') {
      if (this.peek().k === 'nl' || this.peek().k === 'dedent') {
        this.p++;
        continue;
      }
      body.push(...this.statement());
    }
    return body;
  }

  expressionOnly(): Expr {
    const e = this.test();
    while (this.peek().k === 'nl') this.p++;
    if (this.peek().k !== 'eof') this.fail('unexpected text');
    return e;
  }

  private statement(): Stmt[] {
    const k = this.peek();
    if (k.k === 'indent') this.fail('unexpected indentation');
    if (k.k === 'name') {
      if (REFUSED[k.v]) this.refuse(k);
      if (k.v === 'if') return [this.ifStmt()];
      if (k.v === 'for') return [this.forStmt()];
      if (k.v === 'while') return [this.whileStmt()];
      if (k.v === 'def') return [this.defStmt()];
    }
    if (k.k === 'op' && k.v === '@') throw unsupported('Decorators', k.line);
    return this.simpleLine();
  }

  private simpleLine(): Stmt[] {
    const out = [this.simple()];
    while (this.eatOp(';')) {
      if (this.atLineEnd()) break;
      out.push(this.simple());
    }
    if (this.peek().k === 'nl') this.p++;
    else if (this.peek().k !== 'eof' && this.peek().k !== 'dedent') this.fail('expected the end of the line');
    return out;
  }

  private simple(): Stmt {
    const k = this.peek();
    const line = k.line;
    if (k.k === 'name') {
      if (REFUSED[k.v]) this.refuse(k);
      if (k.v === 'pass' || k.v === 'break' || k.v === 'continue') {
        this.p++;
        return { k: k.v, line };
      }
      if (k.v === 'return') {
        this.p++;
        return { k: 'return', e: this.atLineEnd() ? null : this.testList(), line };
      }
      if (k.v === 'global') {
        this.p++;
        const names: string[] = [];
        do {
          const n = this.next();
          if (n.k !== 'name') this.fail('expected a name');
          names.push(n.v);
        } while (this.eatOp(','));
        return { k: 'global', names, line };
      }
    }
    const first = this.testList();
    if (this.isOp(':')) {
      // An annotation (x: int = 5) is read and ignored.
      this.p++;
      this.test();
      if (!this.eatOp('=')) return { k: 'pass', line };
      return { k: 'assign', targets: [this.toTarget(first)], e: this.testList(), line };
    }
    if (this.isOp('=')) {
      const targets = [this.toTarget(first)];
      let e: Expr = first;
      while (this.eatOp('=')) {
        e = this.testList();
        if (this.isOp('=')) targets.push(this.toTarget(e));
      }
      return { k: 'assign', targets, e, line };
    }
    const aug = this.peek();
    if (aug.k === 'op' && AUG.has(aug.v)) {
      this.p++;
      return { k: 'aug', t: this.toTarget(first), op: aug.v.slice(0, -1), e: this.testList(), line };
    }
    if (this.isOp(':=')) throw unsupported('The walrus operator :=', line);
    return { k: 'expr', e: first, line };
  }

  private toTarget(e: Expr): Target {
    if (e.k === 'name') {
      if (KEYWORDS.has(e.id)) this.fail('a keyword can’t be assigned to');
      return { k: 'name', id: e.id };
    }
    if (e.k === 'index') return { k: 'index', e: e.e, i: e.i };
    if (e.k === 'tuple' || e.k === 'list') return { k: 'tuple', items: e.items.map((x) => this.toTarget(x)) };
    if (e.k === 'paren') return this.toTarget(e.e);
    if (e.k === 'attr') throw unsupported('Setting an attribute', this.peek().line);
    return this.fail('that can’t be assigned to');
  }

  private block(): Stmt[] {
    this.expectOp(':');
    if (this.peek().k !== 'nl') return this.simpleLine();
    this.p++;
    while (this.peek().k === 'nl') this.p++;
    if (this.peek().k !== 'indent') this.fail('expected an indented block');
    this.p++;
    const body: Stmt[] = [];
    while (this.peek().k !== 'dedent' && this.peek().k !== 'eof') {
      if (this.peek().k === 'nl') {
        this.p++;
        continue;
      }
      body.push(...this.statement());
    }
    if (this.peek().k === 'dedent') this.p++;
    return body;
  }

  private ifStmt(): Stmt {
    const line = this.next().line;
    const branches: Branch[] = [];
    const test = this.test();
    branches.push({ test, line, body: this.block() });
    while (this.isKw('elif')) {
      const l = this.next().line;
      const t = this.test();
      branches.push({ test: t, line: l, body: this.block() });
    }
    if (this.isKw('else')) {
      const l = this.next().line;
      branches.push({ test: null, line: l, body: this.block() });
    }
    return { k: 'if', branches, line };
  }

  private targetList(): Target {
    const first = this.bitOr();
    if (!this.isOp(',')) return this.toTarget(first);
    const items = [first];
    while (this.eatOp(',')) {
      if (this.isKw('in')) break;
      items.push(this.bitOr());
    }
    return this.toTarget({ k: 'tuple', items });
  }

  private forStmt(): Stmt {
    const line = this.next().line;
    const t = this.targetList();
    if (!this.eatKw('in')) this.fail('expected “in”');
    const iter = this.testList();
    const body = this.block();
    let orelse: Stmt[] | undefined;
    if (this.isKw('else')) {
      this.p++;
      orelse = this.block();
    }
    return { k: 'for', t, iter, body, orelse, line };
  }

  private whileStmt(): Stmt {
    const line = this.next().line;
    const test = this.test();
    const body = this.block();
    if (this.isKw('else')) throw unsupported('while … else', this.peek().line);
    return { k: 'while', test, body, line };
  }

  private defStmt(): Stmt {
    const line = this.next().line;
    const n = this.next();
    if (n.k !== 'name' || KEYWORDS.has(n.v)) this.fail('expected the function’s name');
    this.expectOp('(');
    const params: Param[] = [];
    while (!this.isOp(')')) {
      if (this.isOp('*') || this.isOp('**') || this.isOp('/')) throw unsupported('*args, **kwargs and / in parameters', line);
      const p = this.next();
      if (p.k !== 'name') this.fail('expected a parameter name');
      if (this.eatOp(':')) this.test();
      params.push({ name: p.v, def: this.eatOp('=') ? this.test() : undefined });
      if (!this.eatOp(',')) break;
    }
    this.expectOp(')');
    if (this.eatOp('->')) this.test();
    return { k: 'def', name: n.v, params, body: this.block(), line };
  }

  testList(): Expr {
    const first = this.test();
    if (!this.isOp(',')) return first;
    const items = [first];
    while (this.eatOp(',')) {
      const k = this.peek();
      if (this.atLineEnd() || (k.k === 'op' && (['=', ')', ']', '}', ':'].includes(k.v) || AUG.has(k.v)))) break;
      items.push(this.test());
    }
    return { k: 'tuple', items };
  }

  test(): Expr {
    if (this.isKw('lambda')) this.refuse(this.peek());
    const e = this.orTest();
    if (this.isKw('if')) {
      this.p++;
      const cond = this.orTest();
      if (!this.eatKw('else')) this.fail('expected “else”');
      return { k: 'cond', test: cond, a: e, b: this.test() };
    }
    return e;
  }
  private orTest(): Expr {
    let e = this.andTest();
    while (this.eatKw('or')) e = { k: 'bool', op: 'or', l: e, r: this.andTest() };
    return e;
  }
  private andTest(): Expr {
    let e = this.notTest();
    while (this.eatKw('and')) e = { k: 'bool', op: 'and', l: e, r: this.notTest() };
    return e;
  }
  private notTest(): Expr {
    if (this.eatKw('not')) return { k: 'un', op: 'not', e: this.notTest() };
    return this.comparison();
  }
  private comparison(): Expr {
    const first = this.bitOr();
    const ops: string[] = [];
    const items = [first];
    for (;;) {
      const k = this.peek();
      let op: string | null = null;
      if (k.k === 'op' && ['<', '>', '==', '>=', '<=', '!='].includes(k.v)) {
        op = k.v;
        this.p++;
      } else if (this.isKw('in')) {
        op = 'in';
        this.p++;
      } else if (this.isKw('not') && this.isKw('in', 1)) {
        op = 'not in';
        this.p += 2;
      } else if (this.isKw('is')) {
        this.p++;
        op = this.eatKw('not') ? 'is not' : 'is';
      }
      if (!op) break;
      ops.push(op);
      items.push(this.bitOr());
    }
    return ops.length ? { k: 'cmp', ops, items } : first;
  }
  private binLevel(ops: string[], next: () => Expr): Expr {
    let e = next();
    for (;;) {
      const k = this.peek();
      if (k.k !== 'op' || !ops.includes(k.v)) return e;
      this.p++;
      e = { k: 'bin', op: k.v, l: e, r: next() };
    }
  }
  private bitOr(): Expr {
    return this.binLevel(['|'], () => this.binLevel(['^'], () => this.binLevel(['&'], () => this.binLevel(['<<', '>>'], () => this.arith()))));
  }
  private arith(): Expr {
    return this.binLevel(['+', '-'], () => this.term());
  }
  private term(): Expr {
    if (this.isOp('@')) throw unsupported('The @ operator', this.peek().line);
    return this.binLevel(['*', '/', '//', '%'], () => this.factor());
  }
  private factor(): Expr {
    const k = this.peek();
    if (k.k === 'op' && (k.v === '-' || k.v === '+' || k.v === '~')) {
      this.p++;
      return { k: 'un', op: k.v, e: this.factor() };
    }
    return this.power();
  }
  private power(): Expr {
    const e = this.atomExpr();
    if (this.eatOp('**')) return { k: 'bin', op: '**', l: e, r: this.factor() };
    return e;
  }
  private atomExpr(): Expr {
    let e = this.atom();
    for (;;) {
      if (this.eatOp('(')) e = this.callArgs(e);
      else if (this.eatOp('[')) e = this.subscript(e);
      else if (this.eatOp('.')) {
        const n = this.next();
        if (n.k !== 'name') this.fail('expected a name after “.”');
        e = { k: 'attr', e, name: n.v };
      } else return e;
    }
  }
  private callArgs(f: Expr): Expr {
    const args: Expr[] = [];
    const kw: Array<{ name: string; e: Expr }> = [];
    while (!this.isOp(')')) {
      if (this.isOp('*') || this.isOp('**')) throw unsupported('*args / **kwargs', this.peek().line);
      if (this.peek().k === 'name' && this.isOp('=', 1)) {
        const name = this.next().v;
        this.p++;
        kw.push({ name, e: this.test() });
      } else {
        const a = this.test();
        args.push(this.isKw('for') ? this.comprehension(a, 'gen') : a);
      }
      if (!this.eatOp(',')) break;
    }
    this.expectOp(')');
    return { k: 'call', f, args, kw };
  }
  private subscript(e: Expr): Expr {
    let lo: Expr | undefined;
    let hi: Expr | undefined;
    let step: Expr | undefined;
    if (!this.isOp(':')) {
      lo = this.test();
      if (this.isOp(',')) throw unsupported('Indexing with several values (a[i, j])', this.peek().line);
      if (this.eatOp(']')) return { k: 'index', e, i: lo };
    }
    this.expectOp(':');
    if (!this.isOp(']') && !this.isOp(':')) hi = this.test();
    if (this.eatOp(':') && !this.isOp(']')) step = this.test();
    this.expectOp(']');
    return { k: 'slice', e, lo, hi, step };
  }
  private comprehension(e: Expr, kind: 'list' | 'gen'): Expr {
    const loops: Array<{ t: Target; iter: Expr; conds: Expr[] }> = [];
    while (this.eatKw('for')) {
      const t = this.targetList();
      if (!this.eatKw('in')) this.fail('expected “in”');
      const iter = this.orTest();
      const conds: Expr[] = [];
      while (this.eatKw('if')) conds.push(this.orTest());
      loops.push({ t, iter, conds });
    }
    return { k: 'comp', kind, e, loops };
  }
  private fparts(tok: Tok): FPart[] {
    const s = tok.v;
    const out: FPart[] = [];
    let lit = '';
    let i = 0;
    while (i < s.length) {
      const c = s[i]!;
      if (c === '{') {
        if (s[i + 1] === '{') {
          lit += '{';
          i += 2;
          continue;
        }
        let depth = 0;
        let q: string | null = null;
        let j = i + 1;
        let colon = -1;
        for (; j < s.length; j++) {
          const d = s[j]!;
          if (q) {
            if (d === q) q = null;
            continue;
          }
          if (d === '"' || d === "'") q = d;
          else if (d === '(' || d === '[' || d === '{') depth++;
          else if ((d === ')' || d === ']' || d === '}') && depth > 0) depth--;
          else if (d === '}') break;
          else if (d === ':' && depth === 0 && colon < 0) colon = j;
        }
        if (j >= s.length) throw new PyError('an f-string “{” isn’t closed', tok.line, 'syntax');
        let inner = colon >= 0 ? s.slice(i + 1, colon) : s.slice(i + 1, j);
        const spec = colon >= 0 ? s.slice(colon + 1, j) : '';
        if (spec.includes('{')) throw unsupported('Nested f-string formats', tok.line);
        let conv = '';
        const bang = /!([rsa])\s*$/.exec(inner);
        if (bang) {
          conv = bang[1]!;
          inner = inner.slice(0, bang.index);
        }
        if (/=\s*$/.test(inner) && !/[=!<>]=\s*$/.test(inner)) throw unsupported('f"{x=}"', tok.line);
        const toks = lex(inner.trim(), tok.line).map((x) => ({ ...x, line: tok.line }));
        if (lit) out.push(lit);
        lit = '';
        out.push({ e: new Parser(toks).expressionOnly(), spec, conv, src: inner.trim() });
        i = j + 1;
        continue;
      }
      if (c === '}') {
        if (s[i + 1] === '}') {
          lit += '}';
          i += 2;
          continue;
        }
        throw new PyError('a single “}” in an f-string', tok.line, 'syntax');
      }
      lit += c;
      i++;
    }
    if (lit) out.push(lit);
    return out;
  }
  private atom(): Expr {
    const k = this.next();
    if (k.k === 'num') {
      const t = k.v;
      if (/^0[xX]/.test(t)) return { k: 'num', v: BigInt(t) };
      if (/^0[bB]/.test(t)) return { k: 'num', v: BigInt(t) };
      if (/^0[oO]/.test(t)) return { k: 'num', v: BigInt(t) };
      if (/[.eE]/.test(t)) return { k: 'num', v: Number(t) };
      return { k: 'num', v: BigInt(t) };
    }
    if (k.k === 'str' || k.k === 'fstr') {
      const parts: FPart[] = [];
      let plain = true;
      let tok = k;
      for (;;) {
        if (tok.k === 'str') parts.push(tok.v);
        else {
          plain = false;
          parts.push(...this.fparts(tok));
        }
        const nx = this.peek();
        if (nx.k === 'str' || nx.k === 'fstr') tok = this.next();
        else break;
      }
      return plain ? { k: 'str', v: parts.join('') } : { k: 'fstr', parts };
    }
    if (k.k === 'name') {
      if (k.v === 'True' || k.v === 'False') return { k: 'const', v: k.v === 'True' };
      if (k.v === 'None') return { k: 'const', v: null };
      if (REFUSED[k.v]) this.refuse(k);
      if (KEYWORDS.has(k.v)) {
        this.p--;
        this.fail('unexpected keyword');
      }
      return { k: 'name', id: k.v };
    }
    if (k.k === 'op') {
      if (k.v === '(') {
        if (this.eatOp(')')) return { k: 'tuple', items: [] };
        const first = this.test();
        if (this.isKw('for')) {
          const c = this.comprehension(first, 'gen');
          this.expectOp(')');
          return c;
        }
        if (this.eatOp(')')) return { k: 'paren', e: first };
        const items = [first];
        while (this.eatOp(',')) {
          if (this.isOp(')')) break;
          items.push(this.test());
        }
        this.expectOp(')');
        return { k: 'tuple', items };
      }
      if (k.v === '[') {
        if (this.eatOp(']')) return { k: 'list', items: [] };
        const first = this.test();
        if (this.isKw('for')) {
          const c = this.comprehension(first, 'list');
          this.expectOp(']');
          return c;
        }
        const items = [first];
        while (this.eatOp(',')) {
          if (this.isOp(']')) break;
          items.push(this.test());
        }
        this.expectOp(']');
        return { k: 'list', items };
      }
      if (k.v === '{') {
        if (this.eatOp('}')) return { k: 'dict', items: [] };
        const key = this.test();
        if (!this.eatOp(':')) throw unsupported('Sets', k.line);
        const val = this.test();
        if (this.isKw('for')) throw unsupported('Dictionary comprehensions', k.line);
        const items: Array<[Expr, Expr]> = [[key, val]];
        while (this.eatOp(',')) {
          if (this.isOp('}')) break;
          const k2 = this.test();
          this.expectOp(':');
          items.push([k2, this.test()]);
        }
        this.expectOp('}');
        return { k: 'dict', items };
      }
    }
    this.p--;
    return this.fail('unexpected text');
  }
}

export function parsePython(code: string): Stmt[] {
  return new Parser(lex(code)).file();
}

// ───────────── Showing an expression with its values ("5 + 2") ─────────────

const SHOW_OP: Record<string, string> = { '*': '×', '/': '÷' };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const scalar = (v: PyVal | undefined) => v === null || typeof v === 'boolean' || typeof v === 'bigint' || typeof v === 'number' || typeof v === 'string';

/** Source text of an expression (Python operators). */
export function srcOf(e: Expr): string {
  return showExpr(e, null, false);
}

const PLAIN_OP: Record<string, string> = { '*': '×', '/': '÷', '**': '^', '==': '=', '!=': 'is not', in: 'is in', 'not in': 'is not in', 'is not': 'is not' };
/** A variable's name read as words: next_term → "next term". */
export const human = (name: string) => name.replace(/_+/g, ' ').trim() || name;
/** Built-ins in words, for the no-code animation. */
const PLAIN_CALL: Record<string, (a: string[]) => string> = {
  len: (a) => `length of ${a[0]}`,
  sum: (a) => `sum of ${a[0]}`,
  max: (a) => `largest of ${a.join(', ')}`,
  min: (a) => `smallest of ${a.join(', ')}`,
  abs: (a) => `size of ${a[0]}`,
  sorted: (a) => `${a[0]} sorted`,
  reversed: (a) => `${a[0]} reversed`,
  round: (a) => `${a[0]} rounded`,
  str: (a) => a[0] ?? '',
  int: (a) => a[0] ?? '',
  float: (a) => a[0] ?? '',
  list: (a) => a[0] ?? '',
};
const PLAIN_METHOD: Record<string, (obj: string, a: string[]) => string> = {
  lower: (o) => `${o} in small letters`,
  upper: (o) => `${o} in capitals`,
  split: (o) => `the words of ${o}`,
  join: (_o, a) => `${a[0]} joined`,
  get: (o, a) => `${o} for ${a[0]}${a[1] !== undefined ? ` (or ${a[1]})` : ''}`,
  count: (o, a) => `how many ${a[0]} in ${o}`,
  index: (o, a) => `position of ${a[0]} in ${o}`,
  strip: (o) => o,
};

type Shown = { names: Map<string, PyVal>; results: Map<Expr, PyVal> } | null;

/**
 * values: null → the source as written; else names (that hold a single value) become their values, and calls and
 * index reads nested inside a larger expression become their results — "total + nums[i]" → "5 + 2". plain: in words
 * for the no-code animation — "remainder of 8 ÷ 2 = 0", "length of nums", "item 1 of nums", next_term → "next term".
 */
function showExpr(e: Expr, values: Shown, nested: boolean, plain = false): string {
  const sub = (x: Expr) => showExpr(x, values, true, plain);
  const op = (o: string) => (plain ? (PLAIN_OP[o] ?? o) : values ? (SHOW_OP[o] ?? o) : o);
  const noNames: Shown = values && { names: new Map(), results: values.results };
  switch (e.k) {
    case 'num':
      return typeof e.v === 'bigint' ? String(e.v) : floatRepr(e.v);
    case 'str':
      return strRepr(e.v);
    case 'fstr':
      return `f'${e.parts.map((p) => (typeof p === 'string' ? p.replace(/\{/g, '{{').replace(/\}/g, '}}') : `{${p.src}${p.conv ? `!${p.conv}` : ''}${p.spec ? `:${p.spec}` : ''}}`)).join('')}'`;
    case 'const':
      return e.v === null ? 'None' : e.v ? 'True' : 'False';
    case 'name': {
      const v = values?.names.get(e.id);
      return v !== undefined && scalar(v) ? clip(repr(v), 24) : plain ? human(e.id) : e.id;
    }
    case 'paren':
      return `(${showExpr(e.e, values, nested, plain)})`;
    case 'bin':
      if (plain && e.op === '%') return `remainder of ${sub(e.l)} ÷ ${sub(e.r)}`;
      if (plain && e.op === '//') return `${sub(e.l)} ÷ ${sub(e.r)} (whole part)`;
      return `${sub(e.l)} ${op(e.op)} ${sub(e.r)}`;
    case 'un':
      return e.op === 'not' ? `not ${sub(e.e)}` : `${e.op}${sub(e.e)}`;
    case 'bool':
      return `${sub(e.l)} ${e.op} ${sub(e.r)}`;
    case 'cmp':
      return e.items.map((x, i) => (i ? `${op(e.ops[i - 1]!)} ${sub(x)}` : sub(x))).join(' ');
    case 'cond':
      return `${sub(e.a)} if ${sub(e.test)} else ${sub(e.b)}`;
    case 'call':
    case 'index': {
      const r = values?.results.get(e);
      if (values && nested && r !== undefined && scalar(r)) return clip(repr(r), 24);
      if (e.k === 'index') {
        if (!plain) return `${showExpr(e.e, noNames, true)}[${sub(e.i)}]`;
        const obj = showExpr(e.e, noNames, true, true);
        const idx = sub(e.i);
        const box = e.e.k === 'name' ? values?.names.get(e.e.id) : undefined;
        if (box instanceof PyDict) return `${obj} for ${idx}`;
        if (/^-?\d+$/.test(idx)) {
          const n = Number(idx);
          return n >= 0 ? `item ${n + 1} of ${obj}` : n === -1 ? `last item of ${obj}` : `item ${-n} from the end of ${obj}`;
        }
        return `${obj} at ${idx}`;
      }
      const args = [...e.args.map(sub), ...e.kw.map((k) => `${k.name}=${sub(k.e)}`)];
      if (plain && e.f.k === 'name' && PLAIN_CALL[e.f.id]) return PLAIN_CALL[e.f.id]!(args);
      if (plain && e.f.k === 'attr' && PLAIN_METHOD[e.f.name]) return PLAIN_METHOD[e.f.name]!(showExpr(e.f.e, noNames, true, true), args);
      const fn = e.f.k === 'attr' ? `${showExpr(e.f.e, noNames, true, plain)}.${e.f.name}` : showExpr(e.f, null, true);
      return `${fn}(${args.join(', ')})`;
    }
    case 'attr':
      return `${sub(e.e)}.${e.name}`;
    case 'slice':
      if (plain) {
        const obj = showExpr(e.e, null, true, true);
        return !e.lo && !e.hi && e.step && srcOf(e.step) === '-1' ? `${obj} reversed` : `part of ${obj}`;
      }
      return `${showExpr(e.e, null, true)}[${e.lo ? sub(e.lo) : ''}:${e.hi ? sub(e.hi) : ''}${e.step ? `:${sub(e.step)}` : ''}]`;
    case 'list':
      return `[${e.items.map(sub).join(', ')}]`;
    case 'tuple':
      return e.items.length === 1 ? `${sub(e.items[0]!)},` : e.items.map(sub).join(', ');
    case 'dict':
      return `{${e.items.map(([k, v]) => `${sub(k)}: ${sub(v)}`).join(', ')}}`;
    case 'comp':
      if (plain) return `a list made from ${showExpr(e.loops[0]!.iter, null, true, true)}`;
      return `${e.kind === 'list' ? '[' : '('}${showExpr(e.e, null, true)} ${e.loops.map((l) => `for ${targetSrc(l.t)} in ${showExpr(l.iter, null, true)}${l.conds.map((c) => ` if ${showExpr(c, null, true)}`).join('')}`).join(' ')}${e.kind === 'list' ? ']' : ')'}`;
  }
}
function targetSrc(t: Target): string {
  return t.k === 'name' ? t.id : t.k === 'index' ? `${srcOf(t.e)}[${srcOf(t.i)}]` : t.items.map(targetSrc).join(', ');
}
function namesIn(e: Expr | Target, out = new Set<string>()): Set<string> {
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    const o = x as { k?: string; id?: string };
    if (o.k === 'name' && typeof o.id === 'string') out.add(o.id);
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v);
  };
  walk(e);
  return out;
}

// ───────────── Running, step by step ─────────────

/**
 * A variable as a step left it. `items`: a list's items as code shows them (clipped); `values`: the same items unclipped —
 * a string as itself, None as '' (an empty place) — so a picture's name ("glass of water") matches whole. `raw`: a string
 * variable's own text.
 */
export type VarView = { name: string; kind: 'scalar' | 'list' | 'dict'; type: string; text: string; items?: string[]; values?: string[]; raw?: string };
export type TraceStep = {
  line: number;
  kind: 'assign' | 'loop' | 'loopEnd' | 'test' | 'print' | 'call' | 'return' | 'expr' | 'break' | 'continue';
  /** The working, in words a student reads: "total = 5 + 2 = 7", "8 % 2 == 0 is True", "Output: 12". */
  text: string;
  /** The same step with no code in it, for an animation asked to show none: "remainder of 8 ÷ 2 = 0 — yes". */
  say: string;
  /** Variables this step set or changed. */
  changed: string[];
  vars: VarView[];
  /** The list item being read or written: its variable and index. */
  focus: { name: string; index: number; more?: number[] } | null;
  /** Lines of output so far. */
  out: number;
  fn: string | null;
  /** Inside a function: the call it's in, "factorial(3)". */
  call: string | null;
  depth: number;
  /** For a loop: which pass this is (of how many, when known). */
  pass?: { n: number; of: number | null };
};
export type Trace = { code: string; steps: TraceStep[]; output: string[]; final: VarView[] };

class BreakSig {}
class ContinueSig {}
class ReturnSig {
  constructor(readonly value: PyVal) {}
}

class Frame {
  readonly vars = new Map<string, PyVal>();
  readonly globalNames = new Set<string>();
  constructor(
    readonly fn: string | null,
    readonly call = '',
  ) {}
}

function viewOf(name: string, v: PyVal): VarView {
  if (v instanceof PyList || v instanceof PyTuple)
    return { name, kind: 'list', type: typeName(v), text: clip(repr(v), 80), items: v.items.slice(0, 14).map((x) => clip(repr(x), 12)), values: v.items.slice(0, 14).map((x) => (typeof x === 'string' ? x.slice(0, 40) : x === null ? '' : clip(repr(x), 40))) };
  if (v instanceof PyDict) return { name, kind: 'dict', type: 'dict', text: clip(repr(v), 80), items: [...v.map.values()].slice(0, 10).map(([k, x]) => `${clip(repr(k), 14)}: ${clip(repr(x), 14)}`) };
  if (typeof v === 'string') return { name, kind: 'scalar', type: 'str', text: clip(repr(v), 40), items: [...v].slice(0, 16), raw: v.slice(0, 40) };
  return { name, kind: 'scalar', type: typeName(v), text: clip(repr(v), 40) };
}

class Machine {
  readonly steps: TraceStep[] = [];
  private readonly lines: string[] = [''];
  readonly globals = new Frame(null);
  private readonly frames: Frame[] = [this.globals];
  private line = 0;
  private executed = 0;
  private focus: TraceStep['focus'] = null;
  private loopFocus: Array<TraceStep['focus']> = [];
  private changed = new Set<string>();
  private results = new Map<Expr, PyVal>();
  private printed: string | null = null;

  constructor(private readonly maxSteps: number) {}

  private get frame() {
    return this.frames[this.frames.length - 1]!;
  }

  get output() {
    return this.lines[this.lines.length - 1] === '' ? this.lines.slice(0, -1) : [...this.lines];
  }
  private get outCount() {
    return this.lines.length - (this.lines[this.lines.length - 1] === '' ? 1 : 0);
  }

  write(text: string) {
    const parts = text.split('\n');
    this.lines[this.lines.length - 1] += parts[0]!;
    for (const p of parts.slice(1)) this.lines.push(p);
    if (this.lines.length > MAX_LEN) throw new PyError('the program printed too much', this.line, 'limit');
    this.printed = (this.printed ?? '') + text;
  }

  view(fr = this.frame): VarView[] {
    const out: VarView[] = [];
    for (const [name, v] of fr.vars) if (!(v instanceof PyFunc || v instanceof PyBuiltin || v instanceof PyMethod)) out.push(viewOf(name, v));
    return out;
  }

  private record(line: number, kind: TraceStep['kind'], text: string, extra: Partial<TraceStep> = {}) {
    if (++this.executed > this.maxSteps) throw new PyError(`the program ran more than ${this.maxSteps} steps — is a loop endless?`, line, 'limit');
    this.steps.push({
      line,
      kind,
      text: clip(text, 150),
      changed: [...this.changed],
      vars: this.view(),
      focus: this.focus ?? this.loopFocus[this.loopFocus.length - 1] ?? null,
      out: this.outCount,
      fn: this.frame.fn,
      call: this.frame.call || null,
      depth: this.frames.length - 1,
      ...extra,
      say: clip(extra.say ?? text, 160),
    });
    this.focus = null;
    this.changed = new Set();
  }

  /** A list item this step reads or writes; two of the same list (arr[j] > arr[j + 1]) are both kept. */
  private touch(name: string, index: number) {
    const f = this.focus;
    if (f && f.name === name) {
      if (index !== f.index && !f.more?.includes(index)) f.more = [...(f.more ?? []), index];
    } else this.focus = { name, index };
  }

  // ── names
  lookup(id: string): PyVal {
    const fr = this.frame;
    if (fr.vars.has(id) && !fr.globalNames.has(id)) return fr.vars.get(id)!;
    if (this.globals.vars.has(id)) return this.globals.vars.get(id)!;
    const b = BUILTINS.get(id);
    if (b) return b;
    if (id === 'input') throw runtime('input() can’t be used — put the values in the program itself');
    throw runtime(`the name “${id}” isn’t defined`);
  }
  private setName(id: string, v: PyVal) {
    const fr = this.frame;
    (fr.globalNames.has(id) ? this.globals : fr).vars.set(id, v);
    this.changed.add(id);
  }
  private assign(t: Target, v: PyVal) {
    if (t.k === 'name') return this.setName(t.id, v);
    if (t.k === 'index') {
      const obj = this.eval(t.e);
      const idx = this.eval(t.i);
      if (obj instanceof PyDict) obj.set(idx, v);
      else if (obj instanceof PyList) {
        const i = normIndex(toInt(idx), obj.items.length);
        obj.items[i] = v;
        if (t.e.k === 'name') this.touch(t.e.id, i);
      } else throw runtime(`a ${typeName(obj)} can’t be changed item by item`);
      if (t.e.k === 'name') this.changed.add(t.e.id);
      return;
    }
    const items = listOf(v);
    if (items.length !== t.items.length) throw runtime(`expected ${t.items.length} values to unpack, got ${items.length}`);
    t.items.forEach((x, i) => this.assign(x, items[i]!));
  }

  // ── expressions
  eval(e: Expr): PyVal {
    switch (e.k) {
      case 'num':
      case 'str':
      case 'const':
        return e.v;
      case 'fstr':
        return capStr(e.parts.map((p) => (typeof p === 'string' ? p : formatSpec(p.conv === 'r' ? repr(this.eval(p.e)) : this.eval(p.e), p.spec))).join(''));
      case 'name':
        return this.lookup(e.id);
      case 'paren':
        return this.eval(e.e);
      case 'tuple':
        return new PyTuple(e.items.map((x) => this.eval(x)));
      case 'list':
        return new PyList(capList(e.items.map((x) => this.eval(x))));
      case 'dict': {
        const d = new PyDict();
        for (const [k, v] of e.items) d.set(this.eval(k), this.eval(v));
        return d;
      }
      case 'bin':
        return binop(e.op, this.eval(e.l), this.eval(e.r));
      case 'un': {
        const v = this.eval(e.e);
        if (e.op === 'not') return !truthy(v);
        const n = numOf(v);
        if (n === null) throw runtime(`${e.op} can’t be used with ${typeName(v)}`);
        if (e.op === '-') return typeof n === 'bigint' ? -n : -n;
        if (e.op === '~') {
          if (typeof n !== 'bigint') throw runtime('~ needs a whole number');
          return ~n;
        }
        return n;
      }
      case 'bool': {
        const l = this.eval(e.l);
        if (e.op === 'and') return truthy(l) ? this.eval(e.r) : l;
        return truthy(l) ? l : this.eval(e.r);
      }
      case 'cmp': {
        let left = this.eval(e.items[0]!);
        for (let i = 0; i < e.ops.length; i++) {
          const right = this.eval(e.items[i + 1]!);
          if (!compare(e.ops[i]!, left, right)) return false;
          left = right;
        }
        return true;
      }
      case 'cond':
        return truthy(this.eval(e.test)) ? this.eval(e.a) : this.eval(e.b);
      case 'index': {
        const obj = this.eval(e.e);
        const idx = this.eval(e.i);
        const v = getItem(obj, idx);
        if (e.e.k === 'name' && (obj instanceof PyList || obj instanceof PyTuple || typeof obj === 'string') && typeof idx !== 'number') {
          const len = typeof obj === 'string' ? obj.length : obj.items.length;
          this.touch(e.e.id, normIndex(toInt(idx), len));
        }
        this.results.set(e, v);
        return v;
      }
      case 'slice':
        return sliceOf(this.eval(e.e), e.lo ? this.eval(e.lo) : null, e.hi ? this.eval(e.hi) : null, e.step ? this.eval(e.step) : null);
      case 'attr': {
        const obj = this.eval(e.e);
        if (!hasMethod(obj, e.name)) throw runtime(`a ${typeName(obj)} has no “${e.name}”`);
        return new PyMethod(obj, e.name, e.e.k === 'name' ? e.e.id : null);
      }
      case 'call': {
        const f = this.eval(e.f);
        const args = e.args.map((a) => this.eval(a));
        const kw: Record<string, PyVal> = {};
        for (const k of e.kw) kw[k.name] = this.eval(k.e);
        const v = this.callValue(f, args, kw);
        this.results.set(e, v);
        return v;
      }
      case 'comp': {
        const out: PyVal[] = [];
        const run = (li: number) => {
          if (li === e.loops.length) {
            out.push(this.eval(e.e));
            capList(out);
            return;
          }
          const l = e.loops[li]!;
          for (const x of iterOf(this.eval(l.iter))) {
            if (++this.executed > this.maxSteps) throw new PyError(`the program ran more than ${this.maxSteps} steps`, this.line, 'limit');
            this.assignQuiet(l.t, x);
            if (l.conds.every((c) => truthy(this.eval(c)))) run(li + 1);
          }
        };
        const saved = new Map(this.frame.vars);
        run(0);
        // A comprehension's own loop variable doesn't leak (Python 3).
        for (const l of e.loops) for (const n of namesIn(l.t)) saved.has(n) ? this.frame.vars.set(n, saved.get(n)!) : this.frame.vars.delete(n);
        return new PyList(out);
      }
    }
  }
  private assignQuiet(t: Target, v: PyVal) {
    const before = new Set(this.changed);
    this.assign(t, v);
    this.changed = before;
  }

  callValue(f: PyVal, args: PyVal[], kw: Record<string, PyVal>): PyVal {
    if (f instanceof PyBuiltin) return f.fn(this, args, kw);
    if (f instanceof PyMethod) {
      const v = callMethod(this, f, args, kw);
      if (f.owner && MUTATING.has(f.name) && (f.self instanceof PyList || f.self instanceof PyDict)) this.changed.add(f.owner);
      return v;
    }
    if (f instanceof PyFunc) return this.callUser(f, args, kw);
    throw runtime(`a ${typeName(f)} can’t be called`);
  }

  private callUser(f: PyFunc, args: PyVal[], kw: Record<string, PyVal>): PyVal {
    if (this.frames.length > 40) throw new PyError('the function calls itself too deeply (more than 40 levels)', this.line, 'limit');
    if (args.length > f.params.length) throw runtime(`${f.name}() takes ${f.params.length} values but got ${args.length}`);
    const fr = new Frame(f.name, `${f.name}(${args.map((a) => clip(repr(a), 16)).join(', ')})`);
    const bound: PyVal[] = [];
    f.params.forEach((p, i) => {
      let v: PyVal | undefined = i < args.length ? args[i] : kw[p.name];
      if (v === undefined && p.def) v = this.eval(p.def);
      if (v === undefined) throw runtime(`${f.name}() is missing the value for “${p.name}”`);
      fr.vars.set(p.name, v);
      bound.push(v);
    });
    for (const k of Object.keys(kw)) if (!f.params.some((p) => p.name === k)) throw runtime(`${f.name}() has no parameter “${k}”`);
    // The caller's statement is still being worked out: what it has gathered so far waits.
    const saved = { line: this.line, focus: this.focus, loopFocus: this.loopFocus, changed: this.changed, results: this.results, printed: this.printed };
    this.frames.push(fr);
    this.loopFocus = [];
    this.changed = new Set(f.params.map((p) => p.name));
    this.focus = null;
    let ret: PyVal = null;
    try {
      this.record(f.line, 'call', `${fr.call} is called${f.params.length ? ` — ${f.params.map((p, i) => `${p.name} = ${clip(repr(bound[i]!), 20)}`).join(', ')}` : ''}`, {
        say: `${fr.call}${f.params.length ? `: ${f.params.map((p, i) => `${human(p.name)} = ${clip(repr(bound[i]!), 20)}`).join(', ')}` : ''}`,
      });
      this.execBlock(f.body);
    } catch (x) {
      if (x instanceof ReturnSig) ret = x.value;
      else throw x;
    } finally {
      this.frames.pop();
      Object.assign(this, saved);
    }
    return ret;
  }

  // ── statements
  execBlock(body: Stmt[]) {
    for (const s of body) this.exec(s);
  }

  private exec(s: Stmt) {
    this.line = s.line;
    this.changed = new Set();
    this.focus = null;
    this.results = new Map();
    this.printed = null;
    try {
      this.run(s);
    } catch (e) {
      if (e instanceof PyError && !e.line) throw new PyError(e.detail, s.line, e.kind);
      throw e;
    }
  }

  /** Values of the names an expression reads, before it runs. */
  private before(e: Expr | Target): Map<string, PyVal> {
    const m = new Map<string, PyVal>();
    for (const n of namesIn(e)) {
      try {
        m.set(n, this.lookup(n));
      } catch {
        // Not defined yet: the statement will say so.
      }
    }
    return m;
  }
  /** "5 + 2" for total + n — the expression with its values, when that says more than the source. plain: in words. */
  private working(e: Expr, names: Map<string, PyVal>, plain = false): string {
    return clip(showExpr(e, { names, results: this.results }, false, plain), 90);
  }
  /** A value just worked out, in words: "5 + 2 = 7", "length of nums = 4" — or just the value when there was no working. */
  private plainHow(e: Expr, names: Map<string, PyVal>, v: PyVal): string {
    const val = v instanceof PyTuple && e.k === 'tuple' ? v.items.map((x) => clip(repr(x), 24)).join(', ') : clip(repr(v), 50);
    if (e.k === 'num' || e.k === 'str' || e.k === 'fstr' || e.k === 'const' || ((e.k === 'list' || e.k === 'dict' || e.k === 'tuple') && !namesIn(e).size)) return val;
    const shown = this.working(e, names, true);
    return shown === val ? val : `${shown} = ${val}`;
  }
  /** A statement like nums.append(6), in words: "Add 6 to nums: now [5, 2, 6]". */
  private plainExpr(e: Expr, names: Map<string, PyVal>, v: PyVal): string {
    if (e.k === 'call' && e.f.k === 'attr' && e.f.e.k === 'name' && MUTATING.has(e.f.name)) {
      const obj = human(e.f.e.id);
      let now = '';
      try {
        now = clip(repr(this.lookup(e.f.e.id)), 60);
      } catch {
        // Gone already.
      }
      const arg = (i: number) => (e.args[i] ? this.working(e.args[i]!, names, true) : '');
      switch (e.f.name) {
        case 'append':
        case 'extend':
          return `Add ${arg(0)} to ${obj}: now ${now}`;
        case 'insert':
          return `Put ${arg(1)} into ${obj}: now ${now}`;
        case 'pop':
          return `Take ${clip(repr(v), 20)} out of ${obj}: now ${now}`;
        case 'remove':
          return `Take ${arg(0)} out of ${obj}: now ${now}`;
        case 'sort':
          return `Sort ${obj}: now ${now}`;
        case 'reverse':
          return `Reverse ${obj}: now ${now}`;
        case 'clear':
          return `Empty ${obj}`;
        default:
          return `Update ${obj}: now ${now}`;
      }
    }
    const shown = this.working(e, names, true);
    const after = [...this.changed].map((n) => `${human(n)} = ${clip(repr(this.lookup(n)), 50)}`).join(', ');
    return after ? `${shown}: now ${after}` : v === null ? shown : `${shown} gives ${clip(repr(v), 40)}`;
  }

  private run(s: Stmt) {
    switch (s.k) {
      case 'pass':
        return;
      case 'global':
        for (const n of s.names) this.frame.globalNames.add(n);
        return;
      case 'def':
        this.frame.vars.set(s.name, new PyFunc(s.name, s.params, s.body, s.line));
        return;
      case 'break':
        this.record(s.line, 'break', 'break — leave the loop now', { say: 'Stop here' });
        throw new BreakSig();
      case 'continue':
        this.record(s.line, 'continue', 'continue — skip to the next pass', { say: 'Skip to the next one' });
        throw new ContinueSig();
      case 'return': {
        const names = s.e ? this.before(s.e) : new Map<string, PyVal>();
        const v = s.e ? this.eval(s.e) : null;
        const src = s.e ? srcOf(s.e) : '';
        const shown = s.e ? this.working(s.e, names) : '';
        const val = clip(repr(v), 40);
        const how = !s.e ? '' : shown !== src && shown !== val ? `${shown} = ${val}` : src !== val ? `${src} = ${val}` : val;
        const who = this.frame.call || 'The function';
        this.record(s.line, 'return', `${who} returns ${how || 'None'}`, { say: s.e ? `${who} = ${this.plainHow(s.e, names, v)}` : `${who} is done` });
        throw new ReturnSig(v);
      }
      case 'expr': {
        const names = this.before(s.e);
        const v = this.eval(s.e);
        if (this.printed !== null) {
          const printed = clip(this.printed.replace(/\n$/, '').replace(/\n/g, ' | '), 100);
          this.record(s.line, 'print', `Output: ${printed || '(an empty line)'}`, { say: printed || '(an empty line)' });
          return;
        }
        const shown = this.working(s.e, names);
        const after = [...this.changed].map((n) => `${n} = ${clip(repr(this.lookup(n)), 50)}`).join(', ');
        const say = this.plainExpr(s.e, names, v);
        this.record(s.line, 'expr', after ? `${shown}; now ${after}` : v === null ? shown : `${shown} gives ${clip(repr(v), 40)}`, { say });
        return;
      }
      case 'assign': {
        const names = this.before(s.e);
        const v = this.eval(s.e);
        const src = srcOf(s.e);
        const shown = this.working(s.e, names);
        for (const t of s.targets) this.assign(t, v);
        const val = clip(repr(v), 50);
        const targets = s.targets.map((t) => this.targetShown(t)).join(' = ');
        // A comparison's working goes in brackets: "is_even = (8 % 2 == 0) = True".
        const wrap = (x: string) => (typeof v === 'boolean' && /[<>=!]=?|\bin\b|\band\b|\bor\b|\bnot\b/.test(x) && x !== val ? `(${x})` : x);
        // a, b = b, a: the values, not the tuple they make — "a, b = 2, 1".
        const vals = v instanceof PyTuple ? v.items.map((x) => clip(repr(x), 24)).join(', ') : val;
        const how = s.e.k === 'tuple' ? (shown !== vals ? `${shown} = ${vals}` : vals) : shown !== src && shown !== val ? `${wrap(shown)} = ${val}` : src !== val ? `${wrap(src)} = ${val}` : val;
        const named = s.targets.map((t) => this.targetPlain(t)).join(' = ');
        const say = typeof v === 'boolean' && s.e.k !== 'const' ? `${named}? ${this.working(s.e, names, true)} — ${v ? 'yes' : 'no'}` : `${named} = ${this.plainHow(s.e, names, v)}`;
        this.record(s.line, 'assign', `${targets} = ${how}`, { say });
        return;
      }
      case 'aug': {
        const names = this.before(s.e);
        const old = this.readTarget(s.t);
        const r = this.eval(s.e);
        const v = binop(s.op, old, r);
        const shown = this.working(s.e, names);
        const words = this.working(s.e, names, true);
        this.assign(s.t, v);
        const wrapped = (x: string) => (s.e.k === 'bin' || s.e.k === 'cond' ? `(${x})` : x);
        const t = this.targetPlain(s.t);
        const o = clip(repr(old), 30);
        const nv = clip(repr(v), 40);
        const say =
          s.op === '//' ? `${t} = ${o} ÷ ${wrapped(words)} (whole part) = ${nv}` : s.op === '%' ? `${t} = remainder of ${o} ÷ ${wrapped(words)} = ${nv}` : `${t} = ${o} ${PLAIN_OP[s.op] ?? SHOW_OP[s.op] ?? s.op} ${wrapped(words)} = ${nv}`;
        this.record(s.line, 'assign', `${this.targetShown(s.t)} = ${o} ${SHOW_OP[s.op] ?? s.op} ${wrapped(shown)} = ${nv}`, { say });
        return;
      }
      case 'if': {
        for (const b of s.branches) {
          if (b.test === null) {
            this.record(b.line, 'test', 'else — none of the conditions above was True', { say: 'Otherwise' });
            this.execBlock(b.body);
            return;
          }
          this.line = b.line;
          const names = this.before(b.test);
          const ok = truthy(this.eval(b.test));
          this.record(b.line, 'test', `${this.condText(b.test, names)} is ${ok ? 'True' : 'False'}`, { say: `${this.working(b.test, names, true)} — ${ok ? 'yes' : 'no'}` });
          if (ok) {
            this.execBlock(b.body);
            return;
          }
        }
        return;
      }
      case 'while': {
        let n = 0;
        for (;;) {
          this.line = s.line;
          this.results = new Map();
          const names = this.before(s.test);
          const ok = truthy(this.eval(s.test));
          if (ok) n++;
          const words = this.working(s.test, names, true);
          this.record(s.line, ok ? 'test' : 'loopEnd', `${this.condText(s.test, names)} is ${ok ? 'True' : `False — the loop ends after ${n} pass${n === 1 ? '' : 'es'}`}`, {
            say: ok ? `${words} — yes, so go on` : `${words} — no, so stop`,
            ...(ok ? { pass: { n, of: null } } : {}),
          });
          if (!ok) return;
          try {
            this.execBlock(s.body);
          } catch (x) {
            if (x instanceof BreakSig) return;
            if (!(x instanceof ContinueSig)) throw x;
          }
        }
      }
      case 'for': {
        const it = this.eval(s.iter);
        const of = lengthOf(it);
        // The sequence the loop walks, to light up its item: "for n in nums", "for i in range(len(nums))".
        const seq = s.iter.k === 'name' && (it instanceof PyList || it instanceof PyTuple || typeof it === 'string') ? s.iter.id : null;
        const byIndex = rangeLenOf(s.iter);
        const enumerated = s.iter.k === 'call' && s.iter.f.k === 'name' && s.iter.f.id === 'enumerate' && s.iter.args[0]?.k === 'name' ? s.iter.args[0].id : null;
        const tname = targetSrc(s.t);
        let n = 0;
        let broke = false;
        this.loopFocus.push(null);
        try {
          for (const x of iterOf(it)) {
            this.line = s.line;
            this.changed = new Set();
            this.focus = null;
            this.assign(s.t, x);
            this.focus = null;
            const at = seq ?? enumerated;
            this.loopFocus[this.loopFocus.length - 1] = at ? { name: at, index: n } : byIndex && typeof x === 'bigint' ? { name: byIndex, index: Number(x) } : null;
            n++;
            this.record(s.line, 'loop', `${of !== null ? `Pass ${n} of ${of}` : `Pass ${n}`}: ${tname} = ${clip(repr(x), 40)}`, {
              pass: { n, of },
              say: `${of !== null ? `Step ${n} of ${of}` : `Step ${n}`}: ${this.targetPlain(s.t)} = ${clip(repr(x), 40)}`,
            });
            try {
              this.execBlock(s.body);
            } catch (sig) {
              if (sig instanceof BreakSig) {
                broke = true;
                break;
              }
              if (!(sig instanceof ContinueSig)) throw sig;
            }
          }
        } finally {
          this.loopFocus.pop();
        }
        if (!broke) {
          this.line = s.line;
          this.record(s.line, 'loopEnd', n ? `No values left — the loop ends after ${n} pass${n === 1 ? '' : 'es'}` : 'Nothing to loop over — the loop body doesn’t run', { say: n ? `All ${n} done` : 'Nothing to go through' });
          if (s.orelse) this.execBlock(s.orelse);
        }
        return;
      }
    }
  }

  private condText(test: Expr, names: Map<string, PyVal>) {
    const shown = this.working(test, names);
    const src = srcOf(test);
    return shown === src ? src : shown;
  }
  private readTarget(t: Target): PyVal {
    if (t.k === 'name') return this.lookup(t.id);
    if (t.k === 'index') return getItem(this.eval(t.e), this.eval(t.i));
    throw runtime('a tuple can’t be used with +=');
  }
  private targetShown(t: Target): string {
    if (t.k === 'name') return t.id;
    if (t.k === 'index') {
      let i: string;
      try {
        i = clip(repr(this.eval(t.i)), 16);
      } catch {
        i = srcOf(t.i);
      }
      return `${srcOf(t.e)}[${i}]`;
    }
    return t.items.map((x) => this.targetShown(x)).join(', ');
  }
  /** Where a value goes, in words: "total", "item 3 of nums", "counts for 'the'". */
  private targetPlain(t: Target): string {
    if (t.k === 'name') return human(t.id);
    if (t.k === 'index') {
      const obj = t.e.k === 'name' ? human(t.e.id) : srcOf(t.e);
      let idx: PyVal | undefined;
      let box: PyVal | undefined;
      try {
        idx = this.eval(t.i);
        box = this.eval(t.e);
      } catch {
        // Shown as written below.
      }
      if (box instanceof PyDict) return `${obj} for ${clip(repr(idx ?? null), 16)}`;
      if (typeof idx === 'bigint') return idx >= 0n ? `item ${idx + 1n} of ${obj}` : idx === -1n ? `last item of ${obj}` : `item ${-idx} from the end of ${obj}`;
      return `${obj} at ${idx === undefined ? srcOf(t.i) : clip(repr(idx), 16)}`;
    }
    return t.items.map((x) => this.targetPlain(x)).join(', ');
  }
}

/** "range(len(nums))" → "nums": the loop's number is an index into that list. */
function rangeLenOf(e: Expr): string | null {
  if (e.k !== 'call' || e.f.k !== 'name' || e.f.id !== 'range') return null;
  const last = e.args.length === 1 ? e.args[0] : e.args.length === 2 ? e.args[1] : null;
  if (last?.k === 'call' && last.f.k === 'name' && last.f.id === 'len' && last.args[0]?.k === 'name') return last.args[0].id;
  return null;
}

// ───────────── Built-ins and methods ─────────────

function argN(name: string, args: PyVal[], min: number, max: number) {
  if (args.length < min || args.length > max) throw runtime(`${name}() takes ${min === max ? min : `${min} to ${max}`} value${max === 1 ? '' : 's'}, got ${args.length}`);
}
function noKw(name: string, kw: Record<string, PyVal>, allowed: string[] = []) {
  for (const k of Object.keys(kw)) if (!allowed.includes(k)) throw runtime(`${name}() doesn’t take “${k}=” here`);
}
function extreme(name: 'min' | 'max', args: PyVal[], kw: Record<string, PyVal>): PyVal {
  noKw(name, kw, ['default']);
  const items = args.length === 1 ? listOf(args[0]!) : args;
  if (!items.length) {
    if ('default' in kw) return kw.default!;
    throw runtime(`${name}() of an empty sequence`);
  }
  return items.reduce((a, b) => (name === 'min' ? (order(b, a) < 0 ? b : a) : order(b, a) > 0 ? b : a));
}
function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : r;
}

const BUILTINS = new Map<string, PyBuiltin>();
const def = (name: string, fn: PyBuiltin['fn']) => BUILTINS.set(name, new PyBuiltin(name, fn));
def('print', (m, args, kw) => {
  noKw('print', kw, ['sep', 'end']);
  const sep = kw.sep === undefined || kw.sep === null ? ' ' : pyStr(kw.sep);
  const end = kw.end === undefined || kw.end === null ? '\n' : pyStr(kw.end);
  m.write(args.map(pyStr).join(sep) + end);
  return null;
});
def('range', (_m, args, kw) => {
  noKw('range', kw);
  argN('range', args, 1, 3);
  const n = args.map((a) => toInt(a, 'range()'));
  const [start, stop, step] = n.length === 1 ? [0n, n[0]!, 1n] : [n[0]!, n[1]!, n[2] ?? 1n];
  if (step === 0n) throw runtime('range() step can’t be zero');
  return new PyRange(start, stop, step);
});
def('len', (_m, args) => {
  argN('len', args, 1, 1);
  const n = lengthOf(args[0]!);
  if (n === null) throw runtime(`a ${typeName(args[0]!)} has no length`);
  return BigInt(n);
});
def('sum', (_m, args, kw) => {
  argN('sum', args, 1, 2);
  let total: PyVal = args[1] ?? kw.start ?? 0n;
  for (const x of iterOf(args[0]!)) total = binop('+', total, x);
  return total;
});
def('min', (_m, args, kw) => extreme('min', args, kw));
def('max', (_m, args, kw) => extreme('max', args, kw));
def('abs', (_m, args) => {
  argN('abs', args, 1, 1);
  const n = numOf(args[0]!);
  if (n === null) throw runtime(`abs() needs a number, not ${typeName(args[0]!)}`);
  return typeof n === 'bigint' ? (n < 0n ? -n : n) : Math.abs(n);
});
def('round', (_m, args, kw) => {
  argN('round', args, 1, 2);
  const n = numOf(args[0]!);
  if (n === null) throw runtime(`round() needs a number, not ${typeName(args[0]!)}`);
  const nd = args[1] ?? kw.ndigits ?? null;
  if (nd === null) return typeof n === 'bigint' ? n : BigInt(roundHalfEven(n));
  const d = Number(toInt(nd, 'round() digits'));
  if (typeof n === 'bigint') return n;
  return Number(n.toFixed(Math.max(0, Math.min(15, d))));
});
def('int', (_m, args) => {
  argN('int', args, 0, 2);
  const v = args[0] ?? 0n;
  if (typeof v === 'string') {
    const t = v.trim().replace(/_/g, '');
    const base = args[1] === undefined ? 10 : Number(toInt(args[1]));
    if (base === 10 ? !/^[+-]?\d+$/.test(t) : Number.isNaN(parseInt(t, base))) throw runtime(`int() can’t read ${repr(v)} as a number`);
    return base === 10 ? BigInt(t) : BigInt(parseInt(t, base));
  }
  const n = numOf(v);
  if (n === null) throw runtime(`int() can’t turn a ${typeName(v)} into a number`);
  return typeof n === 'bigint' ? n : BigInt(Math.trunc(fl(n)));
});
def('float', (_m, args) => {
  argN('float', args, 0, 1);
  const v = args[0] ?? 0n;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (t === 'inf' || t === '+inf' || t === 'infinity') return Infinity;
    if (t === '-inf' || t === '-infinity') return -Infinity;
    if (t === 'nan') return NaN;
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) throw runtime(`float() can’t read ${repr(v)} as a number`);
    return Number(t);
  }
  const n = numOf(v);
  if (n === null) throw runtime(`float() can’t turn a ${typeName(v)} into a number`);
  return Number(n);
});
def('str', (_m, args) => (args.length ? pyStr(args[0]!) : ''));
def('bool', (_m, args) => (args.length ? truthy(args[0]!) : false));
def('list', (_m, args) => new PyList(args.length ? listOf(args[0]!) : []));
def('tuple', (_m, args) => new PyTuple(args.length ? listOf(args[0]!) : []));
def('dict', (_m, args, kw) => {
  const d = new PyDict();
  if (args.length) for (const pair of iterOf(args[0]!)) {
    const kv = listOf(pair);
    if (kv.length !== 2) throw runtime('dict() needs pairs');
    d.set(kv[0]!, kv[1]!);
  }
  for (const [k, v] of Object.entries(kw)) d.set(k, v);
  return d;
});
def('sorted', (_m, args, kw) => {
  argN('sorted', args, 1, 1);
  noKw('sorted', kw, ['reverse']);
  const items = listOf(args[0]!).sort(order);
  if (kw.reverse !== undefined && truthy(kw.reverse)) items.reverse();
  return new PyList(items);
});
def('reversed', (_m, args) => {
  argN('reversed', args, 1, 1);
  return new PyList(listOf(args[0]!).reverse());
});
def('enumerate', (_m, args, kw) => {
  argN('enumerate', args, 1, 2);
  let i = toInt(args[1] ?? kw.start ?? 0n, 'enumerate() start');
  const src = iterOf(args[0]!);
  return new PyIter(
    'enumerate',
    (function* () {
      for (const x of src) yield new PyTuple([i++, x]);
    })(),
  );
});
def('zip', (_m, args) => {
  const its = args.map((a) => iterOf(a));
  return new PyIter(
    'zip',
    (function* () {
      if (!its.length) return;
      for (;;) {
        const row: PyVal[] = [];
        for (const it of its) {
          const r = it.next();
          if (r.done) return;
          row.push(r.value);
        }
        yield new PyTuple(row);
      }
    })(),
  );
});
def('map', (m, args) => {
  if (args.length < 2) throw runtime('map() needs a function and a list');
  const f = args[0]!;
  const its = args.slice(1).map((a) => iterOf(a));
  return new PyIter(
    'map',
    (function* () {
      for (;;) {
        const row: PyVal[] = [];
        for (const it of its) {
          const r = it.next();
          if (r.done) return;
          row.push(r.value);
        }
        yield m.callValue(f, row, {});
      }
    })(),
  );
});
def('filter', (m, args) => {
  argN('filter', args, 2, 2);
  const f = args[0]!;
  const src = iterOf(args[1]!);
  return new PyIter(
    'filter',
    (function* () {
      for (const x of src) if (f === null ? truthy(x) : truthy(m.callValue(f, [x], {}))) yield x;
    })(),
  );
});
def('any', (_m, args) => listOf(args[0] ?? new PyList([])).some(truthy));
def('all', (_m, args) => listOf(args[0] ?? new PyList([])).every(truthy));
def('pow', (_m, args) => {
  argN('pow', args, 2, 3);
  const v = binop('**', args[0]!, args[1]!);
  return args[2] === undefined ? v : binop('%', v, args[2]!);
});
def('divmod', (_m, args) => {
  argN('divmod', args, 2, 2);
  return new PyTuple([binop('//', args[0]!, args[1]!), binop('%', args[0]!, args[1]!)]);
});
def('chr', (_m, args) => String.fromCodePoint(Number(toInt(args[0] ?? null, 'chr()'))));
def('ord', (_m, args) => {
  const s = args[0];
  if (typeof s !== 'string' || [...s].length !== 1) throw runtime('ord() needs one character');
  return BigInt(s.codePointAt(0)!);
});
def('isinstance', (_m, args) => {
  argN('isinstance', args, 2, 2);
  const want = args[1]!;
  const names = (want instanceof PyTuple ? want.items : [want]).map((t) => (t instanceof PyBuiltin ? t.name : ''));
  const t = typeName(args[0]!);
  return names.includes(t) || (t === 'bool' && names.includes('int'));
});

const MUTATING = new Set(['append', 'extend', 'insert', 'pop', 'remove', 'sort', 'reverse', 'clear', 'update', 'setdefault']);
const STR_METHODS = ['upper', 'lower', 'strip', 'lstrip', 'rstrip', 'split', 'join', 'replace', 'startswith', 'endswith', 'find', 'index', 'count', 'isdigit', 'isalpha', 'isalnum', 'isupper', 'islower', 'isspace', 'title', 'capitalize', 'format', 'swapcase', 'center', 'ljust', 'rjust', 'zfill'];
const LIST_METHODS = ['append', 'extend', 'insert', 'pop', 'remove', 'index', 'count', 'sort', 'reverse', 'clear', 'copy'];
const DICT_METHODS = ['get', 'keys', 'values', 'items', 'pop', 'update', 'setdefault', 'copy', 'clear'];
function hasMethod(obj: PyVal, name: string) {
  if (typeof obj === 'string') return STR_METHODS.includes(name);
  if (obj instanceof PyList) return LIST_METHODS.includes(name);
  if (obj instanceof PyTuple) return name === 'index' || name === 'count';
  if (obj instanceof PyDict) return DICT_METHODS.includes(name);
  return false;
}

function callMethod(m: Machine, f: PyMethod, args: PyVal[], kw: Record<string, PyVal>): PyVal {
  const self = f.self;
  const name = f.name;
  const str = (v: PyVal | undefined, what: string) => {
    if (typeof v !== 'string') throw runtime(`${what} needs a string`);
    return v;
  };
  if (typeof self === 'string') {
    switch (name) {
      case 'upper':
        return self.toUpperCase();
      case 'lower':
        return self.toLowerCase();
      case 'swapcase':
        return [...self].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join('');
      case 'strip':
      case 'lstrip':
      case 'rstrip': {
        const chars = args[0] === undefined || args[0] === null ? null : str(args[0], name);
        const re = chars === null ? '\\s' : `[${chars.replace(/[\]\\^-]/g, '\\$&')}]`;
        let out = self;
        if (name !== 'rstrip') out = out.replace(new RegExp(`^${re}+`), '');
        if (name !== 'lstrip') out = out.replace(new RegExp(`${re}+$`), '');
        return out;
      }
      case 'split': {
        const sep = args[0] ?? kw.sep ?? null;
        if (sep === null) return new PyList(self.split(/\s+/).filter(Boolean));
        const s = str(sep, 'split()');
        if (!s) throw runtime('split() separator can’t be empty');
        return new PyList(self.split(s));
      }
      case 'join':
        return capStr(
          listOf(args[0] ?? null)
            .map((x) => str(x, 'join()'))
            .join(self),
        );
      case 'replace':
        return capStr(self.split(str(args[0], 'replace()')).join(str(args[1], 'replace()')));
      case 'startswith':
        return self.startsWith(str(args[0], 'startswith()'));
      case 'endswith':
        return self.endsWith(str(args[0], 'endswith()'));
      case 'find':
        return BigInt(self.indexOf(str(args[0], 'find()')));
      case 'index': {
        const i = self.indexOf(str(args[0], 'index()'));
        if (i < 0) throw runtime('substring not found');
        return BigInt(i);
      }
      case 'count': {
        const sub = str(args[0], 'count()');
        return BigInt(sub ? self.split(sub).length - 1 : self.length + 1);
      }
      case 'isdigit':
        return /^\d+$/.test(self);
      case 'isalpha':
        return /^[A-Za-zÀ-￿]+$/.test(self);
      case 'isalnum':
        return /^[A-Za-z0-9À-￿]+$/.test(self);
      case 'isspace':
        return /^\s+$/.test(self);
      case 'isupper':
        return /[A-Z]/.test(self) && self === self.toUpperCase();
      case 'islower':
        return /[a-z]/.test(self) && self === self.toLowerCase();
      case 'title':
        return self.toLowerCase().replace(/(^|[^A-Za-z])([a-z])/g, (_x, a: string, b: string) => a + b.toUpperCase());
      case 'capitalize':
        return self.charAt(0).toUpperCase() + self.slice(1).toLowerCase();
      case 'format':
        return capStr(strFormat(self, args, kw));
      case 'center':
      case 'ljust':
      case 'rjust':
      case 'zfill': {
        const w = Number(toInt(args[0] ?? null, `${name}()`));
        if (name === 'zfill') return formatSpec(self, `0>${w}`);
        const fill = args[1] === undefined ? ' ' : str(args[1], name);
        return formatSpec(self, `${fill}${name === 'center' ? '^' : name === 'ljust' ? '<' : '>'}${w}`);
      }
    }
  }
  if (self instanceof PyList || self instanceof PyTuple) {
    const items = self.items;
    switch (name) {
      case 'index': {
        const i = items.findIndex((x) => pyEq(x, args[0] ?? null));
        if (i < 0) throw runtime(`${repr(args[0] ?? null)} isn’t in the list`);
        return BigInt(i);
      }
      case 'count':
        return BigInt(items.filter((x) => pyEq(x, args[0] ?? null)).length);
    }
    if (self instanceof PyList)
      switch (name) {
        case 'append':
          argN('append', args, 1, 1);
          self.items.push(args[0]!);
          capList(self.items);
          return null;
        case 'extend':
          self.items.push(...listOf(args[0] ?? null));
          capList(self.items);
          return null;
        case 'insert': {
          argN('insert', args, 2, 2);
          let i = Number(toInt(args[0]!));
          if (i < 0) i = Math.max(0, i + self.items.length);
          self.items.splice(Math.min(i, self.items.length), 0, args[1]!);
          capList(self.items);
          return null;
        }
        case 'pop': {
          if (!self.items.length) throw runtime('pop from an empty list');
          const i = args.length ? normIndex(toInt(args[0]!), self.items.length) : self.items.length - 1;
          return self.items.splice(i, 1)[0]!;
        }
        case 'remove': {
          const i = self.items.findIndex((x) => pyEq(x, args[0] ?? null));
          if (i < 0) throw runtime(`${repr(args[0] ?? null)} isn’t in the list`);
          self.items.splice(i, 1);
          return null;
        }
        case 'sort':
          noKw('sort', kw, ['reverse']);
          self.items.sort(order);
          if (kw.reverse !== undefined && truthy(kw.reverse)) self.items.reverse();
          return null;
        case 'reverse':
          self.items.reverse();
          return null;
        case 'clear':
          self.items = [];
          return null;
        case 'copy':
          return new PyList([...self.items]);
      }
  }
  if (self instanceof PyDict) {
    switch (name) {
      case 'get':
        return self.get(args[0] ?? null) ?? args[1] ?? null;
      case 'keys':
        return new PyList(self.keys());
      case 'values':
        return new PyList([...self.map.values()].map((e) => e[1]));
      case 'items':
        return new PyList([...self.map.values()].map(([k, v]) => new PyTuple([k, v])));
      case 'pop': {
        const k = keyOf(args[0] ?? null);
        const e = self.map.get(k);
        if (!e) {
          if (args.length > 1) return args[1]!;
          throw runtime(`key ${repr(args[0] ?? null)} isn’t in the dictionary`);
        }
        self.map.delete(k);
        return e[1];
      }
      case 'update': {
        const o = args[0];
        if (o instanceof PyDict) for (const [k, v] of o.map.values()) self.set(k, v);
        for (const [k, v] of Object.entries(kw)) self.set(k, v);
        return null;
      }
      case 'setdefault': {
        const got = self.get(args[0] ?? null);
        if (got !== undefined) return got;
        self.set(args[0] ?? null, args[1] ?? null);
        return args[1] ?? null;
      }
      case 'copy': {
        const d = new PyDict();
        for (const [k, v] of self.map.values()) d.set(k, v);
        return d;
      }
      case 'clear':
        self.map.clear();
        return null;
    }
  }
  void m;
  throw runtime(`a ${typeName(self)} has no “${name}”`);
}

/**
 * Runs the program and returns every step. Throws PyError: syntax (it doesn't parse), unsupported (it needs something
 * this interpreter doesn't do), runtime (Python would stop with an error too), limit (an endless loop, huge numbers).
 */
export function tracePython(code: string, opts: { maxSteps?: number } = {}): Trace {
  const body = parsePython(code);
  const m = new Machine(opts.maxSteps ?? 3000);
  try {
    m.execBlock(body);
  } catch (e) {
    if (e instanceof BreakSig || e instanceof ContinueSig) throw new PyError('break / continue outside a loop', 0, 'syntax');
    if (e instanceof ReturnSig) throw new PyError('return outside a function', 0, 'syntax');
    if (e instanceof RangeError) throw new PyError('the program went too deep', 0, 'limit');
    throw e;
  }
  return { code, steps: m.steps, output: m.output, final: m.view(m.globals) };
}
