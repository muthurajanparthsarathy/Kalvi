/**
 * Placement · coding analytics — a student's public stats on LeetCode, Codeforces, CodeChef, HackerRank, Codewars and
 * GeeksforGeeks, shown wherever Placement shows that student (registration review, the student's own My placement).
 *
 *   The student adds usernames in registration step 4 (profile.certifications.coding). Saving keeps one
 *   placement_coding_stats row per connected platform in step (syncHandles) and asks for a first fetch.
 *   A scan every 15 minutes refreshes the rows not tried for ~20 hours, a few at a time, so every student is
 *   refreshed about once a day without hammering the sites. Staff can also press Refresh.
 *
 * Each platform is kept and shown on its own — their numbers are in different units and are never added up.
 * A failed fetch keeps the last good report (status ERROR); a username the site doesn't know is NOT_FOUND.
 */
import { Prisma, type PlacementCodingStat } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { activeSeason } from './engine.js';
import type { Ctx } from './hub.js';
import { readProfile, type Profile } from './profile.js';
import { CODING_META, CODING_PLATFORMS, dayKey, fetchCodingReport, HandleNotFound, isCodingPlatform, languageOf, type CodingPlatform, type CodingReport } from './codingPlatforms.js';

/** Only rows for platforms we still support (a server on older code may have written others, e.g. AtCoder). */
const SUPPORTED = { platform: { in: [...CODING_PLATFORMS] as string[] } };

type Handles = Partial<Record<CodingPlatform, string>>;
type Point = { d: string; solved: number | null; rating: number | null };

const HOUR = 3_600_000;
/** A row is due again this long after its last try. */
const STALE_MS = 20 * HOUR;
/** Rows one scan may refresh, and how long it may run (the job runner treats 10 minutes as stuck). */
const SCAN_BATCH = 30;
const SCAN_BUDGET_MS = 4 * 60_000;
/** Staff Refresh skips a platform fetched this recently. */
const REFRESH_MIN_MS = 5 * 60_000;

export function handlesOf(p: Profile): Handles {
  const out: Handles = {};
  for (const k of CODING_PLATFORMS) {
    const v = p.certifications.coding[k]?.trim();
    if (v) out[k] = v;
  }
  return out;
}

export const sameHandles = (a: Handles, b: Handles) => CODING_PLATFORMS.every((k) => (a[k] ?? '').toLowerCase() === (b[k] ?? '').toLowerCase());

// ───────────────────────────── Keeping rows in step ─────────────────────────────

/**
 * One stats row per username the student saved: new usernames get a row (and a fetch soon), a changed username
 * starts over, a removed one's row goes. Returns whether anything changed.
 */
export async function syncHandles(collegeId: string, userId: string, handles: Handles): Promise<boolean> {
  const rows = await prisma.placementCodingStat.findMany({ where: { userId } });
  const byPlatform = new Map(rows.map((r) => [r.platform, r]));
  // A platform we no longer support (AtCoder) leaves with the next save.
  const ops: Prisma.PrismaPromise<unknown>[] = rows.filter((r) => !isCodingPlatform(r.platform)).map((r) => prisma.placementCodingStat.delete({ where: { id: r.id } }));
  let fetchNeeded = false;
  for (const platform of CODING_PLATFORMS) {
    const handle = handles[platform];
    const row = byPlatform.get(platform);
    if (!handle) {
      if (row) ops.push(prisma.placementCodingStat.delete({ where: { id: row.id } }));
      continue;
    }
    if (!row) {
      ops.push(prisma.placementCodingStat.create({ data: { collegeId, userId, platform, handle } }));
      fetchNeeded = true;
    } else if (row.handle.toLowerCase() !== handle.toLowerCase()) {
      // A different person's stats must not linger under the new username.
      ops.push(prisma.placementCodingStat.update({ where: { id: row.id }, data: { handle, status: 'PENDING', report: Prisma.DbNull, history: [], error: null, fetchedAt: null, attemptedAt: null, ...NO_NUMBERS } }));
      fetchNeeded = true;
    } else if (row.handle !== handle) {
      ops.push(prisma.placementCodingStat.update({ where: { id: row.id }, data: { handle } }));
    }
  }
  if (ops.length) await prisma.$transaction(ops);
  // The first fetch runs right here, in the background — not through the shared jobs table, where a server still on
  // older code (no coding handler) could claim it and fail it. The scan picks up anything this misses.
  if (fetchNeeded) setTimeout(() => void refreshUser(userId).catch((err) => logger.warn({ err }, 'first coding fetch failed')), 0);
  return ops.length > 0;
}

// ───────────────────────────── Fetching ─────────────────────────────

function nextHistory(prev: unknown, r: CodingReport): Point[] {
  const list: Point[] = Array.isArray(prev) ? (prev as Point[]).filter((x) => x && typeof x.d === 'string') : [];
  const today = dayKey(clock.nowMs());
  const point: Point = { d: today, solved: r.solved, rating: r.rating };
  const out = list.filter((x) => x.d !== today);
  out.push(point);
  return out.slice(-180);
}

/** The list-ready columns of a stats row, cleared. */
const NO_NUMBERS = { solved: null, rating: null, ratingLabel: null, badges: null, lastSolvedAt: null, activeDays: [] as string[], skills: [] as string[] };

/** Problems solved (katas on Codewars) from which "Data Structures and Algorithms" ("Problem Solving") counts as shown. */
const DSA_FROM = 50;

/**
 * Skills a profile shows, for Skill gap: the languages of accepted solutions (and Codewars' ranked languages, GfG's
 * solution languages), HackerRank's badge tracks (languages, SQL, Problem Solving), Problem Solving after DSA_FROM
 * Codewars katas, and Data Structures and Algorithms after DSA_FROM problems on the other sites.
 */
function skillsOf(r: CodingReport): string[] {
  const out = new Set<string>();
  for (const raw of [...r.recent.map((x) => x.lang), ...(r.languages ?? [])]) {
    const l = languageOf(raw);
    if (l) out.add(l);
  }
  if (r.platform === 'hackerrank') {
    for (const t of r.topics ?? []) {
      if (t.solved <= 0) continue;
      const l = languageOf(t.name);
      if (l) out.add(l);
      else if (/problem\s*solving/i.test(t.name)) out.add('Problem Solving');
    }
  } else if ((r.solved ?? 0) >= DSA_FROM) out.add(r.platform === 'codewars' ? 'Problem Solving' : 'Data Structures and Algorithms');
  return [...out];
}

/** The list-ready columns from a report: headline numbers, the active days of the last 60, and its skills. */
function numbersOf(r: CodingReport) {
  const since = dayKey(clock.nowMs() - 60 * 86_400_000);
  return {
    solved: r.solved,
    rating: r.rating,
    ratingLabel: r.ratingLabel,
    badges: r.badges,
    lastSolvedAt: r.lastSolvedAt ? new Date(r.lastSolvedAt) : null,
    activeDays: r.activity.filter((a) => a.count > 0 && a.day >= since).map((a) => a.day),
    skills: skillsOf(r),
  };
}

/** Skills shown by each student's coding profiles (Skill gap), by user id. */
export async function codingSkills(collegeId: string, userIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!userIds.length) return out;
  const rows = await prisma.placementCodingStat.findMany({ where: { collegeId, userId: { in: userIds }, status: { in: ['OK', 'ERROR'] }, ...SUPPORTED }, select: { userId: true, skills: true } });
  for (const r of rows) out.set(r.userId, [...new Set([...(out.get(r.userId) ?? []), ...r.skills])]);
  return out;
}

/** Fetch one row's platform now and store the outcome. Never throws. */
async function refreshRow(row: PlacementCodingStat): Promise<void> {
  const platform = row.platform as CodingPlatform;
  const now = clock.now();
  try {
    const report = await fetchCodingReport(platform, row.handle);
    await prisma.placementCodingStat.update({
      where: { id: row.id },
      data: { status: 'OK', report: report as unknown as Prisma.InputJsonValue, history: nextHistory(row.history, report) as unknown as Prisma.InputJsonValue, error: null, fetchedAt: now, attemptedAt: now, ...numbersOf(report) },
    });
  } catch (e) {
    const notFound = e instanceof HandleNotFound;
    const message = (e as Error).message.slice(0, 300);
    if (!notFound) logger.warn({ platform, handle: row.handle, err: message }, 'coding profile fetch failed');
    await prisma.placementCodingStat
      .update({ where: { id: row.id }, data: notFound ? { status: 'NOT_FOUND', error: message, attemptedAt: now, report: Prisma.DbNull, ...NO_NUMBERS } : { status: 'ERROR', error: message, attemptedAt: now } })
      .catch(() => undefined);
  }
}

/** Refresh one student's platforms (skipping any tried within minAgeMs). */
export async function refreshUser(userId: string, minAgeMs = 0): Promise<void> {
  const cutoff = new Date(clock.nowMs() - minAgeMs);
  const rows = await prisma.placementCodingStat.findMany({ where: { userId, ...SUPPORTED, ...(minAgeMs ? { OR: [{ attemptedAt: null }, { attemptedAt: { lt: cutoff } }] } : {}) } });
  for (const row of rows) await refreshRow(row);
}

/** The every-15-minutes scan: refresh the rows not tried for a day, oldest first, within a time budget. */
export async function scanCoding(): Promise<number> {
  const started = Date.now();
  const due = await prisma.placementCodingStat.findMany({
    where: { ...SUPPORTED, OR: [{ attemptedAt: null }, { attemptedAt: { lt: new Date(clock.nowMs() - STALE_MS) } }] },
    orderBy: { attemptedAt: { sort: 'asc', nulls: 'first' } },
    take: SCAN_BATCH,
  });
  let n = 0;
  for (const row of due) {
    if (Date.now() - started > SCAN_BUDGET_MS) break;
    await refreshRow(row);
    n++;
  }
  if (n) logger.info({ refreshed: n, due: due.length }, 'coding profiles refreshed');
  return n;
}

// ───────────────────────────── Views ─────────────────────────────

const STATUS_TEXT: Record<string, string> = {
  PENDING: 'Fetching the profile — usually within a minute',
  NOT_FOUND: 'No public profile with this username',
  ERROR: 'The site couldn’t be read last time — showing the last good numbers',
};

/** Solved count gained over the last `days` days, from the daily history. */
function gained(history: unknown, days: number, now: number): number | null {
  const list = (Array.isArray(history) ? (history as Point[]) : []).filter((x) => x.solved != null);
  if (list.length < 2) return null;
  const since = dayKey(now - days * 86_400_000);
  const start = list.find((x) => x.d >= since) ?? list[0]!;
  const last = list[list.length - 1]!;
  if (start === last) return null;
  return Math.max(0, (last.solved ?? 0) - (start.solved ?? 0));
}

function platformView(row: PlacementCodingStat, now: number) {
  const platform = row.platform as CodingPlatform;
  const report = row.status === 'NOT_FOUND' ? null : ((row.report as unknown as CodingReport | null) ?? null);
  return {
    platform,
    name: CODING_META[platform].name,
    handle: row.handle,
    profileUrl: CODING_META[platform].profileUrl(row.handle),
    status: row.status as 'PENDING' | 'OK' | 'NOT_FOUND' | 'ERROR',
    statusText: STATUS_TEXT[row.status] ?? null,
    fetchedAt: row.fetchedAt?.toISOString() ?? null,
    attemptedAt: row.attemptedAt?.toISOString() ?? null,
    gained30: gained(row.history, 30, now),
    report,
  };
}
export type CodingPlatformView = ReturnType<typeof platformView>;

/** The last 30 days in the app time zone, oldest first, with activity summed across platforms (for "active days"). */
function last30(views: CodingPlatformView[], now: number) {
  const days = Array.from({ length: 30 }, (_, i) => dayKey(now - (29 - i) * 86_400_000));
  const counts = new Map(days.map((d) => [d, 0]));
  for (const v of views) for (const a of v.report?.activity ?? []) if (counts.has(a.day)) counts.set(a.day, counts.get(a.day)! + a.count);
  const list = days.map((day) => ({ day, count: counts.get(day)! }));
  let longest = 0;
  let run = 0;
  for (const x of list) {
    run = x.count > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { days: list, activeDays: list.filter((x) => x.count > 0).length, longestRun: longest };
}

function view(rows: PlacementCodingStat[], handles: Handles) {
  const now = clock.nowMs();
  const order = (p: string) => CODING_PLATFORMS.indexOf(p as CodingPlatform);
  const platforms = rows.filter((r) => handles[r.platform as CodingPlatform]).sort((a, b) => order(a.platform) - order(b.platform)).map((r) => platformView(r, now));
  const tracked = platforms.filter((p) => p.report?.activityKind);
  const month = last30(tracked, now);
  const lastSolved = platforms.map((p) => ({ at: p.report?.lastSolvedAt ?? null, name: p.name })).filter((x) => x.at).sort((a, b) => b.at! - a.at!)[0];
  const fetched = platforms.map((p) => p.fetchedAt).filter((x): x is string => !!x).sort();
  return {
    platforms,
    /** Platforms the student hasn't added, so the page can say so. */
    missing: CODING_PLATFORMS.filter((k) => !handles[k]).map((k) => ({ platform: k, name: CODING_META[k].name })),
    summary: {
      connected: platforms.length,
      total: CODING_PLATFORMS.length,
      /** Days in the last 30 with any activity, on the platforms that share daily activity. */
      activeDays30: tracked.length ? month.activeDays : null,
      longestRun30: tracked.length ? month.longestRun : null,
      days30: month.days,
      lastSolvedAt: lastSolved?.at ? new Date(lastSolved.at).toISOString() : null,
      lastSolvedOn: lastSolved?.name ?? null,
      /** The oldest platform's last good fetch — "updated" for the whole card. */
      updatedAt: fetched[0] ?? null,
    },
  };
}
export type CodingView = ReturnType<typeof view>;

/** Rows for these handles, creating any that are missing (registrations saved before coding analytics existed). */
async function rowsFor(collegeId: string, userId: string, handles: Handles) {
  let rows = await prisma.placementCodingStat.findMany({ where: { userId } });
  const known = new Set(rows.map((r) => `${r.platform}:${r.handle.toLowerCase()}`));
  const drift = CODING_PLATFORMS.some((k) => (handles[k] ? !known.has(`${k}:${handles[k]!.toLowerCase()}`) : rows.some((r) => r.platform === k)));
  if (drift) {
    await syncHandles(collegeId, userId, handles);
    rows = await prisma.placementCodingStat.findMany({ where: { userId } });
  }
  return rows;
}

/** Staff: one student's coding profile (the caller has already checked they may see the student). */
export async function studentView(collegeId: string, userId: string, profile: Profile) {
  const handles = handlesOf(profile);
  return view(await rowsFor(collegeId, userId, handles), handles);
}

/** Staff Refresh: fetch the student's platforms now (each at most every few minutes). */
export async function refreshStudent(collegeId: string, userId: string, profile: Profile) {
  const handles = handlesOf(profile);
  await rowsFor(collegeId, userId, handles);
  await refreshUser(userId, REFRESH_MIN_MS);
  return studentView(collegeId, userId, profile);
}

/** Student: their own coding profile, from their registration in the active season. */
export async function mine(ctx: Ctx) {
  const season = await activeSeason(ctx.collegeId);
  if (!season) throw errors.notFound('Active placement season');
  const p = await prisma.placementParticipation.findFirst({
    where: { collegeId: ctx.collegeId, seasonId: season.id, userId: ctx.userId },
    select: { registration: { select: { profile: true, codingReviewedAt: true } }, user: { select: { degree: { select: { level: true } } } } },
  });
  if (!p) throw errors.notFound('Placement participation');
  const profile = readProfile(p.registration?.profile, p.user.degree?.level === 'PG');
  return { ...(await studentView(ctx.collegeId, ctx.userId, profile)), checkedAt: p.registration?.codingReviewedAt?.toISOString() ?? null };
}

// ───────────────────────────── Lists: one compact line per student ─────────────────────────────

/** Platforms whose public data includes day-by-day activity (CodeChef's doesn't). */
const TRACKS_ACTIVITY = new Set<string>(['leetcode', 'codeforces', 'hackerrank', 'codewars', 'gfg']);

export type CodingSummary = {
  /** One entry per username the student added, in platform order — each number in that platform's own unit. */
  platforms: Array<{ platform: CodingPlatform; name: string; handle: string; status: string; solved: number | null; rating: number | null; ratingLabel: string | null; badges: number | null }>;
  /** Days in the last 30 with activity on any platform that shares it (null when none does). */
  activeDays30: number | null;
  lastSolvedAt: string | null;
  lastSolvedOn: string | null;
  updatedAt: string | null;
};

/**
 * Compact coding lines for many students at once (drawer, drive candidates, reports) — reads only the list
 * columns, never the full reports. Students without any username are left out of the map.
 */
export async function codingSummaries(collegeId: string, userIds: string[]): Promise<Map<string, CodingSummary>> {
  const out = new Map<string, CodingSummary>();
  if (!userIds.length) return out;
  const rows = await prisma.placementCodingStat.findMany({
    where: { collegeId, userId: { in: userIds }, ...SUPPORTED },
    select: { userId: true, platform: true, handle: true, status: true, solved: true, rating: true, ratingLabel: true, badges: true, lastSolvedAt: true, activeDays: true, fetchedAt: true },
  });
  const now = clock.nowMs();
  const since = dayKey(now - 29 * 86_400_000);
  const byUser = new Map<string, typeof rows>();
  for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  const order = (p: string) => CODING_PLATFORMS.indexOf(p as CodingPlatform);
  for (const [userId, list] of byUser) {
    list.sort((a, b) => order(a.platform) - order(b.platform));
    const tracked = list.filter((r) => r.status === 'OK' && TRACKS_ACTIVITY.has(r.platform));
    const days = new Set(tracked.flatMap((r) => r.activeDays.filter((d) => d >= since)));
    const last = list.filter((r) => r.lastSolvedAt).sort((a, b) => b.lastSolvedAt!.getTime() - a.lastSolvedAt!.getTime())[0];
    const fetched = list.map((r) => r.fetchedAt).filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime());
    out.set(userId, {
      platforms: list.map((r) => {
        const ok = r.status === 'OK' || r.status === 'ERROR';
        return { platform: r.platform as CodingPlatform, name: CODING_META[r.platform as CodingPlatform]?.name ?? r.platform, handle: r.handle, status: r.status, solved: ok ? r.solved : null, rating: ok ? r.rating : null, ratingLabel: ok ? r.ratingLabel : null, badges: ok ? r.badges : null };
      }),
      activeDays30: tracked.length ? days.size : null,
      lastSolvedAt: last?.lastSolvedAt?.toISOString() ?? null,
      lastSolvedOn: last ? (CODING_META[last.platform as CodingPlatform]?.name ?? last.platform) : null,
      updatedAt: fetched[0]?.toISOString() ?? null,
    });
  }
  return out;
}

// ───────────────────────────── Drive filters: levels and problem types ─────────────────────────────

/** A student's solved count at each level and per problem type, site by site — never added up across sites. */
export type CodingDetail = Partial<Record<CodingPlatform, { levels: Record<string, number> | null; topics: Record<string, number> | null }>>;
type DetailRow = {
  userId: string;
  platform: CodingPlatform;
  levels: Array<{ label: string; solved: number }> | null;
  difficulty: { easy: number; medium: number; hard: number } | null;
  topics: Array<{ name: string; solved: number }> | null;
};

/** Raw SQL names its schema: behind the transaction pooler a connection's search_path can't be relied on. */
const STATS_TABLE = Prisma.raw(`"${new URL(process.env.DATABASE_URL ?? 'postgres://x').searchParams.get('schema') ?? 'public'}"."placement_coding_stats"`);

/** Each site's tags under one name, so one problem type covers both sites. Other tags keep their own name. */
const SAME_TOPIC: Record<string, string> = {
  dp: 'Dynamic Programming',
  sortings: 'Sorting',
  strings: 'String',
  graphs: 'Graph',
  trees: 'Tree',
  bitmasks: 'Bitmask',
  hashing: 'Hash Function',
  dsu: 'Union Find',
  'Union-Find': 'Union Find',
  'Heap (Priority Queue)': 'Heap',
  'Graph Theory': 'Graph',
  matrices: 'Matrix',
  games: 'Game Theory',
  probabilities: 'Probability and Statistics',
  'dfs and similar': 'Depth-First Search',
  'shortest paths': 'Shortest Path',
  'divide and conquer': 'Divide and Conquer',
  'string suffix structures': 'Suffix Array',
  fft: 'FFT',
  '2-sat': '2-SAT',
};
/** Codeforces' tags are all lower case; LeetCode's already read properly. */
const topicName = (raw: string) => SAME_TOPIC[raw] ?? (raw === raw.toLowerCase() ? raw.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : raw);

const counted = (list: Array<[string, number]>) => {
  const out: Record<string, number> = {};
  // Two tags with one name (never summed: a problem can carry both).
  for (const [name, n] of list) if (n > 0) out[name] = Math.max(out[name] ?? 0, n);
  return Object.keys(out).length ? out : null;
};

/**
 * Levels and problem types for many students at once (the coding filters on a drive's All candidates). Only
 * LeetCode and Codeforces share problem types, and GeeksforGeeks joins them for levels. Reads just those parts of each
 * report: a whole report is many times bigger. A report from before `levels` has easy / medium / hard only.
 */
export async function codingDetails(collegeId: string, userIds: string[]): Promise<Map<string, CodingDetail>> {
  const out = new Map<string, CodingDetail>();
  if (!userIds.length) return out;
  const rows = await prisma.$queryRaw<DetailRow[]>`
    SELECT user_id AS "userId", platform, report->'levels' AS levels, report->'difficulty' AS difficulty, report->'topics' AS topics
    FROM ${STATS_TABLE}
    WHERE college_id = ${collegeId} AND user_id = ANY(${userIds}) AND platform IN ('leetcode', 'codeforces', 'gfg') AND status IN ('OK', 'ERROR')`;
  for (const r of rows) {
    const d = r.difficulty;
    const levels = r.levels ? r.levels.map((l): [string, number] => [l.label, l.solved]) : d && r.platform !== 'gfg' ? ([['Easy', d.easy], ['Medium', d.medium], ['Hard', d.hard]] as Array<[string, number]>) : [];
    // "*special" marks Codeforces' joke and special problems, not a type of problem.
    const topics = r.platform === 'gfg' ? [] : (r.topics ?? []).filter((t) => !t.name.startsWith('*')).map((t): [string, number] => [topicName(t.name), t.solved]);
    out.set(r.userId, { ...out.get(r.userId), [r.platform]: { levels: counted(levels), topics: counted(topics) } });
  }
  return out;
}

// ───────────────────────────── Checking a username as the student types ─────────────────────────────

export const checkInput = z.object({ platform: z.enum(CODING_PLATFORMS), username: z.string().trim().min(1).max(60) });

// ───────────────────────────── Placement → Coding platforms ─────────────────────────────

/** Weeks of activity the page charts; the stats rows keep the active days of the last 60. */
export const ACTIVITY_WEEKS = 8;
/** One site's recent activity: active days in each of the last 8 weeks (oldest first), and in the last 30 days. */
export type CodingPulse = Partial<Record<CodingPlatform, { weeks: number[]; days30: number }>>;

/** Recent activity site by site, and the skills the profiles show. Reads the list columns only, never a whole report. */
export async function codingPulse(collegeId: string, userIds: string[]): Promise<Map<string, { pulse: CodingPulse; skills: string[] }>> {
  const out = new Map<string, { pulse: CodingPulse; skills: string[] }>();
  if (!userIds.length) return out;
  const rows = await prisma.placementCodingStat.findMany({
    where: { collegeId, userId: { in: userIds }, status: { in: ['OK', 'ERROR'] }, ...SUPPORTED },
    select: { userId: true, platform: true, activeDays: true, skills: true },
  });
  const today = Date.parse(dayKey(clock.nowMs()));
  for (const r of rows) {
    const cur = out.get(r.userId) ?? { pulse: {}, skills: [] };
    cur.skills = [...new Set([...cur.skills, ...r.skills])];
    if (TRACKS_ACTIVITY.has(r.platform)) {
      const weeks = Array.from({ length: ACTIVITY_WEEKS }, () => 0);
      let days30 = 0;
      for (const day of r.activeDays) {
        const age = Math.round((today - Date.parse(day)) / 86_400_000);
        if (age < 0) continue;
        if (age < 30) days30++;
        const week = ACTIVITY_WEEKS - 1 - Math.floor(age / 7);
        if (week >= 0) weeks[week]!++;
      }
      cur.pulse[r.platform as CodingPlatform] = { weeks, days30 };
    }
    out.set(r.userId, cur);
  }
  return out;
}

/** Does this username have a public profile? A short line about it when it does. Nothing is stored. */
export async function check(input: z.infer<typeof checkInput>) {
  try {
    const r = await fetchCodingReport(input.platform, input.username);
    const n = (v: number) => v.toLocaleString('en-US');
    const count = (v: number | null, unit: string) => (v == null ? null : `${n(v)} ${unit}`);
    // Each site's own numbers, in its own words.
    const numbers =
      r.platform === 'hackerrank'
        ? [count(r.badges, 'badges'), count(r.solved, 'solved')]
        : r.platform === 'codewars'
          ? [r.ratingLabel, count(r.solved, 'katas')]
          : r.platform === 'gfg'
            ? [count(r.solved, 'solved'), r.rating != null ? `score ${n(r.rating)}` : null]
            : [count(r.solved, 'solved'), r.rating ? `rating ${n(r.rating)}${r.ratingLabel && !r.ratingLabel.startsWith('top') ? ` (${r.ratingLabel})` : ''}` : null];
    const bits = [r.displayName && r.displayName.toLowerCase() !== r.username.toLowerCase() ? r.displayName : null, ...numbers].filter(Boolean);
    return { found: true as const, displayName: r.displayName, summary: bits.join(' · ') || 'Profile found' };
  } catch (e) {
    if (e instanceof HandleNotFound) return { found: false as const, message: e.message };
    return { found: null, message: `${CODING_META[input.platform].name} couldn’t be reached right now — your username is kept and checked again later` };
  }
}
