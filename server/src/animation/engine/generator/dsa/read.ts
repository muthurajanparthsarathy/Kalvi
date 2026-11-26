/**
 * Data structures and algorithms from a short sentence — "Explain bubble sort with 5 numbers phase by phase", "binary
 * search 33 in 6 13 14 25 33 43", "BFS from A on A-B, A-C, B-D". Plain rules, no AI: which algorithm, the numbers given
 * (or how many to make up), what to find, the order, the operations, a graph's edges. Whatever the sentence leaves out
 * is made up here — always the same for the same sentence — so a trainer never has to describe the steps.
 */

export type Algo =
  | 'bubble'
  | 'selection'
  | 'insertion'
  | 'merge'
  | 'quick'
  | 'heapsort'
  | 'linear'
  | 'binary'
  | 'bst'
  | 'traversal'
  | 'heap'
  | 'bfs'
  | 'dfs'
  | 'hashing'
  | 'stack'
  | 'queue'
  | 'linkedlist'
  | 'dijkstra'
  | 'topo'
  | 'mst'
  | 'avl'
  | 'counting'
  | 'radix'
  | 'circularqueue'
  | 'twopointer';

export type Traversal = 'inorder' | 'preorder' | 'postorder' | 'levelorder';

export type DsaAsk = {
  algo: Algo | null;
  /** Numbers the sentence gives, in its order (counts, targets and sizes taken out). */
  values: number[] | null;
  /** "with 5 numbers", "7 elements". */
  count: number | null;
  /** "find 33", "search for 33", "key 33", "target 9". */
  target: number | null;
  /** "not found", "not present": a search that fails. */
  missing: boolean;
  order: 'asc' | 'desc';
  traversal: Traversal | null;
  /** Heap: max (default) or min. */
  heapKind: 'max' | 'min';
  /** Stack / queue / linked list operations, as written: "push 10", "pop", "insert 5 at head" … */
  ops: string[];
  /** Graph edges ("A-B", "1-2", "A->B"), their weights when written ("A-B 4", "A-B:4"), and where a search starts. */
  edges: Array<[string, string]>;
  weights: Array<number | null>;
  /** Edges written with arrows ("A->B") or the word "directed" — one-way. */
  directed: boolean;
  start: string | null;
  /** Minimum spanning tree: Kruskal (default) or Prim. */
  mstKind: 'kruskal' | 'prim';
  /** Hash table size / circular queue capacity, and how collisions are handled. */
  size: number | null;
  probing: 'linear' | 'quadratic' | 'chaining';
  /** BST: keys to delete ("delete 30", "remove 50"). */
  deletes: number[];
  /** Two pointers: the word to check ("palindrome racecar"). */
  word: string | null;
};

const ALGOS: Array<[Algo, RegExp]> = [
  // Most specific first: "AVL tree" before "binary search tree", "binary search tree" before "binary search", "heap sort"
  // before "heap", Dijkstra (often "with a priority queue") before heap.
  ['avl', /\bavl\b|self[-\s]?balancing|\b(?:ll|rr|lr|rl)\s+rotations?\b|\btree\s+rotations?\b|\brotations?\s+in\s+(?:an?\s+)?(?:avl|tree)/],
  ['dijkstra', /dijkstra|shortest[-\s]+path/],
  ['topo', /topolog(?:ical|y)?\s*(?:sort(?:ing)?|order(?:ing)?)|\btopo\s*sort|\bkahn/],
  ['mst', /minimum\s+(?:cost\s+)?spanning\s+tree|\bmst\b|kruskal|\bprim(?:'s)?\b/],
  ['twopointer', /two[-\s]?pointers?|\bpair\s+(?:with\s+(?:a\s+)?(?:given\s+)?)?sum|\btwo[-\s]?sum\b|\bpalindrome\b/],
  ['circularqueue', /circular\s*(?:queue|buffer)|ring\s*buffer/],
  ['counting', /counting\s*sort/],
  ['radix', /radix\s*sort/],
  ['bst', /binary\s*search\s*tree|\bbst\b/],
  ['traversal', /\b(in|pre|post)[-\s]?order\b|level[-\s]?order|tree\s+traversal|traverse\s+(?:the\s+|a\s+)?(?:binary\s+)?tree/],
  ['heapsort', /heap\s*sort/],
  ['bubble', /bubble\s*sort|\bbubble\b/],
  ['selection', /selection\s*sort/],
  ['insertion', /insertion\s*sort/],
  ['merge', /merge\s*sort/],
  ['quick', /quick\s*sort|\bpartition(?:ing)?\b/],
  ['binary', /binary\s*search|half[-\s]?interval\s*search/],
  ['linear', /linear\s*search|sequential\s*search/],
  ['heap', /\b(?:min|max)[-\s]?heap\b|\bbinary\s*heap\b|\bheapify\b|\bpriority\s*queue\b/],
  ['bfs', /\bbfs\b|breadth[-\s]?first/],
  ['dfs', /\bdfs\b|depth[-\s]?first/],
  ['hashing', /\bhash(?:ing|\s*table|\s*map|\s*function)?\b|linear\s*probing|quadratic\s*probing|separate\s*chaining/],
  ['linkedlist', /linked[-\s]?list/],
  ['stack', /\bstack\b|\bpush\b.*\bpop\b/],
  ['queue', /\bqueue\b|\benqueue\b|\bdequeue\b/],
];

/** Which algorithm a text is about — null when none of them. */
export function algoOf(text: string): Algo | null {
  const t = text.toLowerCase();
  for (const [a, re] of ALGOS) if (re.test(t)) return a;
  return null;
}

const COUNT = /\b(\d{1,2})\s*(?:numbers|number|elements|element|values|value|items|item|integers|keys|nodes|vertices|digits|entries|data)\b/i;
const TARGET = /\b(?:find(?:ing)?|search(?:ing)?(?:\s+for)?|look(?:ing)?\s+for|locate|key|target|element)\s*(?:=|:|is)?\s*(-?\d+(?:\.\d+)?)\b(?!\s*(?:numbers|elements|values|items|integers|keys))/i;
const SIZE = /\b(?:table\s+)?size\s*(?:=|:|of|is)?\s*(\d{1,2})\b|\bm\s*=\s*(\d{1,2})\b|\bmod(?:ulo)?\s+(\d{1,2})\b/i;

/** Plain numbers in the text, in order (negative and decimal kept), skipping parts already read. */
function numbersIn(text: string): number[] {
  return [...text.matchAll(/(?<![\w.])-?\d+(?:\.\d+)?(?![\w.])/g)].map((m) => Number(m[0])).filter(Number.isFinite);
}

// An edge, and its weight when written right after it: "A-B 4", "A-B: 4", "A-B (4)", "A-B weight 4", "A->B".
const EDGE = /\b([A-Za-z]|\d{1,2})\s*(-+>?|–|—|→|to)\s*([A-Za-z]|\d{1,2})\b(?:\s*(?:[:=(]|,?\s*(?:w|weight|cost)\s*[:=]?)?\s*(\d{1,3}(?:\.\d+)?)\)?)?/g;
const GRAPH: Algo[] = ['bfs', 'dfs', 'dijkstra', 'topo', 'mst'];
const WEIGHTED: Algo[] = ['dijkstra', 'mst'];

/** Where a palindrome check names its word (or number): "palindrome racecar", "is madam a palindrome", "121 is a palindrome", a quoted word. */
const PAL_WORD = [
  /\bpalindrome\b\s*(?:check\s*)?(?:for|of|:)?\s*(?:(?:number|string|word)\s+)?["“'‘]?([A-Za-z]{2,20}|\d{2,12})/i,
  /\b([A-Za-z]{2,20}|\d{2,12})["”'’]?\s+(?:is\s+)?(?:an?\s+)?palindrome/i,
  /["“'‘]([A-Za-z]{2,20}|\d{2,12})["”'’]/,
];
/** Words of the sentence itself, never the word to check. */
const NOT_A_WORD = /^(check|checks|checking|is|a|an|the|word|string|text|using|use|with|of|for|or|not|and|number|explain|show|palindromes?|two|pointers?|method|approach|technique|if|whether|it|this|that|given|input|example|program|code|algorithm|steps?|phase|find|test|valid)$/;
/** The word a palindrome check is about, if one is named. Line by line, so a title never runs on into the topic. */
function wordOf(text: string): string | null {
  for (const part of text.split('\n')) {
    const lineText = part.replace(/\s+/g, ' ');
    for (const re of PAL_WORD) {
      const w = re.exec(lineText)?.[1]?.toLowerCase();
      if (w && !NOT_A_WORD.test(w)) return w;
    }
  }
  return null;
}

/** `hint`: the algorithm named elsewhere (the title), when this text only holds the data ("7 9 1 4 2"). */
export function readAsk(text: string, hint: Algo | null = null): DsaAsk {
  const raw = text.replace(/\s+/g, ' ').trim();
  const lower = raw.toLowerCase();
  const algo = algoOf(lower) ?? hint;
  let rest = raw;
  const take = (re: RegExp) => {
    const m = re.exec(rest);
    if (m) rest = rest.replace(m[0], ' ');
    return m;
  };
  const graph = !!algo && GRAPH.includes(algo);
  // Graph edges first, so "A-B 4" isn't read as numbers. Weights only count for weighted graphs.
  const edges: Array<[string, string]> = [];
  const weights: Array<number | null> = [];
  let arrows = false;
  if (graph) {
    for (const m of raw.matchAll(EDGE)) {
      edges.push([m[1]!.toUpperCase(), m[3]!.toUpperCase()]);
      weights.push(m[4] && WEIGHTED.includes(algo) ? Number(m[4]) : null);
      if (/>|→/.test(m[2]!)) arrows = true;
    }
    rest = rest.replace(EDGE, ' ');
  }
  const startM = graph ? /\b(?:from|start(?:ing)?\s*(?:at|from)?|source)\s*(?:node|vertex)?\s*([A-Za-z]|\d{1,2})\b/i.exec(raw) : null;
  // BST deletes come out before the numbers, so "delete 30" isn't a key to insert.
  const deletes: number[] = [];
  if (algo === 'bst') {
    for (const m of rest.matchAll(/\b(?:delete|remove|deleting|removing)\s+(?:node\s+|key\s+)?(-?\d+)/gi)) deletes.push(Number(m[1]));
    rest = rest.replace(/\b(?:delete|remove|deleting|removing)\s+(?:node\s+|key\s+)?(-?\d+)/gi, ' ');
  }
  const countM = take(COUNT);
  const sizeM = algo === 'hashing' || algo === 'circularqueue' ? take(algo === 'circularqueue' ? /\b(?:size|capacity|length)\s*(?:=|:|of|is)?\s*(\d{1,2})\b/i : SIZE) : null;
  const searching = algo === 'binary' || algo === 'linear' || algo === 'bst';
  const targetM = searching ? take(TARGET) : algo === 'twopointer' ? take(/\b(?:target|sum|total|equal\s+to|adds?\s+up\s+to)\s*(?:=|:|of|is)?\s*(-?\d+)\b/i) : null;
  const kM = take(/\bk\s*=\s*\d+\b/i);
  void kM;
  // The algorithm's own name may hold digits ("O(n2)") — not an issue for the names above.
  const nums = numbersIn(rest);
  const ops = opsIn(lower, algo);
  return {
    algo,
    values: nums.length >= 2 || (nums.length === 1 && !countM && (algo === 'stack' || algo === 'queue')) ? nums : null,
    count: countM ? Number(countM[1]) : null,
    target: targetM ? Number(targetM[1]) : null,
    missing: /\bnot\s+(?:found|present|there|in\s+the\s+list)|\bmissing\b|\babsent\b|\bunsuccessful\b/i.test(lower),
    order: /\bdesc(?:ending)?\b|\bdecreasing\b|largest\s+(?:to|first)|high(?:est)?\s+to\s+low/i.test(lower) ? 'desc' : 'asc',
    traversal: /\bin[-\s]?order\b/.test(lower) ? 'inorder' : /\bpre[-\s]?order\b/.test(lower) ? 'preorder' : /\bpost[-\s]?order\b/.test(lower) ? 'postorder' : /level[-\s]?order|breadth/.test(lower) && algo === 'traversal' ? 'levelorder' : null,
    heapKind: /\bmin[-\s]?heap\b|\bmin\b/.test(lower) && !/\bmax[-\s]?heap\b/.test(lower) ? 'min' : 'max',
    ops,
    edges,
    weights,
    directed: algo === 'topo' || arrows || /\bdirected\b|\bdigraph\b|\bone[-\s]way\b/.test(lower),
    start: startM ? startM[1]!.toUpperCase() : null,
    mstKind: /\bprim/.test(lower) ? 'prim' : 'kruskal',
    size: sizeM ? Number(sizeM[1] ?? sizeM[2] ?? sizeM[3]) : null,
    probing: /quadratic/.test(lower) ? 'quadratic' : /chain/.test(lower) ? 'chaining' : 'linear',
    deletes,
    word: algo === 'twopointer' ? wordOf(text) : null,
  };
}

/** Stack / queue / list operations written out: "push 10, push 20, pop", "enqueue 5 then dequeue". */
function opsIn(lower: string, algo: Algo | null): string[] {
  if (algo !== 'stack' && algo !== 'queue' && algo !== 'linkedlist') return [];
  const re = algo === 'stack' ? /\b(push)\s*\(?\s*(-?\d+)|\b(pop|peek|top)\b/g : algo === 'queue' ? /\b(enqueue|insert|add)\s*\(?\s*(-?\d+)|\b(dequeue|remove|delete|front|peek)\b/g : /\b(insert|add|append|delete|remove|search|find)\s*\(?\s*(-?\d+)(?:\s*at\s*(?:the\s*)?(head|tail|beginning|end|front|position\s*\d+))?|\b(reverse|traverse|display)\b/g;
  const out: string[] = [];
  for (const m of lower.matchAll(re)) out.push(m[0].replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim());
  return out;
}

// ───────────── Made-up data: the same sentence always gets the same numbers ─────────────

export function seedOf(text: string) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
/** A small deterministic random source (mulberry32). */
export function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffle = <T>(xs: T[], r: () => number) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};
const inversions = (a: number[]) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (a[i]! > a[j]!) n++;
  return n;
};

/** n different numbers, well mixed (about half the pairs out of order) — small, so they read at a glance. */
export function unsorted(n: number, seed: number): number[] {
  const r = rng(seed);
  const top = n <= 6 ? 9 : n <= 9 ? 20 : 50;
  const pool = shuffle(Array.from({ length: top }, (_, i) => i + 1), r).slice(0, n);
  let best = pool;
  // Not already sorted, not reversed: a fair mix, like a textbook example.
  for (let k = 0; k < 12; k++) {
    const c = shuffle(pool, r);
    const want = (n * (n - 1)) / 4;
    if (Math.abs(inversions(c) - want) < Math.abs(inversions(best) - want)) best = c;
  }
  return best;
}

/** n different numbers in increasing order, gaps of 1–9 between them. */
export function sorted(n: number, seed: number): number[] {
  const r = rng(seed);
  const out: number[] = [];
  let v = 2 + Math.floor(r() * 6);
  for (let i = 0; i < n; i++) {
    out.push(v);
    v += 2 + Math.floor(r() * 8);
  }
  return out;
}

/** Keys for a binary search tree that make a fairly balanced, readable tree. */
export function bstKeys(n: number, seed: number): number[] {
  if (n === 7) return [50, 30, 70, 20, 40, 60, 80];
  const vals = sorted(n, seed).map((x) => x * 3);
  // Middle first, then each half's middle — a balanced insertion order, then a little shuffled at the leaves.
  const out: number[] = [];
  const go = (lo: number, hi: number) => {
    if (lo > hi) return;
    const mid = Math.floor((lo + hi) / 2);
    out.push(vals[mid]!);
    go(lo, mid - 1);
    go(mid + 1, hi);
  };
  go(0, vals.length - 1);
  return out;
}

/** A small weighted graph (the textbook one): A–F with nine edges; fewer nodes keep the edges among them, more add some. */
export function sampleWeighted(n: number): Array<[string, string, number]> {
  const base: Array<[string, string, number]> = [
    ['A', 'B', 4], ['A', 'C', 2], ['B', 'C', 1], ['B', 'D', 5], ['C', 'D', 8], ['C', 'E', 10], ['D', 'E', 2], ['D', 'F', 6], ['E', 'F', 3],
    ['F', 'G', 1], ['E', 'G', 4], ['G', 'H', 2], ['D', 'H', 7],
  ];
  const k = Math.max(4, Math.min(8, n));
  const names = Array.from({ length: k }, (_, i) => String.fromCharCode(65 + i));
  return base.filter(([a, b]) => names.includes(a) && names.includes(b));
}

/** A small directed acyclic graph (prerequisites): A and B first, F last. */
export function sampleDag(n: number): Array<[string, string]> {
  const base: Array<[string, string]> = [['A', 'C'], ['B', 'C'], ['B', 'D'], ['C', 'E'], ['D', 'E'], ['E', 'F'], ['D', 'G'], ['G', 'F'], ['F', 'H']];
  const k = Math.max(4, Math.min(8, n));
  const names = Array.from({ length: k }, (_, i) => String.fromCharCode(65 + i));
  return base.filter(([a, b]) => names.includes(a) && names.includes(b));
}

/** Small numbers (0–9) with some repeated — what counting sort is for. */
export function smallRepeats(n: number, seed: number): number[] {
  const r = rng(seed);
  const out: number[] = [];
  while (out.length < n) out.push(out.length > 2 && r() < 0.35 ? out[Math.floor(r() * out.length)]! : Math.floor(r() * 10));
  return out;
}

/** Two- and three-digit numbers for radix sort (the textbook set, as many as asked). */
export function radixNumbers(n: number): number[] {
  return [170, 45, 75, 90, 802, 24, 2, 66, 315, 128].slice(0, Math.max(3, Math.min(10, n)));
}

/** AVL keys that need every kind of rotation in turn: LL, LR, RR, then RL. */
export function avlKeys(n: number): number[] {
  return [50, 40, 30, 10, 20, 60, 70, 55, 52, 65, 5, 15].slice(0, Math.max(3, Math.min(12, n)));
}

/** A small connected graph to search: n nodes named A, B, C … with a few cycles. */
export function sampleGraph(n: number): Array<[string, string]> {
  const k = Math.max(4, Math.min(8, n));
  const L = (i: number) => String.fromCharCode(65 + i);
  const edges: Array<[string, string]> = [];
  // A tree first (each node joined to an earlier one), then a couple of extra edges for cycles.
  for (let i = 1; i < k; i++) edges.push([L(Math.floor((i - 1) / 2)), L(i)]);
  if (k >= 5) edges.push([L(2), L(3)]);
  if (k >= 7) edges.push([L(4), L(6)]);
  return edges;
}
