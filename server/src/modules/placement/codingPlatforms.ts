/**
 * Coding platforms — read-only fetchers of a student's PUBLIC profile on LeetCode, Codeforces, CodeChef, HackerRank,
 * Codewars and GeeksforGeeks, each normalised into one report shape (ported from the LMS Coding Analytics proxies and
 * adapters). Nothing here needs a key or the student's password: a handle is a public username.
 *
 * Sources:
 *   leetcode   leetcode.com/graphql (public profile queries)
 *   codeforces the official API (user.info, user.rating, user.status) — asks for at most one call every two seconds
 *   codechef   the public profile page (the community API is paid) — profile numbers and rating history only
 *   hackerrank /rest/hackers/:u/badges, /scores_elo, /recent_challenges
 *   codewars   the official API v1 (users/:u, users/:u/code-challenges/completed)
 *   gfg        authapi user-profile-info (score, solved, streaks) + practiceapi submissions (solved list, yearly heatmap)
 *
 * Every call has a timeout and goes through a per-site pace, so a refresh of many students stays polite.
 */

export const CODING_PLATFORMS = ['leetcode', 'codeforces', 'codechef', 'hackerrank', 'codewars', 'gfg'] as const;
export type CodingPlatform = (typeof CODING_PLATFORMS)[number];

export const CODING_META: Record<CodingPlatform, { name: string; profileUrl: (u: string) => string }> = {
  leetcode: { name: 'LeetCode', profileUrl: (u) => `https://leetcode.com/u/${encodeURIComponent(u)}/` },
  codeforces: { name: 'Codeforces', profileUrl: (u) => `https://codeforces.com/profile/${encodeURIComponent(u)}` },
  codechef: { name: 'CodeChef', profileUrl: (u) => `https://www.codechef.com/users/${encodeURIComponent(u)}` },
  hackerrank: { name: 'HackerRank', profileUrl: (u) => `https://www.hackerrank.com/profile/${encodeURIComponent(u)}` },
  codewars: { name: 'Codewars', profileUrl: (u) => `https://www.codewars.com/users/${encodeURIComponent(u)}` },
  gfg: { name: 'GeeksforGeeks', profileUrl: (u) => `https://www.geeksforgeeks.org/user/${encodeURIComponent(u)}/` },
};

/** A platform key we support (rows written by older code may carry one we've dropped). */
export const isCodingPlatform = (p: string): p is CodingPlatform => (CODING_PLATFORMS as readonly string[]).includes(p);

/** A username as the sites allow it — letters, digits, dot, underscore, dash. */
export const HANDLE_RE = /^[A-Za-z0-9_.-]{1,40}$/;

export type Metric = { key: string; label: string; value: string; sub?: string };
/** Problems solved at one of the platform's own levels; `total` is how many the site has at that level (LeetCode). */
export type Level = { label: string; solved: number; total?: number; hint?: string };
export type CodingReport = {
  platform: CodingPlatform;
  username: string;
  displayName: string;
  avatar: string | null;
  profileUrl: string;
  /** Headline numbers, each in the platform's own unit (never added across platforms). */
  solved: number | null;
  rating: number | null;
  maxRating: number | null;
  /** Codeforces rank (Pupil…), CodeChef stars (3★) or Codewars rank (4 kyu). Codewars' `rating` is its honor, GfG's its coding score. */
  ratingLabel: string | null;
  badges: number | null;
  contests: number | null;
  /** Epoch ms of the latest accepted solution the platform shows. */
  lastSolvedAt: number | null;
  metrics: Metric[];
  /** What a day's activity count is: LeetCode counts submissions, the others accepted solutions. */
  activityKind: 'submissions' | 'solved' | null;
  /** Days with activity in the last year (YYYY-MM-DD in the app time zone). */
  activity: Array<{ day: string; count: number }>;
  /** Easy / medium / hard only — kept for readers on older code; `levels` is the full split. */
  difficulty: { easy: number; medium: number; hard: number } | null;
  /**
   * Solved at every level the platform itself uses, easiest first, zeros included (GfG: School, Basic, Easy, Medium,
   * Hard). They add up to `solved`: a last "No level" / "Not rated" entry holds any the site doesn't place. Null where
   * the profile shows no split — `notes.difficulty` then says why.
   */
  levels?: Level[] | null;
  topics: Array<{ name: string; solved: number }> | null;
  topicsLabel: string;
  recent: Array<{ title: string; url: string | null; difficulty: string | null; lang: string | null; when: number }>;
  contest: Array<{ label: string; rating: number; t: number }>;
  /** Languages the profile shows the student using (Codewars' ranked languages, GfG's solutions) — for Skill gap. */
  languages?: string[];
  /** difficulty: what the levels are (or why there's no split); contest: why there's no contest history. */
  notes?: { difficulty?: string; contest?: string };
  fetchedAt: number;
};

/** The platform answered, and there is no public profile with that username. */
export class HandleNotFound extends Error {}

// ───────────────────────────── HTTP ─────────────────────────────

const UA = 'Mozilla/5.0 (compatible; KalviPlacement/1.0; +public-profile-stats)';
const TIMEOUT_MS = 20_000;
/** Minimum gap between two calls to the same site. */
const GAP_MS: Record<string, number> = { leetcode: 500, codeforces: 2100, codechef: 1000, hackerrank: 600, codewars: 800, gfg: 700 };
const nextAt = new Map<string, number>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function paced(site: string) {
  const now = Date.now();
  const at = Math.max(now, nextAt.get(site) ?? 0);
  nextAt.set(site, at + (GAP_MS[site] ?? 500));
  if (at > now) await sleep(at - now);
}

type Got = { status: number; url: string; json: any; text: string };

async function get(site: string, url: string, init: RequestInit = {}): Promise<Got> {
  await paced(site);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json, text/html;q=0.9, */*;q=0.8', ...(init.headers ?? {}) }, signal: ctrl.signal, redirect: 'follow' });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* HTML or empty */
    }
    return { status: res.status, url: res.url, json, text };
  } catch (e) {
    throw new Error(ctrl.signal.aborted ? `${site} did not answer in time` : `${site} could not be reached`, { cause: e });
  } finally {
    clearTimeout(t);
  }
}

// ───────────────────────────── Helpers ─────────────────────────────

const TZ = process.env.APP_TIMEZONE_DEFAULT || 'Asia/Kolkata';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayKey = (ms: number) => dayFmt.format(new Date(ms));
const nf = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : Math.round(v).toLocaleString('en-US'));
const YEAR_MS = 366 * 86_400_000;

/** Daily counts (one entry per active day, last year only, oldest first). */
function daily(times: number[]): CodingReport['activity'] {
  const since = Date.now() - YEAR_MS;
  const m = new Map<string, number>();
  for (const t of times) if (t >= since) m.set(dayKey(t), (m.get(dayKey(t)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, count]) => ({ day, count }));
}

const topN = (m: Map<string, number>, n = 10) =>
  [...m.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, solved]) => ({ name, solved }));

const capitalise = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** "Easy 72 · Medium 1 · Hard 1" — each count with its level. */
const levelLine = (levels: Level[]) => levels.map((l) => `${l.label} ${nf(l.solved)}`).join(' · ');

/** The levels, plus an entry for what the site counts in `solved` but places in none of them. */
function withRest(levels: Level[], solved: number | null, label: string, hint: string): Level[] {
  const placed = levels.reduce((a, l) => a + l.solved, 0);
  return solved != null && solved > placed ? [...levels, { label, solved: solved - placed, hint }] : levels;
}

/** "GNU C++17" → "C++", "Python 3" / "PyPy 3-64" / "python3" → "Python", "mysql" → "SQL"… (null when it isn't a language we know). */
export function languageOf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (/c\+\+|cpp|g\+\+/.test(s)) return 'C++';
  if (/c#|csharp/.test(s)) return 'C#';
  if (/typescript/.test(s)) return 'TypeScript';
  if (/javascript|node\.?js/.test(s)) return 'JavaScript';
  if (/kotlin/.test(s)) return 'Kotlin';
  if (/java/.test(s)) return 'Java';
  if (/python|pypy/.test(s)) return 'Python';
  if (/golang|^go(\s|\d|$|\()/.test(s)) return 'Go';
  if (/rust/.test(s)) return 'Rust';
  if (/ruby/.test(s)) return 'Ruby';
  if (/swift/.test(s)) return 'Swift';
  if (/scala/.test(s)) return 'Scala';
  if (/php/.test(s)) return 'PHP';
  if (/sql/.test(s)) return 'SQL';
  if (/^(gnu )?c(\s|\d|$|\()/.test(s)) return 'C';
  return null;
}

function base(platform: CodingPlatform, username: string): Pick<CodingReport, 'platform' | 'username' | 'profileUrl' | 'fetchedAt'> {
  return { platform, username, profileUrl: CODING_META[platform].profileUrl(username), fetchedAt: Date.now() };
}

// ───────────────────────────── LeetCode ─────────────────────────────

const LC_QUERY = `
query userReport($username: String!) {
  allQuestionsCount { difficulty count }
  matchedUser(username: $username) {
    username
    profile { realName userAvatar ranking }
    submitStats: submitStatsGlobal {
      acSubmissionNum { difficulty count submissions }
      totalSubmissionNum { difficulty count submissions }
    }
    tagProblemCounts {
      advanced { tagName problemsSolved }
      intermediate { tagName problemsSolved }
      fundamental { tagName problemsSolved }
    }
    userCalendar { submissionCalendar streak totalActiveDays }
  }
  userContestRanking(username: $username) { attendedContestsCount rating topPercentage }
  userContestRankingHistory(username: $username) { attended rating contest { title startTime } }
  recentAcSubmissionList(username: $username, limit: 15) { title titleSlug timestamp lang }
}`;

async function leetcode(username: string): Promise<CodingReport> {
  const r = await get('leetcode', 'https://leetcode.com/graphql/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `https://leetcode.com/u/${username}/`, Origin: 'https://leetcode.com' },
    body: JSON.stringify({ query: LC_QUERY, variables: { username } }),
  });
  const d = r.json?.data;
  if (!d) throw new Error(`LeetCode answered ${r.status}`);
  if (!d.matchedUser) throw new HandleNotFound(`No LeetCode profile named “${username}”`);
  const mu = d.matchedUser;
  const of = (arr: any[] | undefined, diff: string) => (arr ?? []).find((x) => x.difficulty === diff) ?? { count: 0, submissions: 0 };
  const ac = (diff: string) => of(mu.submitStats?.acSubmissionNum, diff);
  const tot = (diff: string) => of(mu.submitStats?.totalSubmissionNum, diff);
  const totalSubs = Number(tot('All').submissions) || 0;
  const acSubs = Number(ac('All').submissions) || 0;

  let activity: CodingReport['activity'] = [];
  try {
    let cal = mu.userCalendar?.submissionCalendar;
    if (typeof cal === 'string') cal = JSON.parse(cal);
    const since = Date.now() - YEAR_MS;
    activity = Object.entries((cal ?? {}) as Record<string, number>)
      .map(([sec, count]) => ({ t: Number(sec) * 1000, count: Number(count) || 0 }))
      .filter((x) => x.t >= since && x.count > 0)
      .map((x) => ({ day: dayKey(x.t), count: x.count }))
      .sort((a, b) => a.day.localeCompare(b.day));
  } catch {
    activity = [];
  }

  const tags = new Map<string, number>();
  for (const level of ['fundamental', 'intermediate', 'advanced'] as const) for (const t of mu.tagProblemCounts?.[level] ?? []) tags.set(t.tagName, Number(t.problemsSolved) || 0);

  const recent = (d.recentAcSubmissionList ?? []).map((s: any) => ({ title: String(s.title), url: `https://leetcode.com/problems/${s.titleSlug}/`, difficulty: null, lang: s.lang ?? null, when: Number(s.timestamp) * 1000 }));
  const history = (d.userContestRankingHistory ?? [])
    .filter((h: any) => h.attended)
    .map((h: any) => ({ label: String(h.contest?.title ?? 'Contest'), rating: Math.round(Number(h.rating) || 0), t: Number(h.contest?.startTime) * 1000 || 0 }));
  const cr = d.userContestRanking;
  const rating = cr?.rating ? Math.round(cr.rating) : null;
  // "top 0.9%" — never "top 0%" for the very best.
  const top = cr?.topPercentage ? `top ${Math.max(0.1, Math.round(cr.topPercentage * 10) / 10)}%` : null;
  const solved = Number(ac('All').count) || 0;
  const easy = Number(ac('Easy').count) || 0;
  const medium = Number(ac('Medium').count) || 0;
  const hard = Number(ac('Hard').count) || 0;
  const onSite = (diff: string) => Number((d.allQuestionsCount ?? []).find((x: any) => x.difficulty === diff)?.count) || undefined;
  const allQ = onSite('All') ?? 0;
  const levels = withRest(
    [
      { label: 'Easy', solved: easy, total: onSite('Easy') },
      { label: 'Medium', solved: medium, total: onSite('Medium') },
      { label: 'Hard', solved: hard, total: onSite('Hard') },
    ],
    solved,
    'No level',
    'no level on LeetCode',
  );
  return {
    ...base('leetcode', username),
    displayName: mu.profile?.realName || username,
    avatar: mu.profile?.userAvatar || null,
    solved,
    rating,
    maxRating: history.length ? Math.max(...history.map((h: { rating: number }) => h.rating)) : rating,
    ratingLabel: top,
    badges: null,
    contests: cr?.attendedContestsCount ?? history.length,
    lastSolvedAt: recent.length ? Math.max(...recent.map((x: { when: number }) => x.when)) : null,
    metrics: [
      { key: 'solved', label: 'Problems solved', value: nf(solved), sub: allQ ? `of ${nf(allQ)} on the site` : undefined },
      { key: 'rating', label: 'Contest rating', value: rating ? nf(rating) : '—', sub: cr?.attendedContestsCount ? `${cr.attendedContestsCount} contests${top ? ` · ${top}` : ''}` : 'no contests yet' },
      { key: 'ranking', label: 'Global ranking', value: mu.profile?.ranking ? `#${nf(mu.profile.ranking)}` : '—' },
      { key: 'acceptance', label: 'Acceptance rate', value: totalSubs ? `${Math.round((acSubs / totalSubs) * 1000) / 10}%` : '—', sub: totalSubs ? `${nf(acSubs)} of ${nf(totalSubs)} submissions` : undefined },
      { key: 'active', label: 'Active days (1 year)', value: nf(mu.userCalendar?.totalActiveDays ?? null), sub: mu.userCalendar?.streak ? `longest streak ${mu.userCalendar.streak} days` : undefined },
      { key: 'split', label: 'Solved by difficulty', value: levelLine(levels) },
    ],
    activityKind: 'submissions',
    activity,
    difficulty: { easy, medium, hard },
    levels,
    topics: tags.size ? topN(tags, Infinity) : null,
    topicsLabel: 'Most-solved topics',
    recent: recent.slice(0, 10),
    contest: history.slice(-60),
    notes: { difficulty: 'LeetCode’s own three levels. “of” is how many problems LeetCode has at that level.' },
  };
}

// ───────────────────────────── Codeforces ─────────────────────────────

const cfDifficulty = (r?: number) => (r == null ? null : r < 1200 ? 'Easy' : r < 1800 ? 'Medium' : 'Hard');

async function codeforces(handle: string): Promise<CodingReport> {
  const call = async (method: string, q: string) => {
    const r = await get('codeforces', `https://codeforces.com/api/${method}?${q}`);
    if (r.json?.status === 'OK') return r.json.result;
    const comment = String(r.json?.comment ?? '');
    if (/not found/i.test(comment)) throw new HandleNotFound(`No Codeforces profile named “${handle}”`);
    throw new Error(`Codeforces answered ${r.status}${comment ? `: ${comment}` : ''}`);
  };
  const h = encodeURIComponent(handle);
  const info = (await call('user.info', `handles=${h}`))?.[0] ?? {};
  const rating: any[] = await call('user.rating', `handle=${h}`);
  const status: any[] = await call('user.status', `handle=${h}&from=1&count=3000`);
  const ok = status.filter((s) => s.verdict === 'OK');
  const solvedMap = new Map<string, any>();
  for (const s of ok) {
    const k = `${s.problem.contestId}-${s.problem.index}`;
    if (!solvedMap.has(k)) solvedMap.set(k, s);
  }
  const tags = new Map<string, number>();
  const diff = { easy: 0, medium: 0, hard: 0 };
  let unrated = 0;
  for (const s of solvedMap.values()) {
    for (const t of s.problem.tags ?? []) tags.set(t, (tags.get(t) ?? 0) + 1);
    const d = cfDifficulty(s.problem.rating);
    if (d === 'Easy') diff.easy++;
    else if (d === 'Medium') diff.medium++;
    else if (d === 'Hard') diff.hard++;
    else unrated++;
  }
  // Codeforces rates problems (800–3500) rather than naming a level; these group the ratings, as in Recently solved.
  const levels: Level[] = [
    { label: 'Easy', solved: diff.easy, hint: 'rated below 1200' },
    { label: 'Medium', solved: diff.medium, hint: 'rated 1200–1799' },
    { label: 'Hard', solved: diff.hard, hint: 'rated 1800 and up' },
    ...(unrated ? [{ label: 'Not rated', solved: unrated, hint: 'no rating yet' }] : []),
  ];
  const title = (s: any) => `${s.problem.contestId ?? ''}${s.problem.index ?? ''} · ${s.problem.name}`;
  const url = (s: any) => (s.problem.contestId ? `https://codeforces.com/contest/${s.problem.contestId}/problem/${s.problem.index}` : null);
  const history = rating.map((c) => ({ label: String(c.contestName), rating: Number(c.newRating) || 0, t: Number(c.ratingUpdateTimeSeconds) * 1000 }));
  const bestRank = rating.reduce((m: number | null, c) => (m == null || c.rank < m ? c.rank : m), null);
  return {
    ...base('codeforces', handle),
    displayName: [info.firstName, info.lastName].filter(Boolean).join(' ') || handle,
    avatar: info.titlePhoto || null,
    solved: solvedMap.size,
    rating: info.rating ?? null,
    maxRating: info.maxRating ?? null,
    ratingLabel: info.rank ? capitalise(info.rank) : null,
    badges: null,
    contests: history.length,
    lastSolvedAt: ok.length ? Math.max(...ok.map((s) => s.creationTimeSeconds * 1000)) : null,
    metrics: [
      { key: 'solved', label: 'Problems solved', value: nf(solvedMap.size) },
      { key: 'rating', label: 'Current rating', value: info.rating ? nf(info.rating) : 'Unrated', sub: info.rank ? capitalise(info.rank) : undefined },
      { key: 'max', label: 'Highest rating', value: info.maxRating ? nf(info.maxRating) : '—', sub: info.maxRank ? capitalise(info.maxRank) : undefined },
      { key: 'contests', label: 'Contests', value: nf(history.length), sub: bestRank ? `best rank ${nf(bestRank)}` : undefined },
      { key: 'accepted', label: 'Accepted submissions', value: nf(ok.length), sub: `of ${nf(status.length)} total` },
      { key: 'contribution', label: 'Contribution', value: String(info.contribution ?? 0) },
    ],
    activityKind: 'solved',
    activity: daily(ok.map((s) => s.creationTimeSeconds * 1000)),
    difficulty: diff.easy + diff.medium + diff.hard ? diff : null,
    levels: solvedMap.size ? levels : null,
    topics: tags.size ? topN(tags, Infinity) : null,
    topicsLabel: 'Most-solved tags',
    recent: ok.slice(0, 10).map((s) => ({ title: title(s), url: url(s), difficulty: cfDifficulty(s.problem.rating), lang: s.programmingLanguage ?? null, when: s.creationTimeSeconds * 1000 })),
    contest: history.slice(-60),
    notes: { difficulty: 'Codeforces gives each problem a rating (800–3500), not a level name — these levels group the ratings.' },
  };
}

// ───────────────────────────── CodeChef ─────────────────────────────

async function codechef(username: string): Promise<CodingReport> {
  const r = await get('codechef', `https://www.codechef.com/users/${encodeURIComponent(username)}`, { headers: { Accept: 'text/html' } });
  if (r.status === 404 || (r.status === 200 && !/\/users\//i.test(r.url))) throw new HandleNotFound(`No CodeChef profile named “${username}”`);
  if (r.status !== 200 || !r.text) throw new Error(`CodeChef answered ${r.status}`);
  const html = r.text;
  const grab = (re: RegExp) => html.match(re)?.[1] ?? null;
  const num = (v: string | null) => (v == null ? null : Number(v.replace(/,/g, '')) || null);
  const rating = num(grab(/class="rating-number"[^>]*>\s*([\d,]+)/));
  const highest = num(grab(/Highest Rating\s*([\d,]+)/i));
  // Stars follow the rating (CodeChef's bands) when the page's star markup can't be read.
  const band = (v: number | null) => (v == null ? null : v >= 2500 ? 7 : v >= 2200 ? 6 : v >= 2000 ? 5 : v >= 1800 ? 4 : v >= 1600 ? 3 : v >= 1400 ? 2 : 1);
  const stars = grab(/class="rating"[^>]*>\s*(\d)\s*★/) ?? grab(/(\d)★/) ?? (rating != null ? String(band(rating)) : null);
  const name = (grab(/<h1[^>]*class="h2-style"[^>]*>\s*([^<]+)/) ?? username).trim();
  const globalRank = num(grab(/Global Rank[\s\S]{0,200}?<strong>\s*([\d,]+)/i));
  const countryRank = num(grab(/Country Rank[\s\S]{0,200}?<strong>\s*([\d,]+)/i));
  const solved = num(grab(/Total Problems Solved:\s*([\d,]+)/i) ?? grab(/Fully Solved[^0-9]*([\d,]+)/i));
  let raw: any[] = [];
  const rh = html.match(/all_rating\s*=\s*(\[[\s\S]*?\]);/);
  if (rh) {
    try {
      raw = JSON.parse(rh[1]!);
    } catch {
      raw = [];
    }
  }
  if (rating == null && solved == null && !raw.length) throw new HandleNotFound(`Couldn’t read the CodeChef profile “${username}” — it may be private or not exist`);
  const history = raw
    .map((h) => ({ label: String(h.name || h.code || 'Contest'), rating: Number(h.rating) || 0, t: Date.UTC(Number(h.getyear) || 1970, (Number(h.getmonth) || 1) - 1, Number(h.getday) || 1) }))
    .sort((a, b) => a.t - b.t);
  const starLabel = stars ? `${stars}★` : null;
  return {
    ...base('codechef', username),
    displayName: name,
    avatar: null,
    solved,
    rating,
    maxRating: highest ?? (history.length ? Math.max(...history.map((h) => h.rating)) : null),
    ratingLabel: starLabel,
    badges: null,
    contests: history.length,
    lastSolvedAt: null,
    metrics: [
      { key: 'solved', label: 'Problems solved', value: nf(solved) },
      { key: 'rating', label: 'Current rating', value: rating ? nf(rating) : 'Unrated', sub: starLabel ?? undefined },
      { key: 'max', label: 'Highest rating', value: nf(highest) },
      { key: 'contests', label: 'Contests', value: nf(history.length) },
      { key: 'grank', label: 'Global rank', value: globalRank ? `#${nf(globalRank)}` : '—' },
      { key: 'crank', label: 'Country rank', value: countryRank ? `#${nf(countryRank)}` : '—' },
    ],
    activityKind: null,
    activity: [],
    difficulty: null,
    levels: null,
    topics: null,
    topicsLabel: 'Topics',
    recent: [],
    contest: history.slice(-60),
    notes: { difficulty: 'CodeChef’s public profile shows how many problems were solved, not how hard they were.' },
  };
}

// ───────────────────────────── HackerRank ─────────────────────────────

async function hackerrank(username: string): Promise<CodingReport> {
  const u = encodeURIComponent(username);
  const badges = await get('hackerrank', `https://www.hackerrank.com/rest/hackers/${u}/badges`);
  const scores = await get('hackerrank', `https://www.hackerrank.com/rest/hackers/${u}/scores_elo`);
  if (badges.status !== 200 && scores.status !== 200) {
    if (badges.status === 400 || badges.status === 404) throw new HandleNotFound(`No HackerRank profile named “${username}”`);
    throw new Error(`HackerRank answered ${badges.status}`);
  }
  const recentRes = await get('hackerrank', `https://www.hackerrank.com/rest/hackers/${u}/recent_challenges?limit=50`);
  const bs: any[] = badges.json?.models ?? [];
  const ss: any[] = Array.isArray(scores.json) ? scores.json : (scores.json?.models ?? []);
  const rc: any[] = recentRes.json?.models ?? [];
  const totalStars = bs.reduce((s, b) => s + (Number(b.stars) || 0), 0);
  const totalSolved = bs.reduce((s, b) => s + (Number(b.solved) || 0), 0);
  const practice = ss.reduce((s, x) => s + (Number(x.practice?.score) || 0), 0);
  const top = [...bs].sort((a, b) => (Number(b.stars) || 0) - (Number(a.stars) || 0))[0];
  const times = rc.map((c) => Date.parse(c.created_at)).filter((t) => Number.isFinite(t));
  const topics = new Map<string, number>();
  for (const b of bs) topics.set(String(b.badge_name || b.badge_type || 'Badge'), Number(b.solved) || 0);
  return {
    ...base('hackerrank', username),
    displayName: username,
    avatar: null,
    solved: totalSolved,
    rating: null,
    maxRating: null,
    ratingLabel: null,
    badges: bs.length,
    contests: null,
    lastSolvedAt: times.length ? Math.max(...times) : null,
    metrics: [
      { key: 'solved', label: 'Challenges solved', value: nf(totalSolved) },
      { key: 'badges', label: 'Badges', value: nf(bs.length), sub: `${nf(totalStars)} stars in all` },
      { key: 'top', label: 'Top badge', value: top ? String(top.badge_name || top.badge_type) : '—', sub: top ? `${top.stars ?? 0}★` : undefined },
      { key: 'score', label: 'Practice score', value: nf(practice) },
      { key: 'tracks', label: 'Skill tracks', value: nf(ss.length) },
      { key: 'recent', label: 'Solved recently', value: nf(rc.length), sub: 'latest 50 shown by HackerRank' },
    ],
    activityKind: 'solved',
    activity: daily(times),
    difficulty: null,
    levels: null,
    topics: topics.size ? topN(topics) : null,
    topicsLabel: 'Badge tracks',
    recent: rc.slice(0, 10).map((c) => ({ title: String(c.name), url: c.url ? `https://www.hackerrank.com${c.url}` : null, difficulty: null, lang: null, when: Date.parse(c.created_at) || 0 })),
    contest: [],
    notes: { difficulty: 'HackerRank’s public profile doesn’t split solved challenges by difficulty — the badge tracks below show where they were solved.' },
  };
}

// ───────────────────────────── Codewars ─────────────────────────────

/** Codewars language ids whose names don't read from the id ("fsharp" → F#); others go through languageOf, then capitalise. */
const CW_LANG: Record<string, string> = {
  fsharp: 'F#',
  coffeescript: 'CoffeeScript',
  objc: 'Objective-C',
  nasm: 'NASM',
  bf: 'BF',
  vb: 'VB.NET',
  ocaml: 'OCaml',
  commonlisp: 'Common Lisp',
  powershell: 'PowerShell',
  purescript: 'PureScript',
  lambdacalc: 'Lambda Calculus',
  cobol: 'COBOL',
  sql: 'SQL',
  php: 'PHP',
  cpp: 'C++',
  csharp: 'C#',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
};
const cwLang = (id: unknown) => (typeof id === 'string' && id ? (CW_LANG[id] ?? languageOf(id) ?? capitalise(id)) : null);
/** Completed-kata pages read per fetch (200 each, newest first) — enough for a year of steady practice. */
const CW_PAGES = 3;

async function codewars(username: string): Promise<CodingReport> {
  const u = encodeURIComponent(username);
  const r = await get('codewars', `https://www.codewars.com/api/v1/users/${u}`);
  if (r.status === 404) throw new HandleNotFound(`No Codewars profile named “${username}”`);
  const d = r.json;
  if (r.status !== 200 || !d?.username) throw new Error(`Codewars answered ${r.status}`);

  // Completed katas, newest first: read pages until the last year is covered (at most CW_PAGES).
  const since = Date.now() - YEAR_MS;
  const done: Array<{ id: string; name: string; completedAt: string; completedLanguages?: string[] }> = [];
  let capped = false;
  for (let page = 0; page < CW_PAGES; page++) {
    const c = await get('codewars', `https://www.codewars.com/api/v1/users/${u}/code-challenges/completed?page=${page}`);
    const items: typeof done = Array.isArray(c.json?.data) ? c.json.data : [];
    done.push(...items);
    const more = page + 1 < (Number(c.json?.totalPages) || 0);
    const oldest = Date.parse(items[items.length - 1]?.completedAt ?? '');
    if (!items.length || !more || !(oldest >= since)) break;
    capped = page + 1 === CW_PAGES;
  }
  const when = (x: { completedAt: string }) => Date.parse(x.completedAt);
  const times = done.map(when).filter((t) => Number.isFinite(t));
  const activity = daily(times);
  const inYear = times.filter((t) => t >= since).length;

  const overall = (d.ranks?.overall ?? {}) as { name?: string; score?: number };
  const ranked = Object.entries((d.ranks?.languages ?? {}) as Record<string, { name?: string; score?: number }>)
    .map(([id, v]) => ({ name: cwLang(id)!, rank: v?.name ?? null, score: Number(v?.score) || 0 }))
    .sort((a, b) => b.score - a.score);
  const rankOf = new Map(ranked.map((l) => [l.name, l.rank]));
  const perLang = new Map<string, number>();
  for (const x of done)
    for (const l of x.completedLanguages ?? []) {
      const n = cwLang(l);
      if (n) perLang.set(n, (perLang.get(n) ?? 0) + 1);
    }
  const solved = Number(d.codeChallenges?.totalCompleted) || 0;
  const authored = Number(d.codeChallenges?.totalAuthored) || 0;
  const honor = Number(d.honor) || 0;
  const position = Number(d.leaderboardPosition) || 0;
  return {
    ...base('codewars', username),
    displayName: (typeof d.name === 'string' && d.name.trim()) || String(d.username),
    avatar: null,
    solved,
    rating: honor,
    maxRating: null,
    ratingLabel: overall.name ?? null,
    badges: null,
    contests: null,
    lastSolvedAt: times.length ? Math.max(...times) : null,
    metrics: [
      { key: 'rank', label: 'Rank', value: overall.name ?? 'Unranked', sub: overall.score ? `${nf(overall.score)} rank points` : undefined },
      { key: 'honor', label: 'Honor', value: nf(honor), sub: position ? `#${nf(position)} on the leaderboard` : undefined },
      { key: 'solved', label: 'Katas completed', value: nf(solved), sub: authored ? `${nf(authored)} authored` : undefined },
      { key: 'year', label: 'Completed in the last year', value: `${nf(inYear)}${capped ? '+' : ''}`, sub: capped ? `the latest ${nf(done.length)} read` : undefined },
      { key: 'languages', label: 'Languages', value: nf(ranked.length), sub: ranked[0]?.rank ? `best: ${ranked[0].name} · ${ranked[0].rank}` : undefined },
      { key: 'active', label: 'Active days (1 year)', value: nf(activity.length) },
    ],
    activityKind: 'solved',
    activity,
    difficulty: null,
    levels: null,
    topics: perLang.size ? topN(perLang).map((t) => ({ name: rankOf.get(t.name) ? `${t.name} · ${rankOf.get(t.name)}` : t.name, solved: t.solved })) : null,
    topicsLabel: done.length ? `Languages · latest ${nf(done.length)} katas` : 'Languages',
    recent: done.slice(0, 10).map((x) => ({ title: String(x.name), url: x.id ? `https://www.codewars.com/kata/${x.id}` : null, difficulty: null, lang: cwLang(x.completedLanguages?.[0]), when: when(x) || 0 })),
    contest: [],
    languages: ranked.map((l) => l.name),
    notes: {
      difficulty: 'Codewars doesn’t list completed katas by level — the rank above shows the level reached.',
      contest: 'Codewars has no rated contests — its rank and honor show progress instead.',
    },
  };
}

// ───────────────────────────── GeeksforGeeks ─────────────────────────────

/** "2024-08-10 20:21:26" (India time, as GfG sends it) → epoch ms. */
const gfgTime = (s: unknown) => (typeof s === 'string' ? Date.parse(`${s.trim().replace(' ', 'T')}+05:30`) : NaN);
const gfgLang = (raw: unknown) => (typeof raw === 'string' && raw ? (languageOf(raw) ?? capitalise(raw)) : null);
const GFG_SUBMISSIONS = 'https://practiceapi.geeksforgeeks.org/api/v1/user/problems/submissions/';
/** GeeksforGeeks' own problem levels, easiest first — as its profile lists them. */
const GFG_LEVELS = ['School', 'Basic', 'Easy', 'Medium', 'Hard'];

async function gfg(handle: string): Promise<CodingReport> {
  const info = await get('gfg', `https://authapi.geeksforgeeks.org/api-get/user-profile-info/?handle=${encodeURIComponent(handle)}&article_count=false&redirect=true`);
  const d = info.json?.data;
  if (!d && (info.status === 400 || info.status === 404 || /not found/i.test(String(info.json?.message ?? '')))) throw new HandleNotFound(`No GeeksforGeeks profile named “${handle}”`);
  if (info.status !== 200 || !d) throw new Error(`GeeksforGeeks answered ${info.status}`);
  const submissions = (extra: Record<string, string>) =>
    get('gfg', GFG_SUBMISSIONS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle, requestType: '', year: '', month: '', ...extra }) });

  // Every solved problem, by level (School, Basic, Easy, Medium, Hard) — with its language and when it was solved.
  const list = await submissions({});
  const byLevel = (list.json?.status === 'success' && list.json.result && typeof list.json.result === 'object' ? list.json.result : {}) as Record<string, Record<string, { slug?: string; pname?: string; lang?: string; user_subtime?: string }>>;
  const solvedList: Array<{ level: string; slug: string; title: string; lang: string | null; when: number }> = [];
  const perLevel = new Map<string, number>();
  for (const [raw, probs] of Object.entries(byLevel)) {
    const level = capitalise(raw.trim().toLowerCase());
    const items = Object.values(probs ?? {});
    perLevel.set(level, (perLevel.get(level) ?? 0) + items.length);
    for (const p of items) solvedList.push({ level, slug: String(p.slug ?? ''), title: String(p.pname ?? p.slug ?? 'Problem'), lang: gfgLang(p.lang), when: gfgTime(p.user_subtime) });
  }
  solvedList.sort((a, b) => (b.when || 0) - (a.when || 0));

  // The profile heatmap: submissions per day, this year and last.
  const year = Number(dayKey(Date.now()).slice(0, 4));
  const heat = new Map<string, number>();
  for (const y of [year - 1, year]) {
    const r = await submissions({ requestType: 'getYearwiseUserSubmissions', year: String(y) });
    const res = r.json?.status === 'success' ? r.json.result : null;
    if (res && typeof res === 'object') for (const [day, n] of Object.entries(res as Record<string, unknown>)) if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number(n) > 0) heat.set(day, Number(n));
  }
  const from = dayKey(Date.now() - YEAR_MS);
  const activity = [...heat.entries()]
    .filter(([day]) => day >= from)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, count]) => ({ day, count }));

  const n = (level: string) => perLevel.get(level) ?? 0;
  const solved = Number(d.total_problems_solved) || solvedList.length;
  // All five levels, zeros included (the profile shows them all), then any level GfG adds later, then whatever its
  // total counts beyond the solved list — so the levels always add up to the total shown.
  const levels = withRest(
    [...GFG_LEVELS, ...[...perLevel.keys()].filter((k) => !GFG_LEVELS.includes(k))].map((label) => ({ label, solved: n(label) })),
    solved,
    'No level',
    'not in GfG’s level list',
  );
  const score = Number(d.score) || 0;
  const monthly = Number(d.monthly_score) || 0;
  const streak = Number(d.pod_solved_current_streak) || 0;
  const longest = Number(d.pod_solved_longest_streak) || 0;
  const instRank = Number(d.institute_rank) || 0;
  const langs = new Map<string, number>();
  for (const p of solvedList) if (p.lang) langs.set(p.lang, (langs.get(p.lang) ?? 0) + 1);
  const times = solvedList.map((p) => p.when).filter((t) => Number.isFinite(t));
  return {
    ...base('gfg', handle),
    displayName: (typeof d.name === 'string' && d.name.trim()) || handle,
    avatar: typeof d.profile_image_url === 'string' && d.profile_image_url ? d.profile_image_url : null,
    solved,
    rating: score,
    maxRating: null,
    ratingLabel: null,
    badges: null,
    contests: null,
    lastSolvedAt: times.length ? Math.max(...times) : null,
    metrics: [
      { key: 'score', label: 'Coding score', value: nf(score), sub: monthly ? `${nf(monthly)} this month` : undefined },
      { key: 'solved', label: 'Problems solved', value: nf(solved) },
      { key: 'split', label: 'Solved by difficulty', value: levelLine(levels) },
      { key: 'irank', label: 'Institute rank', value: instRank ? `#${nf(instRank)}` : '—', sub: typeof d.institute_name === 'string' && d.institute_name ? d.institute_name : undefined },
      { key: 'potd', label: 'Problem of the Day streak', value: `${nf(streak)} day${streak === 1 ? '' : 's'}`, sub: longest ? `longest ${nf(longest)} days` : undefined },
      { key: 'active', label: 'Active days (1 year)', value: nf(activity.length) },
    ],
    activityKind: 'submissions',
    activity,
    // GfG has five levels, not three — `levels` carries them (merging School and Basic into Easy misreported them).
    difficulty: null,
    levels: solvedList.length ? levels : null,
    topics: langs.size ? topN(langs) : null,
    topicsLabel: 'Languages used',
    recent: solvedList.slice(0, 10).map((p) => ({ title: p.title, url: p.slug ? `https://www.geeksforgeeks.org/problems/${p.slug}/1` : null, difficulty: p.level, lang: p.lang, when: p.when || 0 })),
    contest: [],
    languages: [...langs.keys()],
    notes: {
      difficulty: solvedList.length ? 'GeeksforGeeks’ own five levels, as on the student’s profile.' : solved ? 'GeeksforGeeks didn’t send the solved list this time — Refresh to read the levels.' : undefined,
      contest: 'Contest history isn’t read from GeeksforGeeks — the coding score above counts every solved problem.',
    },
  };
}

// ───────────────────────────── Entry point ─────────────────────────────

const FETCH: Record<CodingPlatform, (u: string) => Promise<CodingReport>> = { leetcode, codeforces, codechef, hackerrank, codewars, gfg };

/** One platform's public report for a username. Throws HandleNotFound when there's no such profile. */
export async function fetchCodingReport(platform: CodingPlatform, username: string): Promise<CodingReport> {
  const u = username.trim();
  if (!HANDLE_RE.test(u)) throw new HandleNotFound('Just the username — letters, numbers, dot, underscore or dash');
  return FETCH[platform](u);
}

/**
 * The username from whatever the student pasted: a bare username, @username, or the profile link
 * (leetcode.com/u/x, codeforces.com/profile/x, codechef.com/users/x, hackerrank.com/profile/x, codewars.com/users/x,
 * geeksforgeeks.org/user/x or auth.geeksforgeeks.org/user/x/practice).
 */
export function handleFromInput(input: string): string {
  const v = input.trim().replace(/^@/, '');
  const m = v.match(/(?:leetcode\.com\/(?:u\/)?|codeforces\.com\/profile\/|codechef\.com\/users\/|hackerrank\.com\/(?:profile\/)?|codewars\.com\/users\/|geeksforgeeks\.org\/(?:user|profile)\/)([A-Za-z0-9_.-]+)/i);
  return (m?.[1] ?? v).replace(/\/+$/, '');
}
