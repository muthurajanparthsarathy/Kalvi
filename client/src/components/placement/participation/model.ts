/**
 * Placement → Participation: what the list, summary and detail endpoints return, and the labels the page shows.
 */
import type { PStatus, Reason } from '@/lib/placement';
import type { Completion, RegWindow } from '@/lib/placementHub';
import type { CodingSummary } from '@/lib/coding';

export type Summary = {
  season: { id: string; name: string; opensAt: string; closesAt: string; open: boolean; progress: number; daysLeft: number; batches: Array<{ id: string; label: string }> };
  invitation: { sent: number; delivered: number; opened: number; bounced: number; responded: number };
  total: number;
  counts: Record<PStatus, number>;
  interested: number;
  notInterested: number;
  notDecided: number;
  lastReminderAt: string | null;
  stillActive: Array<{ key: string; name: string; count: number }>;
};

/** One student in the season, as the table shows them. */
export type Row = {
  userId: string;
  name: string;
  image: string | null;
  roll: string | null;
  degree: string;
  dept: string;
  departmentName: string | null;
  sec: string;
  batch: string;
  batchPassedOut: boolean;
  degreeId: string | null;
  departmentId: string | null;
  sectionId: string | null;
  batchId: string | null;
  status: PStatus;
  label: string;
  color: string;
  /** Not interested: the reason ('Hidden' when the viewer can't see reasons); '—' otherwise. */
  reason: string;
  reasonCode: Reason | null;
  /** When they responded. */
  date: string | null;
  /** How they responded — or, while undecided, what happened to the invitation email. */
  source: string;
  sourceCode: Source | null;
  invite: { sent: boolean; delivered: boolean; opened: boolean; bounced: boolean };
  /** A change the student asked for after the window closed, waiting for the Placement Officer. */
  request: { to: PStatus; label: string; at: string } | null;
  updatedAt: string;
  registration: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED';
  /** When the registration was submitted (completed). */
  submittedAt: string | null;
  completion: number;
  window: RegWindow;
};
export type ListResp = { items: Row[]; page: number; pageSize: number; total: number; pageCount: number };

export type Detail = {
  userId: string;
  name: string;
  roll: string | null;
  programme: string;
  batch: string | null;
  status: PStatus;
  label: string;
  color: string;
  reason: string;
  respondedAt: string | null;
  source: string;
  otherModules: Array<{ key: string; name: string; active: boolean }>;
  registration: { cgpa: string | null; backlogs: number; hasResume: boolean; resumeName: string | null; locations: string[] } | null;
  pendingRequest: { id: string; to: PStatus; label: string; reason: string | null; note: string | null; at: string } | null;
  history: Array<{ id: string; kind: string; title: string; meta: string }>;
  registrationState: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED';
  /** Coding analytics in one line per platform (null when no coding username was added). */
  coding: CodingSummary | null;
  completion: Completion;
  window: RegWindow;
  can: { change: boolean; remind: boolean; decideRequest: boolean; window: boolean };
};

export type Source = 'EMAIL_LINK' | 'STUDENT_APP' | 'WEB_PORTAL' | 'STAFF_ON_BEHALF' | 'BULK_UPDATE' | 'SYSTEM';
export const SOURCE_LABEL: Record<Source, string> = {
  EMAIL_LINK: 'Email link',
  STUDENT_APP: 'Student app',
  WEB_PORTAL: 'Web portal',
  STAFF_ON_BEHALF: 'Staff on behalf',
  BULK_UPDATE: 'Bulk update',
  SYSTEM: 'System',
};

/** Decisions in funnel order, with what each one means. */
export const DECISIONS: Array<{ value: PStatus; label: string; hint: string }> = [
  { value: 'NOT_DECIDED', label: 'Not decided', hint: 'Hasn’t answered yet' },
  { value: 'INTERESTED', label: 'Interested', hint: 'Said yes · not registered yet' },
  { value: 'REGISTERED', label: 'Registered', hint: 'Submitted the registration' },
  { value: 'VERIFIED', label: 'Verified', hint: 'Checked by the department' },
  { value: 'APPROVED', label: 'Approved', hint: 'Approved for drives' },
  { value: 'NOT_INTERESTED', label: 'Not interested', hint: 'Opted out of placement' },
];
/** Everyone who said yes, at any step after it. */
export const INTERESTED: PStatus[] = ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'];
export const DECISION_RANK = Object.fromEntries(DECISIONS.map((d, i) => [d.value, i])) as Record<PStatus, number>;

export const REG_LABEL: Record<Row['registration'], string> = { NOT_STARTED: 'Not started', DRAFT: 'In progress', SUBMITTED: 'Completed' };
export const REG_TONE: Record<Row['registration'], 'danger' | 'warn' | 'ok'> = { NOT_STARTED: 'danger', DRAFT: 'warn', SUBMITTED: 'ok' };
export const REG_KEY: Record<Row['registration'], string> = { NOT_STARTED: 'none', DRAFT: 'draft', SUBMITTED: 'submitted' };
export const WINDOW_RANK: Record<RegWindow['state'], number> = { OPEN: 0, SCHEDULED: 1, CLOSED: 2, NONE: 3 };
