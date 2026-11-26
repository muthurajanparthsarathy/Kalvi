/**
 * Placement · coding analytics — types and helpers shared by the registration form (step 4 usernames), the staff
 * registration review card and the student's own card. Mirrors server modules/placement/coding.ts and codingPlatforms.ts.
 * Each platform is shown on its own: their numbers are in different units and are never added up.
 */
import { fmt } from './format';

export type CodingPlatform = 'leetcode' | 'codeforces' | 'codechef' | 'hackerrank' | 'codewars' | 'gfg';
export const CODING_PLATFORMS: CodingPlatform[] = ['leetcode', 'codeforces', 'codechef', 'hackerrank', 'codewars', 'gfg'];

/** Identity colours are the sites' own (GfG's a shade darker); text on them keeps 4.5:1. */
export const CODING_META: Record<CodingPlatform, { name: string; short: string; bg: string; fg: string; prefix: string }> = {
  leetcode: { name: 'LeetCode', short: 'LC', bg: '#FFA116', fg: '#17181B', prefix: 'leetcode.com/u/' },
  codeforces: { name: 'Codeforces', short: 'CF', bg: '#2563EB', fg: '#FFFFFF', prefix: 'codeforces.com/profile/' },
  codechef: { name: 'CodeChef', short: 'CC', bg: '#7B5E47', fg: '#FFFFFF', prefix: 'codechef.com/users/' },
  hackerrank: { name: 'HackerRank', short: 'HR', bg: '#00B8A3', fg: '#17181B', prefix: 'hackerrank.com/profile/' },
  codewars: { name: 'Codewars', short: 'CW', bg: '#B1361E', fg: '#FFFFFF', prefix: 'codewars.com/users/' },
  gfg: { name: 'GeeksforGeeks', short: 'GG', bg: '#237A3B', fg: '#FFFFFF', prefix: 'geeksforgeeks.org/user/' },
};

/**
 * Drive tests on a coding platform: which of its numbers counts, in the platform's own words (mirrors server
 * eligibility.ts). The first is the default. Codewars' rating is its honor, GfG's its coding score.
 */
export type CodingMetric = 'solved' | 'rating' | 'badges';
const METRIC_NAMES: Record<CodingPlatform, Partial<Record<CodingMetric, { label: string; short: string }>>> = {
  leetcode: { solved: { label: 'Problems solved', short: 'Problems' }, rating: { label: 'Contest rating', short: 'Rating' } },
  codeforces: { rating: { label: 'Contest rating', short: 'Rating' }, solved: { label: 'Problems solved', short: 'Problems' } },
  codechef: { rating: { label: 'Contest rating', short: 'Rating' }, solved: { label: 'Problems solved', short: 'Problems' } },
  hackerrank: { badges: { label: 'Badges', short: 'Badges' }, solved: { label: 'Challenges solved', short: 'Challenges' } },
  codewars: { solved: { label: 'Katas completed', short: 'Katas' }, rating: { label: 'Honor', short: 'Honor' } },
  gfg: { solved: { label: 'Problems solved', short: 'Problems' }, rating: { label: 'Coding score', short: 'Score' } },
};
export const PLATFORM_METRICS = Object.fromEntries(CODING_PLATFORMS.map((p) => [p, Object.keys(METRIC_NAMES[p]) as CodingMetric[]])) as Record<CodingPlatform, CodingMetric[]>;
/** "Katas completed" — the platform's name for the number. */
export const metricLabel = (p: CodingPlatform, m: CodingMetric) => METRIC_NAMES[p][m]?.label ?? m;
/** "Katas" — for a score field's placeholder. */
export const metricShort = (p: CodingPlatform, m: CodingMetric) => METRIC_NAMES[p][m]?.short ?? 'Score';
/** The coding platform a test names ("LeetCode", "leetcode"…), if any. */
export function platformOf(name: string): CodingPlatform | null {
  const n = name.trim().toLowerCase();
  return CODING_PLATFORMS.find((k) => k === n || CODING_META[k].name.toLowerCase() === n) ?? null;
}

/** The username from whatever was pasted: a bare username, @username, or the profile link. */
export function handleFromInput(input: string): string {
  const v = input.trim().replace(/^@/, '');
  const m = v.match(/(?:leetcode\.com\/(?:u\/)?|codeforces\.com\/profile\/|codechef\.com\/users\/|hackerrank\.com\/(?:profile\/)?|codewars\.com\/users\/|geeksforgeeks\.org\/(?:user|profile)\/)([A-Za-z0-9_.-]+)/i);
  return (m?.[1] ?? v).replace(/\/+$/, '');
}

/** Problems solved at one of the platform's own levels; `total` is how many the site has at that level (LeetCode). */
export type CodingLevel = { label: string; solved: number; total?: number; hint?: string };

export type CodingReport = {
  platform: CodingPlatform;
  username: string;
  displayName: string;
  avatar: string | null;
  profileUrl: string;
  solved: number | null;
  rating: number | null;
  maxRating: number | null;
  ratingLabel: string | null;
  badges: number | null;
  contests: number | null;
  lastSolvedAt: number | null;
  metrics: Array<{ key: string; label: string; value: string; sub?: string }>;
  activityKind: 'submissions' | 'solved' | null;
  activity: Array<{ day: string; count: number }>;
  /** Easy / medium / hard only — what reports carried before `levels`. */
  difficulty: { easy: number; medium: number; hard: number } | null;
  /** Solved at every level the platform uses, easiest first, zeros included; they add up to `solved`. */
  levels?: CodingLevel[] | null;
  topics: Array<{ name: string; solved: number }> | null;
  topicsLabel: string;
  recent: Array<{ title: string; url: string | null; difficulty: string | null; lang: string | null; when: number }>;
  contest: Array<{ label: string; rating: number; t: number }>;
  languages?: string[];
  /** difficulty: what the levels are (or why there's no split); contest: why there's no contest history. */
  notes?: { difficulty?: string; contest?: string };
  fetchedAt: number;
};

/**
 * Solved by the platform's own levels, easiest first. A report stored before levels were read has only easy / medium /
 * hard: exact for LeetCode, short of the unrated problems for Codeforces (added back as "Not rated"). GfG's merged its
 * five levels into three, so it shows none until the next refresh rather than wrong ones.
 */
export function levelsOf(r: CodingReport): CodingLevel[] | null {
  if (r.levels !== undefined) return r.levels;
  if (!r.solved || (r.platform !== 'leetcode' && r.platform !== 'codeforces')) return null;
  const d = r.difficulty ?? { easy: 0, medium: 0, hard: 0 };
  const list: CodingLevel[] = [
    { label: 'Easy', solved: d.easy },
    { label: 'Medium', solved: d.medium },
    { label: 'Hard', solved: d.hard },
  ];
  const rest = r.solved - d.easy - d.medium - d.hard;
  if (rest > 0) list.push({ label: r.platform === 'codeforces' ? 'Not rated' : 'No level', solved: rest });
  return list;
}

export type CodingPlatformView = {
  platform: CodingPlatform;
  name: string;
  handle: string;
  profileUrl: string;
  status: 'PENDING' | 'OK' | 'NOT_FOUND' | 'ERROR';
  statusText: string | null;
  fetchedAt: string | null;
  attemptedAt: string | null;
  gained30: number | null;
  report: CodingReport | null;
};

export type CodingView = {
  platforms: CodingPlatformView[];
  missing: Array<{ platform: CodingPlatform; name: string }>;
  summary: {
    connected: number;
    total: number;
    activeDays30: number | null;
    longestRun30: number | null;
    days30: Array<{ day: string; count: number }>;
    lastSolvedAt: string | null;
    lastSolvedOn: string | null;
    updatedAt: string | null;
  };
  /** Staff: "coding usernames checked" and whether this viewer may tick it. */
  checkedAt: string | null;
  checkedBy?: string | null;
  canCheck?: boolean;
};

export type HandleCheck = { found: true; displayName: string; summary: string } | { found: false | null; message: string };

/** One student's coding analytics in one line per platform — what lists carry (drawer, drive candidates, reports). */
export type CodingSummary = {
  platforms: Array<{ platform: CodingPlatform; name: string; handle: string; status: string; solved: number | null; rating: number | null; ratingLabel: string | null; badges: number | null }>;
  activeDays30: number | null;
  lastSolvedAt: string | null;
  lastSolvedOn: string | null;
  updatedAt: string | null;
};
type SummaryLine = CodingSummary['platforms'][number];
/** Solved at each level and per problem type, site by site (mirrors server coding.ts) — for the coding filters. */
export type CodingDetail = Partial<Record<CodingPlatform, { levels: Record<string, number> | null; topics: Record<string, number> | null }>>;

/** List columns — each shows ONE number in ONE unit (never a mix of platforms). */
export type CodingColumn = CodingPlatform | 'active';
export const CODING_COLUMNS: Array<{ key: CodingColumn; label: string; unit: string; metric?: CodingMetric }> = [
  { key: 'leetcode', label: 'LeetCode solved', unit: 'problems', metric: 'solved' },
  { key: 'codeforces', label: 'Codeforces rating', unit: 'rating', metric: 'rating' },
  { key: 'codechef', label: 'CodeChef rating', unit: 'rating', metric: 'rating' },
  { key: 'hackerrank', label: 'HackerRank badges', unit: 'badges', metric: 'badges' },
  { key: 'codewars', label: 'Codewars katas', unit: 'katas completed, with the rank', metric: 'solved' },
  { key: 'gfg', label: 'GeeksforGeeks solved', unit: 'problems', metric: 'solved' },
  { key: 'active', label: 'Active days (30)', unit: 'of the last 30' },
];

const lineOf = (s: CodingSummary | null | undefined, p: CodingPlatform) => s?.platforms.find((x) => x.platform === p);
const metricOfColumn = (k: CodingColumn) => CODING_COLUMNS.find((c) => c.key === k)?.metric ?? 'rating';
const numberOf = (l: SummaryLine, k: CodingColumn) => ({ solved: l.solved, rating: l.rating, badges: l.badges })[metricOfColumn(k)];

/** A column's number, for sorting and export (null = not added, not found, unrated). */
export function codingValue(s: CodingSummary | null | undefined, k: CodingColumn): number | null {
  if (k === 'active') return s?.activeDays30 ?? null;
  const l = lineOf(s, k);
  return l ? numberOf(l, k) : null;
}

/** What a list cell shows. `muted` = there's no number (not added, not found, waiting, unrated). */
export function codingCell(s: CodingSummary | null | undefined, k: CodingColumn): { text: string; muted: boolean; title: string } {
  const col = CODING_COLUMNS.find((c) => c.key === k)!;
  if (k === 'active') {
    const v = s?.activeDays30;
    return v == null ? { text: '—', muted: true, title: s ? 'These platforms don’t share daily activity' : 'No coding usernames added' } : { text: `${v} / 30`, muted: false, title: `Active on ${v} of the last 30 days, any platform` };
  }
  const l = lineOf(s, k);
  if (!l) return { text: 'Not added', muted: true, title: `No ${CODING_META[k].name} username` };
  if (l.status === 'NOT_FOUND') return { text: 'Not found', muted: true, title: `No ${CODING_META[k].name} profile named “${l.handle}”` };
  if (l.status === 'PENDING') return { text: 'Checking…', muted: true, title: 'Fetching the profile' };
  const v = numberOf(l, k);
  if (v == null) return { text: metricOfColumn(k) === 'rating' ? 'Unrated' : '—', muted: true, title: `@${l.handle} on ${CODING_META[k].name}` };
  // CodeChef's stars and Codewars' rank sit beside the number.
  const mark = (k === 'codechef' || k === 'codewars') && l.ratingLabel ? ` · ${l.ratingLabel}` : '';
  return { text: `${v.toLocaleString('en-US')}${mark}`, muted: false, title: `@${l.handle} — ${col.label.toLowerCase()}` };
}

/** One platform's headline in a compact row: its main number and a second, both in its own unit. */
export function summaryLine(l: SummaryLine): { main: string; sub: string } {
  if (l.status === 'NOT_FOUND') return { main: 'Not found', sub: `@${l.handle}` };
  if (l.status === 'PENDING') return { main: 'Checking…', sub: `@${l.handle}` };
  const n = (v: number | null) => (v == null ? '—' : v.toLocaleString('en-US'));
  if (l.platform === 'hackerrank') return { main: `${n(l.badges)} badge${l.badges === 1 ? '' : 's'}`, sub: l.solved != null ? `${n(l.solved)} solved` : `@${l.handle}` };
  if (l.platform === 'leetcode') return { main: `${n(l.solved)} solved`, sub: l.rating ? `rating ${n(l.rating)}` : 'no contests' };
  // Codewars: the rank (kyu / dan) first, then katas and honor. GfG: problems solved, then the coding score.
  if (l.platform === 'codewars') return { main: l.ratingLabel ?? 'Unranked', sub: `${n(l.solved)} katas · honor ${n(l.rating)}` };
  if (l.platform === 'gfg') return { main: `${n(l.solved)} solved`, sub: l.rating != null ? `score ${n(l.rating)}` : `@${l.handle}` };
  // Rating first; CodeChef's short star mark stays beside it, Codeforces' rank name goes on the second line.
  if (l.platform === 'codechef') return { main: l.rating ? `${n(l.rating)}${l.ratingLabel ? ` · ${l.ratingLabel}` : ''}` : 'Unrated', sub: l.solved != null ? `${n(l.solved)} solved` : `@${l.handle}` };
  return { main: l.rating ? n(l.rating) : 'Unrated', sub: l.ratingLabel ?? (l.solved != null ? `${n(l.solved)} solved` : `@${l.handle}`) };
}

/** The platform's one headline number, in its own unit — for tabs and compact rows. */
export function headline(p: CodingPlatformView): string {
  const r = p.report;
  if (!r) return p.status === 'NOT_FOUND' ? 'Not found' : p.status === 'PENDING' ? 'Checking…' : 'Not read yet';
  const n = (v: number | null) => (v ?? 0).toLocaleString('en-US');
  if (r.platform === 'hackerrank') return `${r.badges ?? 0} badge${r.badges === 1 ? '' : 's'}`;
  if (r.platform === 'codewars') return `${r.ratingLabel ?? 'Unranked'} · ${n(r.solved)} katas`;
  if (r.platform === 'gfg') return `${n(r.solved)} solved · score ${n(r.rating)}`;
  if (r.platform === 'codeforces' || r.platform === 'codechef') return r.rating ? `${r.rating.toLocaleString('en-US')}${r.ratingLabel ? ` · ${r.ratingLabel}` : ''}` : `${n(r.solved)} solved`;
  return `${n(r.solved)} solved`;
}

const DAY = 86_400_000;
/** "Today", "Yesterday", "3 days ago", or a date. */
export function relDay(at: string | number | null | undefined, now = Date.now()): string {
  if (at == null) return '—';
  const t = typeof at === 'number' ? at : Date.parse(at);
  const today = new Date(now).setHours(0, 0, 0, 0);
  const d = Math.round((today - new Date(t).setHours(0, 0, 0, 0)) / DAY);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return fmt.date(new Date(t));
}

/** Daily activity → the last `weeks` weeks (oldest first), each ending on a day `7k` days before today. */
export function weekly(activity: Array<{ day: string; count: number }>, weeks = 12, now = Date.now()) {
  const dayIso = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ms));
  const out = Array.from({ length: weeks }, (_, i) => {
    const end = now - (weeks - 1 - i) * 7 * DAY;
    return { from: dayIso(end - 6 * DAY), to: dayIso(end), count: 0 };
  });
  for (const a of activity) {
    const w = out.find((x) => a.day >= x.from && a.day <= x.to);
    if (w) w.count += a.count;
  }
  return out;
}
