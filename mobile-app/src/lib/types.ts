/** Shapes the Kalvi server returns to a student (see Server/src/modules/placement/dashboard.ts, drives.ts, service.ts). */

export type Me = {
  now: string;
  kind: 'college' | 'platform' | 'none';
  personaSwitcher?: boolean;
  user: { id: string; name: string; email: string; initials: string; title?: string; kind: 'STUDENT' | 'STAFF' | string; department?: { code: string; name: string } | null };
  college: { id: string; name: string; shortName: string; code: string; brandColor: string; academicYear: string; initials: string } | null;
};

export type Tone = 'ok' | 'warn' | 'danger' | 'progress' | 'neutral';
export type DriveStatus = 'UPCOMING' | 'ONGOING' | 'COMPLETED';
export type Stage = 'RESPOND' | 'MISSED' | 'DECLINED' | 'AWAITING_APPROVAL' | 'NOT_APPROVED' | 'ON_HOLD' | 'APPROVED' | 'IN_PROGRESS' | 'FINAL_SELECTED' | 'NOT_SELECTED';
export type RoundState = 'SELECTED' | 'NOT_SELECTED' | 'CURRENT' | 'LATER' | 'NONE';
export type Schedule = { date: string; startTime: string; endTime: string; mode: string; venue: string; link: string; instructions: string; status?: string };

export type DriveBase = {
  id: string;
  code: string;
  company: string;
  companyId: string | null;
  roles: string[];
  mode: string | null;
  type: string | null;
  location: string | null;
  heldFrom: string;
  heldUntil: string;
  duration: string;
  status: DriveStatus;
  hasJd?: boolean;
};
export type StudentDrive = DriveBase & {
  stage: Stage;
  stageLabel: string;
  stageTone: Tone;
  canRespond: boolean;
  response: string;
  invitedAt?: string | null;
  selectedOn?: string | null;
  roundsCleared?: number;
  rounds: { no: number; name: string; duration?: string; state: RoundState; schedule: Schedule | null }[];
};

export type Dashboard = {
  season: { name: string } | null;
  participation: { status: string; label: string; step: number } | null;
  canRespond: boolean;
  stats: { invited: number; awaiting: number; accepted: number; approved: number; inProgress: number; selected: number; notSelected: number };
  selected: StudentDrive[];
  drives: StudentDrive[];
  actions: { key: string; tone: Tone; title: string; detail: string; href: string; cta: string }[];
  upcoming: { driveId: string; company: string; title: string; date: string; startTime: string; endTime: string; mode: string; venue: string; link: string; instructions: string }[];
  registration: {
    state: string;
    reviewStatus: string;
    reviewLabel: string;
    reviewNote: string | null;
    submittedAt: string | null;
    completion: { percent: number; done: number; total: number } | null;
    documents: { total: number; approved: number; pending: number; rejected: number };
    hasResume: boolean;
  } | null;
  academics: { overallCgpa: number | null; sslcPct: number | null; hslcPct: number | null; arrears: { known: boolean; current: number; history: number }; gpaScale: number } | null;
  otherDrives: DriveBase[];
  activity: { id: string; title: string; body: string; href: string | null; at: string; read: boolean }[];
};

export type MyPlacement = {
  season: { name: string; opensAt: string; closesAt: string; open: boolean } | null;
  student: { name: string; roll: string | null; programme: string; degreeName?: string; departmentName?: string; section?: string; batch: string; email: string; alternateEmail?: string | null };
  participation: {
    status: string;
    label: string;
    step: number;
    reason: string | null;
    respondedAt: string | null;
    history: { id: string; type: string; label: string; meta: string; at: string }[];
    completion?: { percent: number; done: number; total: number } | null;
  } | null;
};

export type MyDrives = { canRespond: boolean; invitations: StudentDrive[]; others: DriveBase[]; selected: StudentDrive[] };

export type DriveDetail = {
  drive: DriveBase & { about?: string | null; criteriaLines?: string[] };
  rounds: { no: number; name: string; description?: string; duration?: string; schedule: Schedule | null; result: string | null }[];
  me: { eligibility: string; response: string; responseLabel: string; respondedAt: string | null; staffStatus: string; staffReason: string | null; flagged: boolean } | null;
  canRespond: boolean;
};

export type Notification = { id: string; moduleKey: string | null; title: string; body: string; href: string | null; readAt: string | null; createdAt: string };
export type Details = { name: string; email: string; alternateEmail?: string | null; phone?: string | null; registerNo?: string | null; degree?: string | null; degreeShort?: string | null; department?: string | null; departmentCode?: string | null; section?: string | null; batch?: string | null };
