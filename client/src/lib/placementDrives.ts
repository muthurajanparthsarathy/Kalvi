/** Placement Hub — drive types (mirrors server drives.ts / eligibility.ts / workspace.ts). */
import type { CodingDetail, CodingMetric, CodingSummary } from './coding';

export type DriveStatus = 'UPCOMING' | 'ONGOING' | 'COMPLETED';
export const DRIVE_STATUS_LABEL: Record<DriveStatus, string> = { UPCOMING: 'Upcoming', ONGOING: 'Ongoing', COMPLETED: 'Completed' };
export const DRIVE_STATUS_TONE: Record<DriveStatus, 'progress' | 'ok' | 'neutral'> = { UPCOMING: 'progress', ONGOING: 'ok', COMPLETED: 'neutral' };

export type Range = { start: string; op: '' | 'gte' | 'lte' | 'between' | 'eq'; end: string };
/** `metric`: for a coding platform, which number on the student's profile counts ('' = a score the student typed). */
export type Test = { uid: string; kind: 'coding' | 'other'; name: string; op: 'gte' | 'gt' | 'eq' | 'lte'; score: string; metric?: '' | CodingMetric };
export type Criteria = {
  batchIds: string[];
  degreeIds: string[];
  departmentIds: string[];
  sslc: Range;
  hsslc: Range;
  diplomaCgpa: Range;
  overallCgpa: Range;
  arrears: { notConcerned: boolean; consider: boolean; currentSem: 'Yes' | 'No'; history: 'Yes' | 'No'; maxArrears: string };
  tests: Test[];
};
export type Schedule = { date: string; startTime: string; endTime: string; mode: string; venue: string; link: string; instructions: string; status: 'NOT_SCHEDULED' | 'SCHEDULED'; notifiedAt: string | null };
export type Round = { no: number; name: string; description: string; duration: string; schedule?: Schedule; resultsPublishedAt?: string | null };

export type DriveForm = {
  /** Package (LPA): one figure ("fixed") or a range — typed as text, blank = not disclosed. */
  basic: { companyId: string; company: string; roles: string[]; skills: string[]; driveMode: string; driveType: string; location: string; heldFrom: string; heldUntil: string; about: string; ctcKind: 'fixed' | 'range'; ctcMin: string; ctcMax: string };
  criteria: Criteria;
  rounds: Round[];
  targetCount: string;
};

export type Counts = { evaluated: number; eligible: number; ineligible: number; unable: number; finalized: number; accepted: number; declined: number; approved: number; rejected: number; flagged: number };
export type DriveRow = {
  id: string;
  code: string;
  company: string;
  /** Placement → Companies record (older drives may not have one). */
  companyId: string | null;
  /** Job roles; `role` is the same joined with commas. */
  roles: string[];
  role: string | null;
  /** Skills the drive needs (empty = its job roles' skill sets, in Skill gap). */
  skills?: string[];
  mode: string | null;
  type: string | null;
  location: string | null;
  heldFrom: string;
  heldUntil: string;
  duration: string;
  status: DriveStatus;
  /** Package in LPA (min = max for a fixed one); `package` reads "4 LPA" or "4 – 6 LPA", null = not disclosed. */
  ctcMin?: number | null;
  ctcMax?: number | null;
  package?: string | null;
  hub: boolean;
  hasJd: boolean;
  jdName: string | null;
  createdAt: string;
  counts?: Counts;
};
export type DriveDetail = DriveRow & {
  /** The linked Placement → Companies record's logo (signed URL), if it has one. */
  logoUrl: string | null;
  about: string;
  targetCount: number | null;
  criteria: Criteria;
  criteriaVersion: number;
  criteriaLines: string[];
  rounds: Array<Round & { schedule: Schedule }>;
  counts: Counts;
  can: { edit: boolean; delete: boolean; approve: boolean; manage: boolean };
};

export type Options = {
  degrees: Array<{ id: string; shortName: string; name: string; level: string }>;
  departments: Array<{ id: string; degreeId: string; code: string; name: string }>;
  batches: Array<{ id: string; degreeId: string; label: string; status: 'UPCOMING' | 'ACTIVE' | 'GRADUATED'; admissionYear: number }>;
  sections: Array<{ id: string; departmentId: string; batchId: string; name: string }>;
};

/** Filter options that exist in the data (students in this season and the viewer's scope), with counts. */
type InUseKey = 'degree' | 'department' | 'batch' | 'section' | 'registration' | 'window' | 'source' | 'reason';
/** `present` = every value in use; `counts` = faceted (each option counted against the other active filters). */
export type OptionsInUse = Options & { present: Record<InUseKey, string[]>; counts: Record<InUseKey, Record<string, number>> };

export type Preview = {
  pool: number;
  eligible: number;
  ineligible: number;
  unable: number;
  newlyEligible: number;
  noLongerEligible: number;
  target: number | null;
  shortfall: number;
  /** Editing a drive: the students whose result would differ from the saved one. */
  changes?: Array<Pick<Candidate, 'userId' | 'eligibility' | 'reason' | 'reasons' | 'nearly'>>;
};

export type Reason = { criterion: string; status: 'pass' | 'fail' | 'unknown'; text: string };
export type Eligibility = 'ELIGIBLE' | 'INELIGIBLE' | 'UNABLE_TO_ASSESS';
export const ELIG_LABEL: Record<Eligibility, string> = { ELIGIBLE: 'Eligible', INELIGIBLE: 'Ineligible', UNABLE_TO_ASSESS: 'Unable to assess' };
export const ELIG_TONE: Record<Eligibility, 'ok' | 'danger' | 'warn'> = { ELIGIBLE: 'ok', INELIGIBLE: 'danger', UNABLE_TO_ASSESS: 'warn' };
export const RESP_LABEL: Record<string, string> = { PENDING: 'Pending', ACCEPTED: 'Accepted', DECLINED: 'Declined' };
export const RESP_TONE: Record<string, 'neutral' | 'ok' | 'danger'> = { PENDING: 'neutral', ACCEPTED: 'ok', DECLINED: 'danger' };
export const STAFF_LABEL: Record<string, string> = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected' };
export const STAFF_TONE: Record<string, 'neutral' | 'ok' | 'danger'> = { PENDING: 'neutral', APPROVED: 'ok', REJECTED: 'danger' };
export const INVITE_LABEL: Record<string, string> = { NOT_INVITED: 'Not invited', SENT: 'Sent', FAILED: 'Failed' };
export const CELL_LABEL: Record<string, string> = { SELECTED: 'Selected', NOT_SELECTED: 'Not selected', NOT_ATTENDED: 'Not attended', NOT_UPDATED: 'Not updated', NOT_PARTICIPATED: 'Not participated' };
export const CELL_TONE: Record<string, 'ok' | 'danger' | 'warn' | 'neutral'> = { SELECTED: 'ok', NOT_SELECTED: 'danger', NOT_ATTENDED: 'neutral', NOT_UPDATED: 'warn', NOT_PARTICIPATED: 'neutral' };
export const OUTCOME_LABEL: Record<string, string> = { FINAL_SELECTED: 'Final selected', NOT_SELECTED: 'Not selected', NOT_PARTICIPATED: 'Not participated', IN_PROGRESS: 'In progress', '—': '—' };

/** How close Nearly eligible means (the server's NEARLY). */
export const NEARLY_WITHIN = '5%';

export type Candidate = {
  userId: string;
  name: string;
  /** Profile photo, if the student has one. */
  image?: string | null;
  roll: string | null;
  degree: string;
  department: string;
  section: string;
  batch: string;
  candidateId: string;
  eligibility: Eligibility;
  /** Ineligible, but every miss is a mark or score just past its limit. */
  nearly?: boolean;
  /** The cell marked this student eligible by hand; `reasons` still say what they miss. */
  markedAt?: string | null;
  markedBy?: string | null;
  reason: string | null;
  reasons: Reason[];
  criteriaVersion: number;
  inviteStatus: 'NOT_INVITED' | 'SENT' | 'FAILED';
  invitedAt: string | null;
  response: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  respondedAt: string | null;
  staffStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  staffReason: string | null;
  flagged: boolean;
  flagReason: string | null;
  outcome: string;
  /** Coding analytics in one line per platform (null when no coding username was added). */
  coding?: CodingSummary | null;
  /** Levels and problem types site by site, for the coding filters (eligible students only). */
  codingDetail?: CodingDetail | null;
};

export const emptyRange = (): Range => ({ start: '', op: '', end: '' });
export const emptyCriteria = (): Criteria => ({
  batchIds: [],
  degreeIds: [],
  departmentIds: [],
  sslc: emptyRange(),
  hsslc: emptyRange(),
  diplomaCgpa: emptyRange(),
  overallCgpa: emptyRange(),
  arrears: { notConcerned: true, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: '' },
  tests: [],
});
export const emptyDrive = (): DriveForm => ({
  basic: { companyId: '', company: '', roles: [], skills: [], driveMode: '', driveType: '', location: '', heldFrom: '', heldUntil: '', about: '', ctcKind: 'fixed', ctcMin: '', ctcMax: '' },
  criteria: emptyCriteria(),
  rounds: [{ no: 1, name: '', description: '', duration: '' }],
  targetCount: '',
});

// ── Package (LPA) ──

/** A typed package figure: up to 3 digits and 2 decimals, above 0 (blank is fine — not disclosed). */
export const lpaOk = (v: string) => !v.trim() || (/^\d{1,3}(\.\d{1,2})?$/.test(v.trim()) && Number(v) > 0);
/** "4 LPA" · "4 – 6 LPA" · null. */
export function packageText(min: number | null | undefined, max: number | null | undefined) {
  if (min == null) return null;
  const n = (v: number) => String(Number(v.toFixed(2)));
  return max != null && max !== min ? `${n(min)} – ${n(max)} LPA` : `${n(min)} LPA`;
}
/** The form's package as the server takes it: a fixed figure is sent as min = max. */
export function packageOf(b: DriveForm['basic']) {
  const min = b.ctcMin.trim() ? Number(b.ctcMin) : null;
  const max = b.ctcKind === 'range' && b.ctcMax.trim() ? Number(b.ctcMax) : min;
  return { ctcMin: min, ctcMax: max };
}
/** A saved drive's package as the form shows it. */
export const packageForm = (d: Pick<DriveRow, 'ctcMin' | 'ctcMax'>): Pick<DriveForm['basic'], 'ctcKind' | 'ctcMin' | 'ctcMax'> =>
  d.ctcMin == null
    ? { ctcKind: 'fixed', ctcMin: '', ctcMax: '' }
    : d.ctcMax != null && d.ctcMax !== d.ctcMin
      ? { ctcKind: 'range', ctcMin: String(d.ctcMin), ctcMax: String(d.ctcMax) }
      : { ctcKind: 'fixed', ctcMin: String(d.ctcMin), ctcMax: '' };
