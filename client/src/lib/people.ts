/** People directory types. */
export type Participation = { state: string; label: string; step: number; steps: number; optedOut: boolean };

export type PersonRow = {
  id: string;
  name: string;
  /** Profile photo URL. */
  image?: string | null;
  email: string;
  kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null;
  status: AccountStatus;
  code: string | null;
  programme: string;
  batch: string | null;
  degree: string | null;
  department: { code: string; name: string } | null;
  section: string | null;
  designation: string | null;
  mobile: string | null;
  roles: string[];
  degreeId?: string | null;
  departmentId?: string | null;
  /** Role keys (the Role filter's values). */
  batchId?: string | null;
  sectionId?: string | null;
  roleKeys?: string[];
  lastActiveAt: string | null;
  modules: Record<string, { access: boolean; participation: Participation | null }>;
};

export type AccountStatus = 'NOT_INVITED' | 'INVITED' | 'ACTIVE' | 'BOUNCED' | 'DISABLED';

export type Filters = {
  q?: string;
  kind?: 'STUDENT' | 'FACULTY' | 'STAFF';
  group?: 'students' | 'staff';
  degreeId?: string;
  departmentId?: string;
  sectionId?: string;
  batchId?: string;
  batchLabel?: string;
  status?: AccountStatus;
  role?: string;
  participation?: string;
  // Multi-select filters: any of the listed values.
  degreeIds?: string[];
  departmentIds?: string[];
  batchLabels?: string[];
  statuses?: AccountStatus[];
  roles?: string[];
  participations?: string[];
};

/** `signedInCounts`: of those the other filters leave, how many have signed in at least once, and how many never have. */
export type PeoplePage = { items: PersonRow[]; page: number; pageSize: number; total: number; pageCount: number; filters: Filters; signedInCounts?: { yes: number; no: number } };
export type View = { id: string; name: string; filters: Filters; builtIn?: boolean; shared?: boolean; count: number };

export type PersonDetail = {
  /** Academic structure places set on them (only these, when any). */
  places?: Array<{ degreeId: string; departmentId: string | null; batchId: string | null; sectionId: string | null; access: 'MANAGE' | 'VIEW'; label: string }>;
  id: string;
  name: string;
  image?: string | null;
  initial: string | null;
  email: string;
  mobile: string | null;
  gender: 'FEMALE' | 'MALE' | 'OTHER' | null;
  kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null;
  status: AccountStatus;
  rollNumber: string | null;
  employeeId: string | null;
  designation: string | null;
  /** Staff: full time or part time. */
  employment?: 'FULL_TIME' | 'PART_TIME' | null;
  /** Hall tasks this person can do (thing codes) — pre-fills the hall support-team picker. */
  hallThings: string[];
  admissionYear: number | null;
  invitedAt: string | null;
  activatedAt: string | null;
  lastActiveAt: string | null;
  academic: {
    degree: { id: string; shortName: string; name: string } | null;
    department: { id: string; code: string; name: string } | null;
    section: { id: string; name: string; advisor: string | null } | null;
    batch: { id: string; label: string } | null;
    semester: number | null;
    finalYear: boolean;
  };
  roles: Array<{ id: string; key: string; name: string }>;
  permissionOverrides?: { grant: string[]; revoke: string[] };
  /** Modules switched off for them (Institution core included). */
  modulesOff?: string[];
  participation: Array<{
    key: string;
    name: string;
    color: string;
    icon: string;
    access: boolean;
    detail: null | { state: string; label: string; optedOut: boolean; track: Array<{ label: string; meta: string; state: 'done' | 'current' | 'todo' }>; next?: { label: string; action: string } | null; historyHref?: string; reviewHref?: string | null; reviewLabel?: string };
  }>;
  notEnabled: string[];
  can: { edit: boolean; invite: boolean; resetPassword: boolean; deactivate: boolean };
};

export const STATUS_META: Record<AccountStatus, { label: string; color: string }> = {
  ACTIVE: { label: 'Active', color: '#2F7A4D' },
  INVITED: { label: 'Invited', color: '#1D5D52' },
  BOUNCED: { label: 'Bounced', color: '#B42318' },
  NOT_INVITED: { label: 'Not invited', color: '#A3A6AC' },
  DISABLED: { label: 'Deactivated', color: '#6B6F76' },
};
