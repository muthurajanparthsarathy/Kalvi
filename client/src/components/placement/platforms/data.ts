/**
 * Placement → Coding platforms: the dataset (every student with their coding numbers and nothing else), the filters its
 * Dashboard and Report tabs share, and what each student's numbers come to. A filter passes on any one ticked site and
 * the student's highest number counts: numbers from different sites are never added (lib/codingFilter.ts).
 */
import { useQuery } from '@tanstack/react-query';
import { classText, NO_CLASS, summary, type ClassFilters, type Structure } from '@/components/placement/reports/data';
import { api } from '@/lib/api';
import { CODING_META, CODING_PLATFORMS, type CodingDetail, type CodingPlatform, type CodingSummary } from '@/lib/coding';
import { codingParts, hasSite, NO_CODING_FILTER, ratingReadings, solvedReadings, type CodingFilterValue } from '@/lib/codingFilter';

/** One site's recent activity: active days in each charted week (oldest first), and in the last 30 days. */
export type Pulse = Partial<Record<CodingPlatform, { weeks: number[]; days30: number }>>;
export type CodingStudent = {
  userId: string;
  name: string;
  image: string | null;
  roll: string;
  email: string;
  phone: string;
  batchId: string;
  batch: string;
  degreeId: string;
  degree: string;
  departmentId: string;
  department: string;
  sectionId: string;
  section: string;
  coding: CodingSummary | null;
  codingDetail: CodingDetail | null;
  pulse: Pulse;
  skills: string[];
};
export type CodingDataset = { generatedAt: string; weekStarts: string[]; students: CodingStudent[] };

export const useCodingData = () => useQuery({ queryKey: ['placement', 'coding', 'insights'], queryFn: () => api.get<CodingDataset>('/placement/coding/insights'), staleTime: 60_000 });

// ── Profile status ──

export type ProfileState = 'ok' | 'not_found' | 'waiting' | 'none';
export const PROFILE_ORDER: ProfileState[] = ['ok', 'not_found', 'waiting', 'none'];
export const PROFILE_LABEL: Record<ProfileState, string> = { ok: 'Profile read', not_found: 'Username not found', waiting: 'Waiting to be read', none: 'No username added' };
const stateOf = (status: string): ProfileState => (status === 'NOT_FOUND' ? 'not_found' : status === 'PENDING' ? 'waiting' : 'ok');

/** What needs attention first. */
const STATE_RANK: ProfileState[] = ['not_found', 'waiting', 'none', 'ok'];
/** Where a student's usernames stand, as one status: on the picked sites, or across all of them (no sites picked). */
export function profileState(x: CodingStudent, sites: CodingPlatform[] | null): ProfileState {
  const lines = x.coding?.platforms ?? [];
  const states = sites ? sites.map((p) => { const line = lines.find((l) => l.platform === p); return line ? stateOf(line.status) : 'none'; }) : lines.map((l) => stateOf(l.status));
  return STATE_RANK.find((s) => states.includes(s)) ?? 'none';
}

// ── Last solved ──

export type Recency = 'week' | 'month' | 'quarter' | 'older' | 'never';
export const RECENCY_ORDER: Recency[] = ['week', 'month', 'quarter', 'older', 'never'];
export const RECENCY_LABEL: Record<Recency, string> = { week: 'In the last 7 days', month: '8 to 30 days ago', quarter: '31 to 90 days ago', older: 'Over 90 days ago', never: 'Nothing solved yet' };
const DAY = 86_400_000;

export function recencyOf(x: CodingStudent, now: number): Recency {
  const at = x.coding?.lastSolvedAt;
  if (!at) return 'never';
  const days = Math.floor((now - Date.parse(at)) / DAY);
  return days < 7 ? 'week' : days <= 30 ? 'month' : days <= 90 ? 'quarter' : 'older';
}

// ── Filters ──

export type CodingGroup = 'department' | 'section' | 'batch' | 'degree' | 'none';
export const GROUP_LABEL: Record<CodingGroup, string> = { department: 'Department', section: 'Section', batch: 'Batch', degree: 'Degree', none: '' };

export type Filters = ClassFilters & { rolls: string[]; profiles: string[]; recency: string[]; languages: string[]; coding: CodingFilterValue; groupBy: CodingGroup };
export const NO_FILTERS: Filters = { ...NO_CLASS, rolls: [], profiles: [], recency: [], languages: [], coding: NO_CODING_FILTER, groupBy: 'department' };
export type FilterKey = 'batches' | 'degrees' | 'departments' | 'sections' | 'rolls' | 'profiles' | 'recency' | 'languages' | 'coding';

const pass = (picked: string[], v: string) => !picked.length || picked.includes(v);

/** Who passes these filters; `skip` leaves one out, so that filter can list what the others leave. */
export function matcher(f: Filters, now: number) {
  const parts = codingParts(f.coding);
  const sites = f.coding.sites;
  return (x: CodingStudent, skip?: FilterKey) => {
    if (skip !== 'batches' && !pass(f.batches, x.batchId)) return false;
    if (skip !== 'degrees' && !pass(f.degrees, x.degreeId)) return false;
    if (skip !== 'departments' && !pass(f.departments, x.departmentId)) return false;
    if (skip !== 'sections' && !pass(f.sections, x.sectionId)) return false;
    if (skip !== 'rolls' && !pass(f.rolls, x.roll)) return false;
    if (skip !== 'recency' && !pass(f.recency, recencyOf(x, now))) return false;
    if (skip !== 'languages' && f.languages.length && !x.skills.some((s) => f.languages.includes(s))) return false;
    if (skip !== 'profiles' && !pass(f.profiles, profileState(x, sites))) return false;
    if (skip === 'coding') return true;
    // Profile status asks about the picked sites itself ("no LeetCode username"), so the student needn't have one.
    if (sites && !f.profiles.length && skip !== 'profiles' && !sites.some((p) => hasSite(x, p))) return false;
    return parts.every((p) => (p.value(x) ?? -1) >= p.min);
  };
}

/** The filters that are on, in words. */
export function filterWords(f: Filters, s: Structure | undefined): string[] {
  return [
    f.coding.sites && summary(f.coding.sites, (v) => CODING_META[v as CodingPlatform].name),
    ...codingParts(f.coding).map((p) => p.label),
    f.profiles.length && summary(f.profiles, (v) => PROFILE_LABEL[v as ProfileState]),
    f.recency.length && `Last solved: ${summary(f.recency, (v) => RECENCY_LABEL[v as Recency].toLowerCase())}`,
    f.languages.length && `Language: ${summary(f.languages)}`,
    ...classText(s, f),
    f.rolls.length && `Roll no. ${summary(f.rolls)}`,
  ].filter(Boolean) as string[];
}

// ── A student's numbers ──

export const sitesIn = (f: Filters): CodingPlatform[] => f.coding.sites ?? CODING_PLATFORMS;
export const lineOn = (x: CodingStudent, p: CodingPlatform) => x.coding?.platforms.find((l) => l.platform === p);
export const hasProfile = (x: CodingStudent, sites: CodingPlatform[]) => sites.some((p) => hasSite(x, p));
export const bestSolved = (x: CodingStudent, sites: CodingPlatform[]) => solvedReadings(x, sites)[0]?.value ?? null;
export const bestRating = (x: CodingStudent, sites: CodingPlatform[]) => ratingReadings(x, sites)[0]?.value ?? null;
export const activeIn30 = (x: CodingStudent, sites: CodingPlatform[]) => sites.some((p) => (x.pulse[p]?.days30 ?? 0) > 0);
/**
 * Active days in the last 30: on any site, or the busiest of the picked ones (the two can't be merged day by day here).
 * Null when none of the picked sites has been read for this student or shares daily activity (CodeChef doesn't).
 */
export function activeDaysOf(x: CodingStudent, picked: CodingPlatform[] | null): number | null {
  if (!picked) return x.coding?.activeDays30 ?? null;
  const days = picked.flatMap((p) => x.pulse[p]?.days30 ?? []);
  return days.length ? Math.max(...days) : null;
}

/** Skills that aren't programming languages. */
const NOT_LANGUAGES = new Set(['Data Structures and Algorithms', 'Problem Solving']);
export const languagesOf = (x: CodingStudent) => x.skills.filter((s) => !NOT_LANGUAGES.has(s));

export const students = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'student' : 'students'}`;
