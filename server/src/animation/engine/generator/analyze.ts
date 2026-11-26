/**
 * Reads the teacher's title, topic and script with plain rules — no AI. It finds sentences and steps, code, assignments,
 * lists of numbers, "label: value" pairs, years, comparisons and causes. Templates build from what is found here; if a
 * template needs something that isn't there, it uses its own documented example and says so in the generator notes.
 */

export type GenInput = {
  title: string;
  topic: string;
  script?: string | null;
  level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  /** Programming language for code examples. */
  codeLanguage: 'python' | 'javascript' | 'c' | 'cpp' | 'java';
  durationSec: number;
  template?: string | null;
};

export type Analysis = {
  text: string;
  lower: string;
  words: string[];
  wordCount: number;
  sentences: string[];
  /** Ordered steps: the script's own lines / list items when it has them, else sentences. */
  steps: string[];
  /** Lines that look like code (fenced blocks first). */
  code: string[];
  assignments: Array<{ name: string; value: string }>;
  numberLists: number[][];
  pairs: Array<{ label: string; value: number }>;
  dated: Array<{ when: string; what: string }>;
  versus: [string, string] | null;
  /** Indented outline: depth per step (hierarchy). */
  outline: Array<{ depth: number; text: string }>;
  equations: string[];
  defs: Array<{ name: string; params: string[] }>;
};

const CODE_HINT = /(^\s*(def |class |for |while |if |elif |else:|return |print\(|import |#include|int |float |char |double |public |let |const |var |function )|[=;{}]\s*$|==|\+=|-=|\w+\(.*\)\s*:?\s*$|^\s*\w+\s*=\s*\S)/;

export function analyze(input: Pick<GenInput, 'title' | 'topic' | 'script'>): Analysis {
  const script = (input.script ?? '').replace(/\r/g, '');
  const text = [input.title, input.topic, script].filter(Boolean).join('\n');
  const lower = text.toLowerCase();
  const words = lower.match(/[a-z0-9_+#]+/g) ?? [];

  // Fenced code first, then lines that look like code.
  const code: string[] = [];
  const fenced = [...script.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1]!.trimEnd());
  for (const f of fenced) code.push(...f.split('\n'));
  const prose = script.replace(/```[a-z]*\n[\s\S]*?```/g, '');
  const proseLines = prose.split('\n');
  if (!fenced.length) for (const l of [...proseLines, ...input.topic.split('\n')]) if (l.trim() && CODE_HINT.test(l) && !/[.?!]\s*$/.test(l.trim()) && l.trim().split(/\s+/).length < 14) code.push(l.replace(/\s+$/, ''));

  const sentenceSource = [input.topic, prose].join('\n').replace(/```[\s\S]*?```/g, '');
  const sentences = sentenceSource
    .split(/(?<=[.?!])\s+|\n+/)
    .map((s) => s.trim().replace(/^[-*•\d.)\s]+/, ''))
    .filter((s) => s.length > 2 && !code.includes(s));

  // Steps: a numbered / bulleted / one-per-line script; otherwise the sentences.
  const listed = proseLines.map((l) => l.trim()).filter((l) => l && !code.some((c) => c.trim() === l));
  const steps = listed.length >= 2 ? listed.map((l) => l.replace(/^(\d+[.)]|[-*•]|step\s*\d+[:.)-]?)\s*/i, '').trim()).filter(Boolean) : sentences;

  const outline = prose
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => ({ depth: Math.floor((l.match(/^\s*/)?.[0].replace(/\t/g, '  ').length ?? 0) / 2), text: l.trim().replace(/^[-*•\d.)]+\s*/, '') }));

  const assignments: Array<{ name: string; value: string }> = [];
  for (const l of code) {
    const m = /^\s*(?:(?:int|float|double|char|bool|boolean|String|string|let|const|var|auto)\s+)?([A-Za-z_]\w*)\s*=\s*([^=;][^;]*?);?\s*$/.exec(l);
    if (m && !/^(if|while|for|return)$/.test(m[1]!)) assignments.push({ name: m[1]!, value: m[2]!.trim() });
  }
  const defs: Array<{ name: string; params: string[] }> = [];
  for (const l of code) {
    const m = /(?:def|function)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(l) ?? /^\s*(?:int|void|float|double|char|static\s+\w+|public\s+static\s+\w+)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(l);
    if (m) defs.push({ name: m[1]!, params: m[2]!.split(',').map((p) => p.trim().split(/\s+/).pop()!).filter(Boolean) });
  }

  const numberLists: number[][] = [];
  for (const m of text.matchAll(/\[([-\d.,\s]+)\]/g)) {
    const nums = m[1]!.split(',').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n));
    if (nums.length >= 2) numberLists.push(nums);
  }
  for (const m of text.matchAll(/(?<![\w[])(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){2,})(?![\w\]])/g)) {
    const nums = m[1]!.split(',').map((x) => Number(x.trim()));
    if (!numberLists.some((l) => l.join() === nums.join())) numberLists.push(nums);
  }

  const pairs: Array<{ label: string; value: number }> = [];
  for (const m of text.matchAll(/^\s*[-*•]?\s*([A-Za-z][\w .&'()-]{0,30}?)\s*[:=–-]\s*(-?\d+(?:\.\d+)?)\s*%?\s*$/gm)) pairs.push({ label: m[1]!.trim(), value: Number(m[2]) });

  const dated: Array<{ when: string; what: string }> = [];
  for (const m of text.matchAll(/^\s*[-*•]?\s*((?:1[0-9]|20)\d{2}s?|(?:step|phase|stage|day|week|month|year)\s*\d+)\s*[:–-]\s*(.+)$/gim)) dated.push({ when: m[1]!.trim(), what: m[2]!.trim() });

  const vs = /([A-Za-z][\w +#.-]{0,30}?)\s+(?:vs\.?|versus|compared (?:to|with)|and|or)\s+([A-Za-z][\w +#.-]{0,30}?)(?=[.,?:;\n]|$| differ| are| difference)/i.exec(input.title) ?? /difference between\s+([\w +#.-]{1,30}?)\s+and\s+([\w +#.-]{1,30}?)(?=[.,?\n]|$)/i.exec(text);
  const versus: [string, string] | null = vs ? [vs[1]!.trim(), vs[2]!.trim()] : null;

  const equations = [...text.split('\n'), ...sentences].map((l) => l.trim()).filter((l) => /^[\w\s()+\-*/^=.,²³√π]+$/.test(l) && /=/.test(l) && /\d|[a-z]/i.test(l) && l.length < 60);

  return { text, lower, words, wordCount: words.length, sentences, steps, code, assignments, numberLists, pairs, dated, versus, outline, equations: [...new Set(equations)], defs };
}

/** How strongly the text is about something: keyword hits (whole words / phrases), weighted by where they appear. */
export function keywordScore(a: Analysis, title: string, keys: string[]): number {
  const t = title.toLowerCase();
  let s = 0;
  for (const k of keys) {
    const re = new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i');
    if (re.test(t)) s += 3;
    else if (re.test(a.lower)) s += 1.5;
  }
  return s;
}

/** Words that say the text is about programming (code lines count too). */
const PROG_WORDS = ['python', 'java', 'javascript', 'c++', 'cpp', 'c language', 'program', 'programs', 'programming', 'code', 'coding', 'compiler', 'algorithm', 'algorithms', 'data structure', 'data structures', 'computer science', 'software', 'syntax'];
export function programmingContext(a: Analysis, title: string, strong: string[] = []): boolean {
  return a.code.length > 0 || keywordScore(a, title, PROG_WORDS) > 0 || (strong.length > 0 && keywordScore(a, title, strong) > 0);
}

export const clean = (s: string, max = 120) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
