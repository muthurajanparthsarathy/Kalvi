/**
 * Coding filters on a drive's All candidates: who passes, and what each filter shows in the table. A filter
 * passes on any one ticked site, and the student's highest number counts: numbers from different sites are never added.
 */
import { CODING_COLUMNS, CODING_META, CODING_PLATFORMS, codingValue, type CodingDetail, type CodingPlatform, type CodingSummary } from './coding';

export type CodingPerson = { coding?: CodingSummary | null; codingDetail?: CodingDetail | null };
export type Minimum = { name: string; min: number };
export type CodingFilterValue = {
  /** Sites to check; null = every site. */
  sites: CodingPlatform[] | null;
  topics: Minimum[];
  levels: Minimum[];
  solved: number | null;
  rating: number | null;
  active: number | null;
  /** A site's own headline number, in its own unit: LeetCode solved 40+, Codeforces rating 1200+ (`name` is the site). */
  scores: Minimum[];
};
export const NO_CODING_FILTER: CodingFilterValue = { sites: null, topics: [], levels: [], solved: null, rating: null, active: null, scores: [] };

/** Only these sites share problem types, levels and contest ratings. */
export const TOPIC_SITES: CodingPlatform[] = ['leetcode', 'codeforces'];
export const LEVEL_SITES: CodingPlatform[] = ['leetcode', 'codeforces', 'gfg'];
export const RATING_SITES: CodingPlatform[] = ['leetcode', 'codeforces', 'codechef'];
/** Easiest first. */
export const LEVEL_ORDER = ['School', 'Basic', 'Easy', 'Medium', 'Hard', 'Not rated'];
/** Levels only one site has. */
export const LEVEL_ONLY_ON: Record<string, CodingPlatform> = { School: 'gfg', Basic: 'gfg', 'Not rated': 'codeforces' };

export type Reading = { platform: CodingPlatform; value: number };
const onSites = (sites: CodingPlatform[], only: CodingPlatform[]) => sites.filter((p) => only.includes(p));

/** Each site's number, highest first; a site with no number is left out. */
function readings(sites: CodingPlatform[], get: (p: CodingPlatform) => number | null | undefined): Reading[] {
  const out: Reading[] = [];
  for (const platform of sites) {
    const value = get(platform);
    if (value != null) out.push({ platform, value });
  }
  return out.sort((a, b) => b.value - a.value);
}
const lineOf = (x: CodingPerson, p: CodingPlatform) => x.coding?.platforms.find((l) => l.platform === p);
export const hasSite = (x: CodingPerson, p: CodingPlatform) => !!lineOf(x, p);

export const topicReadings = (x: CodingPerson, name: string, sites: CodingPlatform[]) => readings(onSites(sites, TOPIC_SITES), (p) => x.codingDetail?.[p]?.topics?.[name]);
export const levelReadings = (x: CodingPerson, name: string, sites: CodingPlatform[]) => readings(onSites(sites, LEVEL_SITES), (p) => x.codingDetail?.[p]?.levels?.[name]);
export const solvedReadings = (x: CodingPerson, sites: CodingPlatform[]) => readings(sites, (p) => lineOf(x, p)?.solved);
export const ratingReadings = (x: CodingPerson, sites: CodingPlatform[]) => readings(onSites(sites, RATING_SITES), (p) => lineOf(x, p)?.rating);

/** One filter that's on: its button text, its table column, and each student's number. */
export type CodingPart = {
  key: string;
  label: string;
  column: string;
  min: number;
  value: (x: CodingPerson) => number | null;
  cell: (v: number) => string;
  title: (x: CodingPerson) => string;
  without: (f: CodingFilterValue) => CodingFilterValue;
};

const int = (v: number) => v.toLocaleString('en-US');

export function codingParts(f: CodingFilterValue): CodingPart[] {
  const sites = f.sites ?? CODING_PLATFORMS;
  const part = (key: string, label: string, column: string, min: number, read: (x: CodingPerson) => Reading[], without: CodingPart['without']): CodingPart => ({
    key,
    label,
    column,
    min,
    value: (x) => read(x)[0]?.value ?? null,
    cell: int,
    title: (x) => read(x).map((r) => `${CODING_META[r.platform].name} ${int(r.value)}`).join(' · '),
    without,
  });
  const out = [
    ...f.scores.map((s) => {
      const p = s.name as CodingPlatform;
      const column = CODING_COLUMNS.find((c) => c.key === p)?.label ?? CODING_META[p].name;
      const read = (x: CodingPerson): Reading[] => {
        const value = codingValue(x.coding, p);
        return value == null ? [] : [{ platform: p, value }];
      };
      return part(`score:${p}`, `${column} ${int(s.min)}+`, column, s.min, read, (v) => ({ ...v, scores: v.scores.filter((y) => y.name !== s.name) }));
    }),
    ...f.topics.map((t) => part(`topic:${t.name}`, `${t.name} ${int(t.min)}+`, t.name, t.min, (x) => topicReadings(x, t.name, sites), (v) => ({ ...v, topics: v.topics.filter((y) => y.name !== t.name) }))),
    ...f.levels.map((l) => part(`level:${l.name}`, `${l.name} ${int(l.min)}+`, l.name, l.min, (x) => levelReadings(x, l.name, sites), (v) => ({ ...v, levels: v.levels.filter((y) => y.name !== l.name) }))),
  ];
  if (f.solved != null) out.push(part('solved', `Solved ${int(f.solved)}+`, 'Solved', f.solved, (x) => solvedReadings(x, sites), (v) => ({ ...v, solved: null })));
  if (f.rating != null) out.push(part('rating', `Rating ${int(f.rating)}+`, 'Rating', f.rating, (x) => ratingReadings(x, sites), (v) => ({ ...v, rating: null })));
  if (f.active != null) {
    out.push({
      key: 'active',
      label: `Active ${f.active}+ days`,
      column: 'Active days',
      min: f.active,
      value: (x) => x.coding?.activeDays30 ?? null,
      cell: (v) => `${v} / 30`,
      title: (x) => `Active on ${x.coding?.activeDays30 ?? 0} of the last 30 days, any site`,
      without: (v) => ({ ...v, active: null }),
    });
  }
  return out;
}

export function passesCoding(x: CodingPerson, f: CodingFilterValue, parts: CodingPart[], skip?: string) {
  if (f.sites && !f.sites.some((p) => hasSite(x, p))) return false;
  return parts.every((p) => p.key === skip || (p.value(x) ?? -1) >= p.min);
}

/** Where a student stands against the filters. */
export type Readiness = 'ready' | 'miss' | 'not';
export const READINESS_ORDER: Readiness[] = ['ready', 'miss', 'not'];
export const READINESS_LABEL: Record<Readiness, string> = { ready: 'Ready', miss: 'Just miss', not: 'Not yet' };
/** Just miss: this share or more of every number asked for. */
export const JUST_MISS_SHARE = 0.8;

export function readiness(x: CodingPerson, f: CodingFilterValue, parts: CodingPart[]): Readiness {
  if (passesCoding(x, f, parts)) return 'ready';
  if (f.sites && !f.sites.some((p) => hasSite(x, p))) return 'not';
  return parts.every((p) => (p.value(x) ?? -1) >= p.min * JUST_MISS_SHARE) ? 'miss' : 'not';
}

/** Nobody left: the one filter that brings back the most students when removed. */
export function filterToDrop(people: CodingPerson[], f: CodingFilterValue, parts: CodingPart[]) {
  let best: { part: CodingPart; students: number } | null = null;
  for (const part of parts) {
    const students = people.filter((x) => passesCoding(x, f, parts, part.key)).length;
    if (students > 0 && (!best || students > best.students)) best = { part, students };
  }
  return best;
}

/** How a set of numbers spreads: the middle one, the upper quarter, the top tenth, the highest. */
export function spread(values: number[]) {
  const v = [...values].sort((a, b) => a - b);
  const at = (p: number) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))] ?? 0;
  return { count: v.length, mid: at(0.5), high: at(0.75), top: at(0.9), max: v[v.length - 1] ?? 0 };
}
/** A round number at or below `v`, for suggested minimums. */
export const niceRound = (v: number) => (v < 20 ? Math.floor(v) : v < 100 ? Math.floor(v / 5) * 5 : v < 1000 ? Math.floor(v / 10) * 10 : Math.floor(v / 50) * 50);

// ── Problem types ──

const DATA_STRUCTURES = new Set(['Array', 'String', 'Hash Table', 'Linked List', 'Doubly-Linked List', 'Stack', 'Monotonic Stack', 'Queue', 'Monotonic Queue', 'Matrix', 'Tree', 'Binary Tree', 'Binary Search Tree', 'Graph', 'Heap', 'Trie', 'Segment Tree', 'Binary Indexed Tree', 'Union Find', 'Ordered Set', 'Suffix Array', 'Data Structures']);
const ALGORITHMS = new Set([
  'Sorting', 'Merge Sort', 'Counting Sort', 'Bucket Sort', 'Radix Sort', 'Two Pointers', 'Sliding Window', 'Prefix Sum', 'Binary Search', 'Ternary Search', 'Greedy', 'Dynamic Programming', 'Memoization', 'Backtracking', 'Recursion',
  'Divide and Conquer', 'Depth-First Search', 'Breadth-First Search', 'Topological Sort', 'Shortest Path', 'Minimum Spanning Tree', 'Bit Manipulation', 'Bitmask', 'Math', 'Number Theory', 'Combinatorics', 'Geometry', 'Game Theory',
  'Probability and Statistics', 'Brute Force', 'Constructive Algorithms', 'Implementation', 'Simulation', 'Enumeration', 'Counting', 'String Matching', 'Hash Function', 'Rolling Hash',
  'Sweep Line', 'Quickselect', 'Randomized', 'Graph Matchings', 'Flows', '2-SAT', 'FFT', 'Meet-In-The-Middle', 'Chinese Remainder Theorem', 'Expression Parsing', 'Schedules',
]);
export const TOPIC_GROUPS = ['Data structures', 'Algorithms', 'Other'] as const;
export const topicGroup = (t: string): (typeof TOPIC_GROUPS)[number] => (DATA_STRUCTURES.has(t) ? 'Data structures' : ALGORITHMS.has(t) ? 'Algorithms' : 'Other');

/** Shown beside the name. */
export const TOPIC_HINT: Record<string, string> = { 'Hash Table': 'also called hash map', 'Dynamic Programming': 'also called DP' };
/** Other names a type is searched by. */
const SEARCH_ALSO: Record<string, string> = {
  'Hash Table': 'hash map hashmap dictionary',
  'Dynamic Programming': 'dp',
  Heap: 'priority queue',
  'Linked List': 'linkedlist',
  'Depth-First Search': 'dfs',
  'Breadth-First Search': 'bfs',
  'Bit Manipulation': 'bitmask bits',
  Database: 'sql',
  'Union Find': 'dsu disjoint set',
};
export const topicMatches = (t: string, q: string) => `${t} ${SEARCH_ALSO[t] ?? ''}`.toLowerCase().includes(q);
