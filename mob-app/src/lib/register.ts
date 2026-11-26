/**
 * The placement registration (the same 4-section form as Kalvi on the web — GET/PUT /placement/me/profile). Shapes
 * and small helpers mirror the server (Server/src/modules/placement/profile.ts, hub.ts) and the web client
 * (Client/src/lib/placementHub.ts): semester status and SSLC/HSSLC percentage are derived, never typed.
 */
import type { Tone } from './types';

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
  };
};
export type Level = 'pg' | 'ug' | 'diploma';
export const LEVEL_LABEL: Record<Level, string> = { pg: 'PG', ug: 'UG', diploma: 'Diploma' };
export const LEVEL_TITLE: Record<Level, string> = { pg: 'PG — postgraduate degree', ug: 'UG — undergraduate degree', diploma: 'Diploma' };

export type DocStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type Doc = { id: string; field: string; label: string; section: string; name: string; size: number; contentType: string; status: DocStatus; remarks: string | null; reviewedBy: string | null; reviewedAt: string | null; uploadedAt: string };
export type Issue = { path: string; message: string; step: 1 | 2 | 3 | 4 };
export type Identity = { name: string; initial: string; email: string; alternateEmail: string; phone: string; gender: string; roll: string; degree: string; degreeShort: string; level: string; department: string; departmentCode: string; section: string; batch: string };
export type ReviewStatus = 'DRAFT' | 'PENDING_VERIFICATION' | 'CHANGES_REQUIRED' | 'VERIFIED' | 'APPROVED';
export type Catalog = {
  softSkills: string[];
  assessmentPlatforms: string[];
  codingPlatforms: string[];
  achievementTypes: string[];
  gpaScale: number;
  cgpaMethod: string;
  upload: { maxMB: number; types: string[]; label: string };
  resume: { maxMB: number; types: string[]; label: string };
};
export type MyProfile = {
  participation: { status: string; label: string };
  identity: Identity;
  registration: { state: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED'; reviewStatus: ReviewStatus; reviewLabel: string; reviewNote: string | null; step: number; submittedAt: string | null; savedAt: string | null };
  profile: Profile;
  documents: Doc[];
  issues: Issue[];
  completion: { percent: number; done: number; total: number; items: { label: string; step: 1 | 2 | 3 | 4; done: boolean }[] };
  window: { state: 'OPEN' | 'SCHEDULED' | 'CLOSED' | 'NONE'; label: string; opensAt: string | null; closesAt: string | null };
  closedReason: string | null;
  canEdit: boolean;
  catalog: Catalog;
};

export const SECTIONS = [
  { n: 1, title: 'Basic details', short: 'Basic' },
  { n: 2, title: 'Education', short: 'Education' },
  { n: 3, title: 'Professional', short: 'Professional' },
  { n: 4, title: 'Certifications & resume', short: 'Certificates' },
] as const;
export type SectionNo = 1 | 2 | 3 | 4;

export const REVIEW_TONE: Record<ReviewStatus, Tone> = { DRAFT: 'neutral', PENDING_VERIFICATION: 'warn', CHANGES_REQUIRED: 'danger', VERIFIED: 'progress', APPROVED: 'ok' };
export const DOC_LABEL: Record<DocStatus, string> = { PENDING: 'In review', APPROVED: 'Approved', REJECTED: 'Rejected' };
export const DOC_TONE: Record<DocStatus, Tone> = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'danger' };
export const SEMESTER_TONE: Record<string, Tone> = { 'GPA & marksheet received': 'ok', 'Marks received': 'progress', 'Marksheet received': 'warn', 'Result awaited': 'neutral' };

/** A semester's status follows the GPA and marksheet — never chosen by hand. */
export function semesterStatus(gpa: string, hasMarksheet: boolean): string {
  const g = !!gpa?.trim();
  if (g && hasMarksheet) return 'GPA & marksheet received';
  if (g) return 'Marks received';
  if (hasMarksheet) return 'Marksheet received';
  return 'Result awaited';
}

/** SSLC / HSSLC percentage = marks obtained ÷ total marks × 100; '' when the marks don't add up. */
export function schoolPercentage(sc: Pick<School, 'marksObtained' | 'totalMarks'>): string {
  const got = sc.marksObtained?.trim() ? Number(sc.marksObtained) : NaN;
  const total = sc.totalMarks?.trim() ? Number(sc.totalMarks) : NaN;
  if (!Number.isFinite(got) || !Number.isFinite(total) || total <= 0 || got < 0 || got > total) return '';
  return String(Math.round((got / total) * 10000) / 100);
}

/** A level's CGPA while typing: mean of the valid semester GPAs. */
export function levelCgpa(semesters: Semester[], scale: number): { cgpa: number | null; counted: number } {
  const g = semesters.map((s) => (!s.gpa?.trim() ? NaN : Number(s.gpa))).filter((v) => Number.isFinite(v) && v >= 0 && v <= scale);
  return { cgpa: g.length ? Math.round((g.reduce((a, b) => a + b, 0) / g.length) * 100) / 100 : null, counted: g.length };
}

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

export const fileSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** "Aadhaar card" → "aadhaar card" for "Upload aadhaar card…", but "PAN card" stays "PAN card". */
export const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
