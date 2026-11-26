/** Placement Hub — registration types shared by the student form and the staff review (mirrors server profile.ts). */

export type Semester = { uid: string; semNo: string; gpa: string; status: string; hasArrear: boolean; currentArrears: string; totalArrears: string };
export type Higher = { applicable: boolean; collegeName: string; degree: string; department: string; graduationYear: string; semesters: Semester[] };
export type School = { applicable: boolean; schoolName: string; yearOfPassing: string; marksObtained: string; totalMarks: string; percentage: string };
export type Internship = { uid: string; jobTitle: string; companyName: string; location: string; startDate: string; endDate: string; responsibilities: string; projectsWorkedOn: string };
export type AcademicProject = { uid: string; title: string; description: string; technologies: string[]; groupOrSingle: '' | 'Single' | 'Group'; duration: string; githubUrl: string };
export type OtherProject = { uid: string; title: string; description: string; technologies: string[]; duration: string; githubUrl: string };
export type Offline = { uid: string; name: string; organization: string; startDate: string; endDate: string };
export type Online = { uid: string; courseName: string; platform: string; startDate: string; endDate: string };
export type Employability = { uid: string; platform: string; score: string; heldOn: string };
export type OtherAssessment = { uid: string; name: string; score: string; heldOn: string };
export type Achievement = { uid: string; name: string; type: string; heldOn: string };

export type Profile = {
  basic: { address: string; dob: string; aadhaarNo: string; panNo: string; summary: string };
  education: { pg: Higher; ug: Higher; diploma: Higher; hslc: School; sslc: School };
  professional: {
    internships: Internship[];
    skills: { programmingLanguages: string[]; otherSkills: string[]; tools: string[]; areasOfInterest: string[]; softSkills: string[] };
    academicProjects: AcademicProject[];
    otherProjects: OtherProject[];
  };
  certifications: {
    offline: Offline[];
    online: Online[];
    employability: Employability[];
    otherAssessments: OtherAssessment[];
    achievements: Achievement[];
    links: { linkedin: string; github: string; portfolio: string };
    /** Public usernames on coding sites — their stats are read from the profiles, never typed in (lib/coding.ts). */
    coding: { leetcode: string; codeforces: string; codechef: string; hackerrank: string; codewars: string; gfg: string };
  };
};
export type Level = 'pg' | 'ug' | 'diploma';
export const LEVEL_LABEL: Record<Level, string> = { pg: 'PG', ug: 'UG', diploma: 'Diploma' };

export type DocStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type Doc = {
  id: string;
  field: string;
  label: string;
  section: string;
  name: string;
  size: number;
  contentType: string;
  status: DocStatus;
  remarks: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  uploadedAt: string;
  supersededAt: string | null;
};
export type Slot = { field: string; label: string; section: string; step: 1 | 2 | 3 | 4; resume?: boolean };
export type Issue = { path: string; message: string; step: 1 | 2 | 3 | 4 };
export type Identity = {
  role: string;
  name: string;
  initial: string;
  email: string;
  alternateEmail: string;
  phone: string;
  gender: string;
  roll: string;
  degree: string;
  degreeShort: string;
  level: string;
  department: string;
  departmentCode: string;
  section: string;
  batch: string;
  admissionYear: string;
};
export type Derived = {
  pgCgpa: number | null;
  ugCgpa: number | null;
  diplomaCgpa: number | null;
  overallCgpa: number | null;
  sslcPct: number | null;
  hslcPct: number | null;
  arrears: { known: boolean; current: number; total: number; history: number };
};
export type Catalog = {
  semesterStatuses: string[];
  softSkills: string[];
  assessmentPlatforms: string[];
  codingPlatforms: string[];
  achievementTypes: string[];
  driveModes: string[];
  driveTypes: string[];
  roundModes: string[];
  rangeOps: Array<{ value: string; symbol: string; label: string; start: boolean; end: boolean }>;
  scoreOps: Array<{ value: string; label: string }>;
  gpaScale: number;
  cgpaMethod: string;
  upload: { maxMB: number; accept: string; label: string };
  resume: { maxMB: number; accept: string; label: string };
  jd: { maxMB: number; accept: string; label: string };
  logo: { maxMB: number; accept: string; label: string };
};
export type ReviewStatus = 'DRAFT' | 'PENDING_VERIFICATION' | 'CHANGES_REQUIRED' | 'VERIFIED' | 'APPROVED';
export type RegState = 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED';

export type MyProfile = {
  participation: { status: string; label: string };
  identity: Identity;
  registration: { state: RegState; reviewStatus: ReviewStatus; reviewLabel: string; reviewNote: string | null; step: number; submittedAt: string | null; savedAt: string | null; createdAt?: string | null };
  profile: Profile;
  documents: Doc[];
  slots: Slot[];
  issues: Issue[];
  derived: Derived;
  completion: Completion;
  window: RegWindow;
  /** Why the registration is read-only right now (window not open); null while it's open. */
  closedReason: string | null;
  canEdit: boolean;
  catalog: Catalog;
};

/** Registration window — the placement cell opens registration for a set date and time. */
export type WindowState = 'OPEN' | 'SCHEDULED' | 'CLOSED' | 'NONE';
export type RegWindow = { state: WindowState; label: string; opensAt: string | null; closesAt: string | null; setBy: string | null; setAt: string | null };
export const WINDOW_TONE: Record<WindowState, 'ok' | 'progress' | 'neutral' | 'warn'> = { OPEN: 'ok', SCHEDULED: 'progress', CLOSED: 'neutral', NONE: 'neutral' };
export type Completion = { percent: number; done: number; total: number; items: Array<{ label: string; step: 1 | 2 | 3 | 4; done: boolean }> };
/** Bar colour for a completion percentage. */
export const completionColor = (pct: number) => (pct >= 100 ? '#2F7A4D' : pct >= 60 ? '#1D5D52' : pct >= 30 ? '#B26B00' : '#B42318');

export const STEPS = [
  { n: 1, title: 'Basic details', sub: 'Basic & additional information' },
  { n: 2, title: 'Education', sub: 'PG, UG, Diploma, HSSLC, SSLC' },
  { n: 3, title: 'Professional', sub: 'Internships, skills & projects' },
  { n: 4, title: 'Certifications', sub: 'Certificates, scores, links & resume' },
] as const;

export const REVIEW_TONE: Record<ReviewStatus, 'neutral' | 'warn' | 'danger' | 'progress' | 'ok'> = {
  DRAFT: 'neutral',
  PENDING_VERIFICATION: 'warn',
  CHANGES_REQUIRED: 'danger',
  VERIFIED: 'progress',
  APPROVED: 'ok',
};
export const DOC_LABEL: Record<DocStatus, string> = { PENDING: 'Pending review', APPROVED: 'Approved', REJECTED: 'Rejected' };
export const DOC_TONE: Record<DocStatus, 'warn' | 'ok' | 'danger'> = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'danger' };

/** A semester's status follows the GPA and marksheet — never chosen by hand (mirrors server profile.semesterStatus). */
export function semesterStatus(gpa: string, hasMarksheet: boolean): string {
  const g = !!gpa?.trim();
  if (g && hasMarksheet) return 'GPA & marksheet received';
  if (g) return 'Marks received';
  if (hasMarksheet) return 'Marksheet received';
  return 'Result awaited';
}
export const SEMESTER_TONE: Record<string, 'ok' | 'progress' | 'warn' | 'neutral'> = { 'GPA & marksheet received': 'ok', 'Marks received': 'progress', 'Marksheet received': 'warn', 'Result awaited': 'neutral' };

/** SSLC / HSSLC percentage = marks obtained ÷ total marks × 100 (mirrors server profile.schoolPercentage); '' when the marks don't add up. */
export function schoolPercentage(sc: Partial<Pick<School, 'marksObtained' | 'totalMarks'>>): string {
  const got = sc.marksObtained?.trim() ? Number(sc.marksObtained) : NaN;
  const total = sc.totalMarks?.trim() ? Number(sc.totalMarks) : NaN;
  if (!Number.isFinite(got) || !Number.isFinite(total) || total <= 0 || got < 0 || got > total) return '';
  return String(Math.round((got / total) * 10000) / 100);
}

/** Overall CGPA of a level, live while typing: mean of the valid semester GPAs (the catalog's method). */
export function levelCgpa(semesters: Semester[], scale: number): { cgpa: number | null; counted: number } {
  const g = semesters.map((s) => (!s.gpa?.trim() ? NaN : Number(s.gpa))).filter((v) => Number.isFinite(v) && v >= 0 && v <= scale);
  return { cgpa: g.length ? Math.round((g.reduce((a, b) => a + b, 0) / g.length) * 100) / 100 : null, counted: g.length };
}

/** Client-generated stable id for repeatable entries (documents attach to it). */
export const newUid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const empty = {
  semester: (n = ''): Semester => ({ uid: newUid(), semNo: n, gpa: '', status: '', hasArrear: false, currentArrears: '', totalArrears: '' }),
  internship: (): Internship => ({ uid: newUid(), jobTitle: '', companyName: '', location: '', startDate: '', endDate: '', responsibilities: '', projectsWorkedOn: '' }),
  academicProject: (): AcademicProject => ({ uid: newUid(), title: '', description: '', technologies: [], groupOrSingle: '', duration: '', githubUrl: '' }),
  otherProject: (): OtherProject => ({ uid: newUid(), title: '', description: '', technologies: [], duration: '', githubUrl: '' }),
  offline: (): Offline => ({ uid: newUid(), name: '', organization: '', startDate: '', endDate: '' }),
  online: (): Online => ({ uid: newUid(), courseName: '', platform: '', startDate: '', endDate: '' }),
  employability: (): Employability => ({ uid: newUid(), platform: '', score: '', heldOn: '' }),
  otherAssessment: (): OtherAssessment => ({ uid: newUid(), name: '', score: '', heldOn: '' }),
  achievement: (): Achievement => ({ uid: newUid(), name: '', type: '', heldOn: '' }),
};

/** Blank repeatable entry with the same uid (Clear fields keeps the attached slot). */
export function cleared<T extends { uid: string }>(make: () => T, uid: string): T {
  return { ...make(), uid };
}

export const fileSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
