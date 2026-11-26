/**
 * Sample coding numbers for Placement → Coding platforms, so the page can be tried before students add their usernames.
 * Made up on the fly for students with no real profile: some have no username, some have solved nothing, many around
 * 40, a few in the hundreds. The same every time for the same student, and never stored, so the database, the daily
 * refresh and every other page stay as they are. Not in production; CODING_SAMPLE=0 turns it off in development.
 */
import { ACTIVITY_WEEKS, type CodingDetail, type CodingPulse, type CodingSummary } from './coding.js';
import { CODING_META, CODING_PLATFORMS, type CodingPlatform } from './codingPlatforms.js';

export const sampleCodingOn = process.env.NODE_ENV !== 'production' && process.env.CODING_SAMPLE !== '0';

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Share of a site's solved problems that carry each type. Types overlap, as they do on the sites. */
const LEETCODE_TOPICS: Array<[string, number]> = [['Array', 0.62], ['String', 0.3], ['Hash Table', 0.27], ['Math', 0.2], ['Sorting', 0.18], ['Two Pointers', 0.14], ['Dynamic Programming', 0.13], ['Greedy', 0.12], ['Binary Search', 0.12], ['Tree', 0.11], ['Linked List', 0.08], ['Stack', 0.08], ['Matrix', 0.07], ['Sliding Window', 0.07], ['Depth-First Search', 0.08], ['Breadth-First Search', 0.06], ['Bit Manipulation', 0.06], ['Graph', 0.05], ['Recursion', 0.05], ['Backtracking', 0.05], ['Heap', 0.05], ['Queue', 0.03]];
const CODEFORCES_TOPICS: Array<[string, number]> = [['Implementation', 0.34], ['Math', 0.3], ['Greedy', 0.3], ['Brute Force', 0.16], ['Dynamic Programming', 0.15], ['Constructive Algorithms', 0.14], ['Sorting', 0.12], ['String', 0.12], ['Number Theory', 0.1], ['Binary Search', 0.1], ['Graph', 0.08], ['Two Pointers', 0.08]];
const LANGUAGES = ['Python', 'Java', 'C++', 'JavaScript', 'C', 'SQL'];
const CODEFORCES_RANKS: Array<[number, string]> = [[1200, 'Newbie'], [1400, 'Pupil'], [1600, 'Specialist'], [1900, 'Expert'], [2100, 'Candidate master'], [Infinity, 'Master']];
const CODECHEF_STARS: Array<[number, string]> = [[1400, '1★'], [1600, '2★'], [1800, '3★'], [2000, '4★'], [2200, '5★'], [2500, '6★'], [Infinity, '7★']];
const CODEWARS_RANKS: Array<[number, string]> = [[10, '8 kyu'], [25, '7 kyu'], [60, '6 kyu'], [120, '5 kyu'], [250, '4 kyu'], [Infinity, '3 kyu']];
const labelFor = (bands: Array<[number, string]>, v: number) => bands.find(([below]) => v < below)?.[1] ?? null;

/** The same numbers every time for the same student. */
function randomFor(id: string) {
  let a = 2166136261;
  for (const ch of id) a = Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Computing students lean higher than the rest. */
const leanOf = (department: string) => (/computer|information|data|artificial|software/i.test(department) ? 1 : /electronics|electrical|communication/i.test(department) ? 0.6 : 0.3);

type Sample = { coding: CodingSummary; detail: CodingDetail | null; pulse: CodingPulse; skills: string[] };
const only = (list: Array<[string, number]>) => {
  const kept = list.filter(([, n]) => n > 0);
  return kept.length ? Object.fromEntries(kept) : null;
};

/** One student's made-up coding numbers; null = no username added. */
export function sampleCoding(userId: string, department: string, now: number): Sample | null {
  const r = randomFor(userId);
  const between = (a: number, b: number) => Math.round(a + r() * (b - a));
  const lean = leanOf(department);
  if (r() < 0.22 - lean * 0.12) return null;

  // Problems solved on their main site.
  const u = Math.max(0, r() - (1 - lean) * 0.25);
  const base = u < 0.12 ? 0 : u < 0.4 ? between(1, 29) : u < 0.66 ? between(30, 59) : u < 0.84 ? between(60, 119) : u < 0.95 ? between(120, 299) : between(300, 699);
  const skill = Math.min(1, Math.sqrt(base) / 22);

  const picked = new Set<CodingPlatform>();
  if (r() < 0.82) picked.add('leetcode');
  if (r() < 0.12 + lean * 0.2 + skill * 0.3) picked.add('codeforces');
  if (r() < 0.2) picked.add('codechef');
  if (r() < 0.32) picked.add('hackerrank');
  if (r() < 0.08) picked.add('codewars');
  if (r() < 0.42) picked.add('gfg');
  if (!picked.size) picked.add('leetcode');

  const handle = `sample_${userId.slice(-6)}`;
  const platforms: CodingSummary['platforms'] = [];
  const detail: CodingDetail = {};
  const topicsFrom = (table: Array<[string, number]>, solved: number) => only(table.map(([name, share]): [string, number] => [name, Math.min(solved, Math.round(solved * share * (0.55 + r() * 0.9)))]));
  for (const p of CODING_PLATFORMS) {
    if (!picked.has(p)) continue;
    const roll = r();
    const status = roll < 0.03 ? 'NOT_FOUND' : roll < 0.05 ? 'PENDING' : 'OK';
    const line = { platform: p, name: CODING_META[p].name, handle, status, solved: null as number | null, rating: null as number | null, ratingLabel: null as string | null, badges: null as number | null };
    platforms.push(line);
    if (status !== 'OK') continue;
    if (p === 'leetcode') {
      const solved = base;
      const hard = Math.round(solved * (0.01 + skill * 0.11));
      const medium = Math.min(solved - hard, Math.round(solved * (0.2 + skill * 0.28)));
      line.solved = solved;
      if (solved >= 30 && r() < 0.5) line.rating = between(1240, 1420) + Math.round(Math.sqrt(solved) * 32);
      detail.leetcode = { levels: only([['Easy', solved - medium - hard], ['Medium', medium], ['Hard', hard]]), topics: topicsFrom(LEETCODE_TOPICS, solved) };
    } else if (p === 'codeforces') {
      const solved = Math.round(base * (0.2 + r() * 0.5));
      const hard = Math.round(solved * (0.02 + skill * 0.18));
      const medium = Math.min(solved - hard, Math.round(solved * (0.2 + skill * 0.3)));
      const unrated = Math.min(solved - hard - medium, Math.round(solved * 0.03 * r()));
      line.solved = solved;
      if (base >= 15 && r() < 0.8) {
        line.rating = between(740, 920) + Math.round(Math.sqrt(base) * 48);
        line.ratingLabel = labelFor(CODEFORCES_RANKS, line.rating);
      }
      detail.codeforces = { levels: only([['Easy', solved - medium - hard - unrated], ['Medium', medium], ['Hard', hard], ['Not rated', unrated]]), topics: topicsFrom(CODEFORCES_TOPICS, solved) };
    } else if (p === 'codechef') {
      line.solved = Math.round(base * (0.2 + r() * 0.4));
      if (base > 0 && r() < 0.7) {
        line.rating = between(1000, 1140) + Math.round(Math.sqrt(base) * 42);
        line.ratingLabel = labelFor(CODECHEF_STARS, line.rating);
      }
    } else if (p === 'hackerrank') {
      line.solved = Math.round(base * (0.2 + r() * 0.6));
      line.badges = Math.min(14, Math.floor(base / 35) + between(0, 3));
    } else if (p === 'codewars') {
      line.solved = Math.round(base * (0.1 + r() * 0.4));
      line.rating = line.solved * 3 + between(0, 12);
      line.ratingLabel = labelFor(CODEWARS_RANKS, line.solved);
    } else {
      const solved = Math.round(base * (0.5 + r() * 0.7));
      const school = Math.round(solved * 0.04 * r());
      const basic = Math.round(solved * (0.08 + r() * 0.08));
      const hard = Math.round(solved * (0.02 + skill * 0.12));
      const medium = Math.min(solved - school - basic - hard, Math.round(solved * (0.25 + skill * 0.3)));
      line.solved = solved;
      line.rating = solved * 2 + between(0, 40);
      detail.gfg = { levels: only([['School', school], ['Basic', basic], ['Easy', solved - school - basic - medium - hard], ['Medium', medium], ['Hard', hard]]), topics: null };
    }
  }

  // Active days, today first: the more they've solved, the more regular they are, and some have gone quiet. CodeChef's
  // site doesn't share daily activity, so it never appears here.
  const read = platforms.filter((l) => l.status === 'OK');
  const tracked = read.map((l) => l.platform).filter((p) => p !== 'codechef');
  const habit = base ? Math.min(0.7, 0.04 + Math.sqrt(base) / 30) * (0.5 + r()) : 0;
  const quietFor = r() < 0.28 ? between(10, 56) : 0;
  const totalDays = ACTIVITY_WEEKS * 7;
  const onSite = new Map<CodingPlatform, number[]>(tracked.map((p) => [p, []]));
  const anySite = new Set<number>();
  let newest: { age: number; site: CodingPlatform } | null = null;
  if (tracked.length) {
    for (let age = quietFor; age < totalDays; age++) {
      if (r() >= habit) continue;
      const site = tracked[Math.floor(r() * tracked.length)]!;
      onSite.get(site)!.push(age);
      anySite.add(age);
      newest ??= { age, site };
    }
  }
  const pulse: CodingPulse = {};
  for (const [site, ages] of onSite) {
    const weeks = Array.from({ length: ACTIVITY_WEEKS }, () => 0);
    for (const age of ages) weeks[ACTIVITY_WEEKS - 1 - Math.floor(age / 7)]!++;
    pulse[site] = { weeks, days30: ages.filter((age) => age < 30).length };
  }

  // Solved something once, but not in the charted weeks.
  const lastAge = newest?.age ?? (base && read.length ? between(60, 240) : null);
  const lastSite = newest?.site ?? read[0]?.platform;
  const skills = read.length ? [...new Set(Array.from({ length: between(1, 3) }, () => LANGUAGES[Math.floor(r() * LANGUAGES.length)]!))] : [];
  if (read.length && base >= 50) skills.push('Data Structures and Algorithms');
  return {
    coding: {
      platforms,
      activeDays30: tracked.length ? [...anySite].filter((age) => age < 30).length : null,
      lastSolvedAt: lastAge == null ? null : new Date(now - lastAge * DAY - between(1, 9) * HOUR).toISOString(),
      lastSolvedOn: lastAge == null || !lastSite ? null : CODING_META[lastSite].name,
      updatedAt: read.length ? new Date(now - between(1, 20) * HOUR).toISOString() : null,
    },
    detail: Object.keys(detail).length ? detail : null,
    pulse,
    skills,
  };
}
