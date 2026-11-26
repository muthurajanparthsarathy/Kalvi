/**
 * The checks a picture program must pass before it's animated (adapters.ts draftProgram): the AI writes a small program
 * whose lists hold the teacher's picture names, the engine runs it, and its run is held to the request — a small model
 * often slips, and a wrong animation would teach the wrong thing. No env or I/O here, so it can be tested on its own.
 */
import type { Trace } from './engine/index.js';

/** Counts in words, English and Tamil (Tanglish), for "five baskets" / "anju basket". */
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, rendu: 2, moonu: 3, naalu: 4, anju: 5, aaru: 6, ezhu: 7, ettu: 8, onbadhu: 9, pathu: 10 };

/** Which place a request names, counted from 1: "3rd", "third", "moonavathu" → 3; "last", "kadaisi" → 'last'. */
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, mudhal: 1, modhal: 1, rendavathu: 2, randavathu: 2, moonavathu: 3, munavathu: 3, naalavathu: 4, nalavathu: 4, anjavathu: 5, aaravathu: 6, ezhavathu: 7 };
function ordinalIn(text: string): number | 'last' | null {
  const n = /\b(\d{1,2})(?:st|nd|rd|th|vathu|aavathu)\b/i.exec(text);
  if (n) return Number(n[1]);
  const w = new RegExp(`\\b(${Object.keys(ORDINALS).join('|')}|last|kadaisi)\\b`, 'i').exec(text);
  if (!w) return null;
  return /^(?:last|kadaisi)$/i.test(w[1]!) ? 'last' : ORDINALS[w[1]!.toLowerCase()]!;
}

/** A request that takes things out (English, Tamil, Tanglish) — or copies them; otherwise a program may neither lose nor double one. */
// "empty" / "kaali" only as a verb ("empty the baskets", "kaali pannu") — "the empty last basket" takes nothing out.
const REMOVES = /\b(?:remove[sd]?|removing|take[sn]?\s+(?:it\s+|them\s+)?(?:out|away|off)|took\s+(?:out|away|off)|delete[sd]?|deleting|empty\s+(?:the|all|each|every|it|them|out)|emptie[sd]|emptying|clear|pop|throw|eat|eats|eaten|eduthu|eduthudu|edu|neekku|neeku|veliya|kaali\s+pannu|kali\s+pannu|thookki|thooki)\b/i;
const COPIES = /\b(?:cop(?:y|ies|ied)|duplicate[sd]?|clone[sd]?|repeat)\b/i;

/** A picture of something that holds things: its places are a list's (baskets = […]), it is never an item in one. */
export const HOLDER = /\b(?:basket|box|plate|bowl|bag|cup|glass|jar|shelf|tray|bucket|pot|drawer|cart|crate|tin|locker|bin|tub|pan|nest|carton|case|pocket|container|holder|sack|basin|vase|slot|seat|room|house|cage|tank|rack|stand|tumbler|mug|pouch)\b/;

/** Turns of a loop, not places: "each iteration / time / step one balloon" is one put in per turn. */
const TURN = /^(?:iterations?|times?|steps?|loops?|rounds?|turns?|pass(?:es)?|cycles?|go|runs?|seconds?|minutes?|days?)$/i;
/** Putting a thing in: English verbs, which Tanglish puts after the thing too ("one balloon add pannu"). */
const ADD_VERB = 'add|adds|added|adding|insert|inserts|inserted|inserting|append|appends|appended|push|pushes|pushed|drop|drops|dropped|put|puts|putting';
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether a picture program's run is what the request asks. Null when it is; else what's wrong, said to the model:
 *  - as many places as it says ("5 baskets" is 5);
 *  - every place full at the start when each holds one ("each basket one fruit") — not "each iteration one balloon",
 *    which is one put in per turn of a loop;
 *  - every thing it names used;
 *  - nothing lost unless it takes something out; nothing doubled unless it copies — or adds that thing ("add a balloon",
 *    "one balloon add", "balloon-a podu", "one more balloon");
 *  - a thing it puts in is new, there at the end, and in the place it says.
 * The run is judged from the picture list as it was first made — empty, when places are filled one by one — to its end.
 */
export function pictureChecker(request: string, pictures: string[]): (t: Trace, code: string) => string | null {
  const pics = [...new Set(pictures.filter(Boolean))];
  const picSet = new Set(pics);
  const holders = pics.filter((p) => HOLDER.test(p));
  const things = pics.filter((p) => !holders.includes(p));
  const holderWords = holders.map((h) => h.split(' ').pop()!);
  const q = (xs: string[]) => xs.map((p) => `'${p}'`).join(', ');
  // The picture list — the first list named after a holder, or that ever holds a thing — as it started and as it ended.
  // It started as it was first made: places filled one by one start empty ('' or []), not with the first thing in.
  const pictureList = (t: Trace) => {
    const name = t.steps
      .flatMap((s) => s.vars)
      .find((v) => v.kind === 'list' && (holderWords.some((h) => v.name.toLowerCase().includes(h)) || (v.values ?? []).some((x) => picSet.has(x))))?.name;
    if (!name) return null;
    let first: string[] | null = null;
    let last: string[] | null = null;
    for (const s of t.steps)
      for (const v of s.vars)
        if (v.kind === 'list' && v.name === name) {
          first ??= v.values ?? [];
          last = v.values ?? [];
        }
    return first && last ? { first, last } : null;
  };
  const tally = (xs: string[]) => xs.reduce((m, x) => (x ? m.set(x, (m.get(x) ?? 0) + 1) : m), new Map<string, number>());
  // "Each basket one fruit" / "one fruit in each basket" fills every place — unless the word after "each" is a turn.
  const holdsOne = (re: RegExp) => [...request.matchAll(re)].some((m) => !TURN.test(m[1]!));
  const fullAtStart = holdsOne(/\beach\s+([a-z]+)[^.,]{0,25}?\b(?:one|a|1)\b(?!\s*by\s*one)/gi) || holdsOne(/\bone\b[^.,]{0,20}\beach\s+([a-z]+)/gi);
  // Things the request puts in: more of them at the end is what it asks for.
  const adds = (x: string) =>
    new RegExp(
      `\\b(?:${ADD_VERB})\\s+(?:(?:a|an|the|one|1|new|another|more)\\s+)*${esc(x)}(?:e?s)?\\b|\\b${esc(x)}(?:e?s)?(?:-?(?:a|ai|ah|va))?\\s+(?:[a-z0-9-]+\\s+){0,2}?(?:${ADD_VERB}|podu|vai|vaiyi|seru|serthu)\\b|\\b(?:one\\s+more|another|innoru|innum(?:\\s+oru)?)\\s+${esc(x)}`,
      'i',
    ).test(request);

  return (t, code) => {
    const states = pictureList(t);
    if (!states) return null;
    const start = states.first;
    for (const h of holderWords) {
      const m = new RegExp(`\\b(\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})\\s+${h}(?:e?s)?\\b`, 'i').exec(request);
      const n = m ? (/\d/.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!.toLowerCase()]!) : 0;
      if (n && start.length !== n) return `The request says ${n} ${h}${n === 1 ? '' : 's'}, but your list starts with ${start.length} place${start.length === 1 ? '' : 's'}. Use exactly ${n} places${n > things.length ? ` — there are only ${things.length} kinds of things, so use some of them more than once` : ''}.`;
    }
    if (fullAtStart && !/\bempty\b|\bkaali\b|\bkali\b/i.test(request) && start.some((x) => !x)) return "The request says each place holds one thing, but your list starts with empty places ('').";
    const missing = things.filter((x) => new RegExp(`(?<![a-z])${esc(x)}(?:e?s)?(?![a-z])`, 'i').test(request) && !code.includes(`'${x}'`) && !code.includes(`"${x}"`));
    if (missing.length) return `The request names ${q(missing)}, but your program never uses ${missing.length === 1 ? 'it' : 'them'}.`;
    // Things don't vanish or double unless the request says so: a swap, a move or making room loses nothing and copies
    // nothing (the usual slip: overwriting a place before its thing was moved, or not emptying the old place).
    const before = tally(start);
    const after = tally(states.last);
    if (!REMOVES.test(request)) {
      const lost = [...before].filter(([x, n]) => (after.get(x) ?? 0) < n).map(([x]) => x);
      if (lost.length) return `At the start the list has ${q(lost)}, but at the end ${lost.length === 1 ? 'it is' : 'they are'} gone — the request doesn't take anything out, so nothing may be lost. Move or swap things without overwriting a place that still holds one.`;
    }
    if (!COPIES.test(request)) {
      const doubled = [...after].filter(([x, n]) => n > (before.get(x) ?? 0) && (before.get(x) ?? 0) > 0 && !adds(x)).map(([x]) => x);
      if (doubled.length) return `At the end there are more ${q(doubled)} than at the start — moving a thing must empty its old place (set it to ''), not copy it.`;
    }
    // "Put a pineapple into the 3rd basket" / "pineapple-a moonavathu basket-la podu": that thing is the new one — not
    // there at the start, there at the end, and in that place when the request says which.
    const alt = things.map(esc).join('|');
    const put = alt ? new RegExp(`\\b(?:put|insert|add|place|keep|drop)\\s+(?:a|an|the|one|1)?\\s*(${alt})(?:e?s)?\\b|\\b(${alt})(?:-?(?:a|ai|ah|va))?\\s+(?:[a-z0-9-]+\\s+){0,4}?(?:podu|vai|vaiyi|seru)\\b`, 'i').exec(request) : null;
    // "banana … eduthu podu" takes it out — that "podu" isn't putting in.
    if (put && !REMOVES.test(put[0])) {
      const thing = (put[1] ?? put[2]!).toLowerCase();
      if ((before.get(thing) ?? 0) > 0 && !/\b(?:another|again|one more|innoru|innum)\b/i.test(request)) return `The ${thing} is the new thing to put in, so it must not be in the list at the start.`;
      if (!after.get(thing)) return `The request puts a ${thing} in, but it isn't in the list at the end.`;
      const at = ordinalIn(request.slice(put.index, put.index + 70));
      const end = states.last;
      const k = at === 'last' ? end.length - 1 : at !== null ? at - 1 : null;
      if (k !== null && k >= 0 && end[k] !== thing) return `The request puts the ${thing} in place ${k + 1}, but at the end place ${k + 1} holds ${end[k] ? `'${end[k]}'` : 'nothing'}.`;
    }
    return null;
  };
}
