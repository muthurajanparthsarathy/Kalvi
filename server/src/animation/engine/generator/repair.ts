/**
 * Repairs an AI scene plan against the teacher's own words — rules, not AI. What the teacher literally wrote is
 * guaranteed to appear: assignments (`age = 21`) → the code line and a variable box (a later `age = 22`, or "changes to
 * 22", becomes its new value); lists (`marks = [80, 92, 75]`, `[5, 1, 4]`) → an array; "index 1" / "second value" →
 * that cell highlighted. Values the model mangled ("then 22", "{old_value}") are cleaned or replaced.
 */
import { COLORS, type PlanItem, type ScenePlan } from './plan.js';

const COLOR_RE = Object.keys(COLORS).sort((a, b) => b.length - a.length).map((c) => c.replace(' ', '\\s+')).join('|') + '|#[0-9a-fA-F]{6}';
/** "background blue", "blue background", "background colour is light yellow", "neelam background la". */
export function backgroundIn(text: string): string | undefined {
  const a = new RegExp(`\\b(?:background|bg)\\s*(?:colou?r)?\\s*(?:is|in|as|to|=|:|la|le|ah|aa|-|should\\s+be|must\\s+be|be)?\\s*(${COLOR_RE})\\b`, 'i').exec(text);
  const b = new RegExp(`\\b(${COLOR_RE})\\s*(?:colou?r(?:ed)?)?\\s*(?:background|bg)\\b`, 'i').exec(text);
  return (a?.[1] ?? b?.[1])?.replace(/\\s+/g, ' ').toLowerCase();
}

type Scene = ScenePlan['scenes'][number];
const ORDINAL: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, last: -1, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5 };

/** Splits a description into the teacher's scenes: "Scene 1: …", numbered / bulleted lines, or one per line. */
export function splitDescription(text: string): string[] {
  const t = text.replace(/\r/g, '').trim();
  const byScene = t.split(/(?:^|\n|\.\s+)\s*(?:scene|step|part|slide)\s*\d+\s*[:.)-]\s*/i).map((x) => x.trim()).filter(Boolean);
  if (byScene.length > 1) return byScene;
  const lines = t.split(/\n+/).map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter((l) => l.length > 3);
  if (lines.length > 1) return lines;
  return [t];
}

const LIT = String.raw`\[[^\]\n]*\]|"[^"\n]*"|'[^'\n]*'|-?\d+(?:\.\d+)?|True|False|true|false|None|null`;

export function facts(text: string) {
  const assigns: Array<{ name: string; value: string }> = [];
  for (const m of text.matchAll(new RegExp(String.raw`\b([A-Za-z_]\w{0,30})\s*=\s*(${LIT})`, 'g'))) if (!/^(if|while|for|is|and|or|not|scene)$/i.test(m[1]!)) assigns.push({ name: m[1]!, value: m[2]!.trim() });
  // "age changes to 22", "age becomes 22", "age 22 aa change", "age ... 22 ah maarum"
  const changes: Array<{ name: string; value: string }> = [];
  for (const m of text.matchAll(/\b([A-Za-z_]\w{0,30})\s+(?:changes?\s+to|becomes?|is\s+updated\s+to|updated\s+to|(?:value\s+)?(?:la|ku)?\s*)\s*(-?\d+(?:\.\d+)?)\s*(?:aa|ah|a)?\s*(?:change|maar|update|aag)/gi)) changes.push({ name: m[1]!, value: m[2]! });
  for (const m of text.matchAll(/\b([A-Za-z_]\w{0,30})\s+(?:changes?\s+to|becomes?|(?:is\s+)?updated\s+to)\s+(-?\d+(?:\.\d+)?)/gi)) changes.push({ name: m[1]!, value: m[2]! });
  const lists = [...text.matchAll(/\[([^\]\n]{1,200})\]/g)].map((m) => m[1]!.split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean)).filter((l) => l.length >= 2);
  const hl: number[] = [];
  for (const m of text.matchAll(/index\s*(\d+)/gi)) hl.push(Number(m[1]) + 1);
  for (const m of text.matchAll(/\b(first|second|third|fourth|fifth|sixth|last|1st|2nd|3rd|4th|5th)\s+(?:value|item|element|cell|number|one)/gi)) hl.push(ORDINAL[m[1]!.toLowerCase()]!);
  return { assigns, changes, lists, hl };
}

const cleanValue = (v: string | undefined) => {
  if (!v) return v;
  const s = v.replace(/^\s*(then|to|=)\s*/i, '').trim();
  return /^\{.*\}$|^<.*>$|^(old|new)[_ ]?value$/i.test(s) || !s ? undefined : s;
};

/** A line that only sets a colour ("Background blue.") — not a scene of its own. */
export function onlyColour(text: string): boolean {
  const rest = text.replace(new RegExp(`\\b(?:background|bg|colou?r|is|in|as|to|be|should|must|make|the|whole|all|every|for|full|entire|use|scenes?|slides?|video|animation|ellam|full|la|le|ah|aa|vechu|podu|kaattu)\\b|${COLOR_RE}|[^a-z]+`, 'gi'), ' ').trim();
  return !!backgroundIn(text) && rest.split(/\s+/).filter(Boolean).length === 0;
}

/** "a green box", "red array", "array in yellow" → the colour for that kind of item. */
const NOUNS: Record<string, PlanItem['kind'][]> = { box: ['variable', 'memory', 'process'], variable: ['variable'], array: ['array'], list: ['array', 'linkedlist'], stack: ['stack'], queue: ['queue'], table: ['table'], note: ['callout'], callout: ['callout'], code: ['code'], chart: ['chart'], text: ['text'], title: ['text'] };
export function itemColours(text: string): Array<{ color: string; kinds: PlanItem['kind'][] }> {
  const out: Array<{ color: string; kinds: PlanItem['kind'][] }> = [];
  const nouns = Object.keys(NOUNS).join('|');
  for (const m of text.matchAll(new RegExp(`\\b(${COLOR_RE})\\s*(?:colou?r(?:ed)?)?\\s+(${nouns})\\b`, 'gi'))) out.push({ color: m[1]!.replace(/\s+/g, ' ').toLowerCase(), kinds: NOUNS[m[2]!.toLowerCase()]! });
  for (const m of text.matchAll(new RegExp(`\\b(${nouns})\\s+(?:in|is|as|colou?r(?:ed)?)\\s+(${COLOR_RE})\\b`, 'gi'))) out.push({ color: m[2]!.replace(/\s+/g, ' ').toLowerCase(), kinds: NOUNS[m[1]!.toLowerCase()]! });
  return out;
}

export function repairScene(scene: Scene, text: string): Scene {
  const bg = backgroundIn(text);
  if (bg) scene = { ...scene, background: bg };
  const items: PlanItem[] = scene.items.map((it) => ({ ...it, value: cleanValue(it.value), then: cleanValue(it.then) }));
  const f = facts(text);
  // Code: every assignment the teacher wrote, in order.
  const code = items.find((i) => i.kind === 'code');
  // A change in words ("age changes to 22") of a variable the code assigns is its next line too.
  const lines = [...f.assigns, ...f.changes.filter((c) => f.assigns.some((a) => a.name === c.name))].map((a) => `${a.name} = ${a.value}`);
  if (lines.length) {
    if (!code) {
      // Code goes first; the AI's arrow numbers move up by one with it.
      for (const i of items) if (i.kind === 'arrow') ((i.from = i.from && i.from + 1), (i.to = i.to && i.to + 1));
      items.unshift({ kind: 'code', code: [...new Set(lines)].join('\n') });
    }
    else for (const l of lines) if (!code.code?.replace(/\s+/g, '').includes(l.replace(/\s+/g, ''))) code.code = `${code.code ? `${code.code}\n` : ''}${l}`;
  }
  // Scalar variables: a box each, with the last value as its "changes to".
  const scalars = new Map<string, string[]>();
  for (const a of [...f.assigns, ...f.changes]) if (!a.value.startsWith('[')) scalars.set(a.name, [...(scalars.get(a.name) ?? []), a.value]);
  for (const [name, values] of scalars) {
    const box = items.find((i) => (i.kind === 'variable' || i.kind === 'memory') && (i.name ?? i.label ?? '').toLowerCase() === name.toLowerCase());
    const first = values[0]!;
    const last = values[values.length - 1]!;
    if (!box) items.push({ kind: 'variable', name, value: first, ...(last !== first ? { then: last } : {}) });
    else {
      if (!box.value) box.value = first;
      if (last !== box.value && !box.then) box.then = last;
    }
  }
  // Lists: an array each (named when it was assigned).
  for (const values of f.lists) {
    const key = values.join(',');
    const has = items.some((i) => ['array', 'linkedlist', 'stack', 'queue'].includes(i.kind) && (i.items ?? []).join(',').replace(/\s/g, '') === key.replace(/\s/g, ''));
    if (!has) {
      const named = f.assigns.find((a) => a.value.replace(/\s/g, '') === `[${key}]`.replace(/\s/g, '') || a.value.replace(/[\s"']/g, '') === `[${values.join(',')}]`.replace(/[\s"']/g, ''));
      items.push({ kind: 'array', items: values.slice(0, 10), ...(named ? { label: named.name } : {}) });
    }
  }
  // An array with no values (the model sometimes splits one array in two) gives its highlight to the real one and goes.
  const LISTS = ['array', 'linkedlist', 'stack', 'queue'];
  for (const empty of items.filter((i) => LISTS.includes(i.kind) && !i.items?.length)) {
    const real = items.find((i) => i.kind === empty.kind && i.items?.length);
    if (real && empty.highlight?.length && !real.highlight?.length) real.highlight = empty.highlight;
    const at = items.indexOf(empty);
    const to = real ? items.indexOf(real) : -1;
    items.splice(at, 1);
    // Arrows: numbers past the removed item move down; ones to it point to the real array.
    for (const i of items) if (i.kind === 'arrow') for (const k of ['from', 'to'] as const) {
      const n = i[k];
      if (!n) continue;
      if (n === at + 1) i[k] = to >= 0 ? (to > at ? to : to + 1) : undefined;
      else if (n > at + 1) i[k] = n - 1;
    }
  }
  // Highlights the teacher asked for go on the scene's array.
  if (f.hl.length) {
    const arr = items.find((i) => i.kind === 'array' && i.items?.length);
    if (arr && !arr.highlight?.length) arr.highlight = f.hl.map((n) => (n === -1 ? (arr.items?.length ?? 1) : n)).filter((n) => n > 0);
  }
  // The same box twice (same name and value): keep the first.
  for (let i = items.length - 1; i > 0; i--) {
    const it = items[i]!;
    if ((it.kind === 'variable' || it.kind === 'memory') && items.slice(0, i).some((x) => x.kind === it.kind && (x.name ?? '') === (it.name ?? '') && (x.value ?? '') === (it.value ?? ''))) {
      items.splice(i, 1);
      for (const a of items) if (a.kind === 'arrow') for (const k of ['from', 'to'] as const) if (a[k] && a[k]! > i + 1) a[k] = a[k]! - 1;
    }
  }
  // Colours the teacher named for items ("green box").
  for (const c of itemColours(text)) {
    const target = items.find((i) => c.kinds.includes(i.kind));
    if (target) target.color = c.color;
  }
  // Keep the scene within its item budget; arrows that point past it go.
  const kept = items.slice(0, 8);
  return { ...scene, items: kept.filter((i) => i.kind !== 'arrow' || ((i.from ?? 0) <= kept.length && (i.to ?? 0) <= kept.length)) };
}
