/**
 * The 4-step placement profile a student fills after saying they're interested.
 *   1 Basic details & additional information
 *   2 Education — PG, UG, Diploma, HSSLC, SSLC (semester-wise for PG/UG/Diploma)
 *   3 Professional & projects — internships, skills, academic and other projects
 *   4 Certifications, achievements, professional links & resume
 *
 * Policy (requirements §2): almost everything is optional. A blank optional field or section never blocks
 * Next/Submit; a value that IS supplied is validated; a repeatable record that is started must be completed.
 * Files are not stored here — they live in placement_documents, addressed by a stable slot (see slotsOf).
 */
import { z } from 'zod';
import { CATALOG } from './catalog.js';
import { CODING_META, CODING_PLATFORMS, HANDLE_RE } from './codingPlatforms.js';

// Zod 4 returns .default()/.catch() values unparsed, so missing objects are coerced to {} *before* parsing
// (their fields then take their own defaults). Too-long text is an error, never silently dropped.
const asObject = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const obj = <S extends z.ZodRawShape>(shape: S) => z.preprocess(asObject, z.object(shape));
const str = (max = 200) => z.preprocess((v) => (v == null ? '' : typeof v === 'number' ? String(v) : v), z.string().trim().max(max, `Up to ${max} characters`));
const bool = (d: boolean) => z.preprocess((v) => (typeof v === 'boolean' ? v : d), z.boolean());
const uid = z.string().regex(/^[A-Za-z0-9_-]{4,32}$/);
const list = <T extends z.ZodType>(t: T, max = 20) => z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(t).max(max, `Up to ${max} entries`));
const tags = list(z.string().trim().min(1).max(60), 40);

const semester = obj({ uid, semNo: str(3), gpa: str(6), status: str(40), hasArrear: bool(false), currentArrears: str(3), totalArrears: str(3) });
const higher = (applicable: boolean) => obj({ applicable: bool(applicable), collegeName: str(160), degree: str(100), department: str(120), graduationYear: str(4), semesters: list(semester, 16) });
/**
 * When applicable: school name, year of passing, marks obtained and total marks are required; the percentage is
 * calculated from the marks (withDerived) and the marksheet is optional. Older entries may only have a percentage.
 */
const school = obj({ applicable: bool(true), schoolName: str(160), yearOfPassing: str(4), marksObtained: str(6), totalMarks: str(6), percentage: str(6) });
const internship = obj({ uid, jobTitle: str(120), companyName: str(120), location: str(120), startDate: str(10), endDate: str(10), responsibilities: str(1500), projectsWorkedOn: str(500) });
const academicProject = obj({ uid, title: str(160), description: str(1500), technologies: tags, groupOrSingle: z.preprocess((v) => (v === 'Single' || v === 'Group' ? v : ''), z.enum(['', 'Single', 'Group'])), duration: str(40), githubUrl: str(300) });
const otherProject = obj({ uid, title: str(160), description: str(1500), technologies: tags, duration: str(40), githubUrl: str(300) });
const offline = obj({ uid, name: str(160), organization: str(160), startDate: str(10), endDate: str(10) });
const online = obj({ uid, courseName: str(160), platform: str(120), startDate: str(10), endDate: str(10) });
const employability = obj({ uid, platform: str(80), score: str(10), heldOn: str(10) });
const otherAssessment = obj({ uid, name: str(120), score: str(10), heldOn: str(10) });
const achievement = obj({ uid, name: str(160), type: str(60), heldOn: str(10) });

export const profileSchema = obj({
  basic: obj({ address: str(500), dob: str(10), aadhaarNo: str(14), panNo: str(10), summary: str(1500) }),
  education: obj({ pg: higher(false), ug: higher(true), diploma: higher(false), hslc: school, sslc: school }),
  professional: obj({
    internships: list(internship),
    skills: obj({ programmingLanguages: tags, otherSkills: tags, tools: tags, areasOfInterest: tags, softSkills: tags }),
    academicProjects: list(academicProject),
    otherProjects: list(otherProject),
  }),
  certifications: obj({
    offline: list(offline, 30),
    online: list(online, 30),
    employability: list(employability, 30),
    otherAssessments: list(otherAssessment, 30),
    achievements: list(achievement, 30),
    links: obj({ linkedin: str(300), github: str(300), portfolio: str(300) }),
    /** Public usernames on coding sites — their stats are read from the profiles (coding.ts), never typed in. */
    coding: obj({ leetcode: str(60), codeforces: str(60), codechef: str(60), hackerrank: str(60), codewars: str(60), gfg: str(60) }),
  }),
});
export type Profile = z.infer<typeof profileSchema>;
export type Level = 'pg' | 'ug' | 'diploma';

/** A stored profile (already validated on write) as a complete, normalised object. Never throws. */
export function readProfile(raw: unknown, pgStudent = false): Profile {
  const fresh = !raw || typeof raw !== 'object' || !Object.keys(raw).length;
  const r = profileSchema.safeParse(fresh ? {} : raw);
  const p = r.success ? r.data : profileSchema.parse({});
  // A brand-new profile: PG students start with PG switched on.
  if (fresh && pgStudent) p.education.pg.applicable = true;
  return p;
}

// ───────────────────────────── Documents (slots) ─────────────────────────────

export type Slot = { field: string; label: string; section: string; step: 1 | 2 | 3 | 4; resume?: boolean };
const LEVEL_LABEL: Record<Level, string> = { pg: 'PG', ug: 'UG', diploma: 'Diploma' };

/** Every upload the current profile can hold. A file whose slot disappears (entry removed) is superseded. */
export function slotsOf(p: Profile): Slot[] {
  const out: Slot[] = [
    { field: 'basic.aadhaar', label: 'Aadhaar Card', section: 'Basic details', step: 1 },
    { field: 'basic.pan', label: 'PAN Card', section: 'Basic details', step: 1 },
  ];
  for (const k of ['pg', 'ug', 'diploma'] as const) {
    const lv = p.education[k];
    if (!lv.applicable) continue;
    lv.semesters.forEach((s, i) => out.push({ field: `edu.${k}.${s.uid}`, label: `${LEVEL_LABEL[k]} Semester ${s.semNo || i + 1} Marksheet`, section: 'Education', step: 2 }));
  }
  if (p.education.hslc.applicable) out.push({ field: 'edu.hslc', label: '12th Marksheet (HSSLC)', section: 'Education', step: 2 });
  if (p.education.sslc.applicable) out.push({ field: 'edu.sslc', label: '10th Marksheet (SSLC)', section: 'Education', step: 2 });
  for (const x of p.professional.internships) out.push({ field: `pro.internship.${x.uid}`, label: `Internship Certificate${x.companyName ? ` — ${x.companyName}` : ''}`, section: 'Professional', step: 3 });
  const c = p.certifications;
  for (const x of c.offline) out.push({ field: `cert.offline.${x.uid}`, label: `Certification${x.name ? ` — ${x.name}` : ''}`, section: 'Certifications', step: 4 });
  for (const x of c.online) out.push({ field: `cert.online.${x.uid}`, label: `Online Course${x.courseName ? ` — ${x.courseName}` : ''}`, section: 'Certifications', step: 4 });
  for (const x of c.employability) out.push({ field: `cert.employability.${x.uid}`, label: `Employability Assessment${x.platform ? ` — ${x.platform}` : ''}`, section: 'Certifications', step: 4 });
  for (const x of c.otherAssessments) out.push({ field: `cert.other.${x.uid}`, label: `Assessment${x.name ? ` — ${x.name}` : ''}`, section: 'Certifications', step: 4 });
  for (const x of c.achievements) out.push({ field: `cert.achievement.${x.uid}`, label: `Achievement${x.name ? ` — ${x.name}` : ''}`, section: 'Certifications', step: 4 });
  out.push({ field: 'resume', label: 'Resume', section: 'Links & resume', step: 4, resume: true });
  return out;
}

// ───────────────────────────── Semester status (derived, never chosen) ─────────────────────────────

/** A semester's status follows what the student supplied: GPA and/or marksheet. */
export function semesterStatus(gpa: string, hasMarksheet: boolean): string {
  const g = gpa.trim() !== '';
  if (g && hasMarksheet) return 'GPA & marksheet received';
  if (g) return 'Marks received';
  if (hasMarksheet) return 'Marksheet received';
  return 'Result awaited';
}

/** SSLC / HSSLC percentage = marks obtained ÷ total marks × 100 (2 decimals); '' when the marks don't add up. */
export function schoolPercentage(sc: { marksObtained: string; totalMarks: string }): string {
  const got = num(sc.marksObtained);
  const total = num(sc.totalMarks);
  if (got == null || total == null || total <= 0 || got < 0 || got > total) return '';
  return String(Math.round((got / total) * 10000) / 100);
}

/** Everything the student doesn't type: semester status (GPA + marksheet) and the SSLC/HSSLC percentage (from marks). */
export function withDerived(p: Profile, files: Set<string>): Profile {
  for (const k of ['pg', 'ug', 'diploma'] as const) for (const s of p.education[k].semesters) s.status = semesterStatus(s.gpa, files.has(`edu.${k}.${s.uid}`));
  for (const k of ['hslc', 'sslc'] as const) {
    const sc = p.education[k];
    if (sc.marksObtained || sc.totalMarks) sc.percentage = schoolPercentage(sc);
  }
  return p;
}

// ───────────────────────────── Derived values ─────────────────────────────

const num = (v: string | undefined | null) => {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** CGPA of one level — the institution's method (catalog.cgpaMethod): mean of the entered semester GPAs. */
export function levelCgpa(p: Profile, k: Level): number | null {
  const lv = p.education[k];
  if (!lv.applicable) return null;
  const g = lv.semesters.map((s) => num(s.gpa)).filter((v): v is number => v != null && v >= 0 && v <= CATALOG.gpaScale);
  if (!g.length) return null;
  return Math.round((g.reduce((a, b) => a + b, 0) / g.length) * 100) / 100;
}

/** Overall CGPA: the student's current programme — PG for PG students (falls back to UG), else UG. */
export function overallCgpa(p: Profile, pgStudent: boolean): number | null {
  return pgStudent ? levelCgpa(p, 'pg') ?? levelCgpa(p, 'ug') : levelCgpa(p, 'ug');
}

/** Arrears across applicable semesters. current = standing; history = cleared (total − current). Unknown when no semesters. */
export function arrearsOf(p: Profile): { known: boolean; current: number; total: number; history: number } {
  const sems = (['pg', 'ug', 'diploma'] as const).filter((k) => p.education[k].applicable).flatMap((k) => p.education[k].semesters);
  if (!sems.length) return { known: false, current: 0, total: 0, history: 0 };
  let current = 0;
  let total = 0;
  for (const s of sems) {
    if (!s.hasArrear) continue;
    current += num(s.currentArrears) ?? 0;
    total = Math.max(total, num(s.totalArrears) ?? 0);
  }
  total = Math.max(total, current);
  return { known: true, current, total, history: total - current };
}

export function derived(p: Profile, pgStudent: boolean) {
  return {
    pgCgpa: levelCgpa(p, 'pg'),
    ugCgpa: levelCgpa(p, 'ug'),
    diplomaCgpa: levelCgpa(p, 'diploma'),
    overallCgpa: overallCgpa(p, pgStudent),
    sslcPct: p.education.sslc.applicable ? num(p.education.sslc.percentage) : null,
    hslcPct: p.education.hslc.applicable ? num(p.education.hslc.percentage) : null,
    arrears: arrearsOf(p),
  };
}

// ───────────────────────────── Completion ─────────────────────────────

export type CompletionItem = { label: string; step: 1 | 2 | 3 | 4; done: boolean };

/**
 * How complete the registration is — a fixed checklist across the four steps (shown to the student and on
 * Participation). Everything optional in the form still counts here, so 100% means a full profile.
 */
export function completion(p: Profile, files: Set<string>, alternateEmail: string | null | undefined, pgStudent: boolean) {
  const has = (v: string) => v.trim() !== '';
  const lv = pgStudent ? 'pg' : 'ug';
  const higher = p.education[lv];
  const sems = (['pg', 'ug', 'diploma'] as const).filter((k) => p.education[k].applicable).flatMap((k) => p.education[k].semesters.map((s) => ({ k, s })));
  const schoolDone = (k: 'hslc' | 'sslc') => {
    const sc = p.education[k];
    return has(sc.schoolName) && has(sc.yearOfPassing) && ((has(sc.marksObtained) && has(sc.totalMarks)) || has(sc.percentage));
  };
  const diploma = p.education.diploma;
  const c = p.certifications;
  const items: CompletionItem[] = [
    { step: 1, label: 'Alternate email', done: !!alternateEmail?.trim() },
    { step: 1, label: 'Address', done: has(p.basic.address) },
    { step: 1, label: 'Date of birth', done: has(p.basic.dob) },
    { step: 1, label: 'Aadhaar number', done: has(p.basic.aadhaarNo) },
    { step: 1, label: 'Profile summary', done: has(p.basic.summary) },
    { step: 2, label: `${LEVEL_LABEL[lv]} semesters with GPA`, done: higher.applicable && higher.semesters.length > 0 && higher.semesters.every((s) => has(s.gpa)) },
    { step: 2, label: 'Semester marksheets', done: sems.length > 0 && sems.every(({ k, s }) => files.has(`edu.${k}.${s.uid}`)) },
    { step: 2, label: 'SSLC details', done: !p.education.sslc.applicable || schoolDone('sslc') },
    { step: 2, label: 'HSSLC or Diploma details', done: (p.education.hslc.applicable && schoolDone('hslc')) || (diploma.applicable && diploma.semesters.some((s) => has(s.gpa))) },
    { step: 3, label: 'Skills', done: p.professional.skills.programmingLanguages.length + p.professional.skills.otherSkills.length + p.professional.skills.tools.length > 0 },
    { step: 3, label: 'Projects or internships', done: [...p.professional.academicProjects, ...p.professional.otherProjects].some((x) => has(x.title)) || p.professional.internships.some((x) => has(x.jobTitle) && has(x.companyName)) },
    { step: 4, label: 'Certifications or assessments', done: [...c.offline.map((x) => x.name), ...c.online.map((x) => x.courseName), ...c.employability.map((x) => x.platform), ...c.otherAssessments.map((x) => x.name), ...c.achievements.map((x) => x.name)].some(has) },
    { step: 4, label: 'LinkedIn profile', done: has(c.links.linkedin) },
    { step: 4, label: 'Resume', done: files.has('resume') },
  ];
  const done = items.filter((x) => x.done).length;
  return { percent: Math.round((done / items.length) * 100), done, total: items.length, items };
}

/** The parts of the profile that drive eligibility — changing them after approval sends the registration back to review. */
export function eligibilityFingerprint(p: Profile): string {
  return JSON.stringify([p.education, p.certifications.employability, p.certifications.otherAssessments]);
}

// ───────────────────────────── Validation ─────────────────────────────

export type Issue = { path: string; message: string; step: 1 | 2 | 3 | 4 };

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isUrl = (v: string) => {
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};
const isYear = (v: string) => /^\d{4}$/.test(v) && Number(v) >= 1980 && Number(v) <= 2100;
const blank = (v: unknown) => v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
const started = (o: Record<string, unknown>, hasFile = false) => hasFile || Object.entries(o).some(([k, v]) => k !== 'uid' && k !== 'applicable' && typeof v !== 'boolean' && !blank(v));

/**
 * Every problem with what the student supplied. Blank optional fields are fine; invalid supplied values and
 * started-but-incomplete records are reported with the step they belong to. `files` = slots that hold a file.
 */
export function validateProfile(p: Profile, files: Set<string> = new Set()): Issue[] {
  const out: Issue[] = [];
  const add = (step: Issue['step'], path: string, message: string) => out.push({ step, path, message });
  const today = new Date().toISOString().slice(0, 10);

  // Step 1
  const b = p.basic;
  if (b.dob && (!isDate(b.dob) || b.dob >= today)) add(1, 'basic.dob', 'Enter a valid date of birth');
  if (b.aadhaarNo && !/^\d{12}$/.test(b.aadhaarNo.replace(/\s/g, ''))) add(1, 'basic.aadhaarNo', 'Aadhaar number has 12 digits');
  if (b.panNo && !/^[A-Z]{5}\d{4}[A-Z]$/.test(b.panNo.toUpperCase())) add(1, 'basic.panNo', 'PAN looks like ABCDE1234F');

  // Step 2
  const gpaMax = CATALOG.gpaScale;
  for (const k of ['pg', 'ug', 'diploma'] as const) {
    const lv = p.education[k];
    if (!lv.applicable) continue;
    const L = LEVEL_LABEL[k];
    if (lv.graduationYear && !isYear(lv.graduationYear)) add(2, `education.${k}.graduationYear`, `${L}: enter a 4-digit graduation year`);
    const seen = new Set<string>();
    lv.semesters.forEach((s, i) => {
      const at = `education.${k}.semesters.${i}`;
      const name = `${L} semester ${s.semNo || i + 1}`;
      // Every semester row added needs its number and GPA (remove the row if it doesn't apply).
      if (!s.semNo) add(2, `${at}.semNo`, `${name}: add the semester number`);
      else if (!/^\d{1,2}$/.test(s.semNo) || Number(s.semNo) < 1) add(2, `${at}.semNo`, `${name}: semester number is a positive whole number`);
      else if (seen.has(s.semNo)) add(2, `${at}.semNo`, `${L}: semester ${s.semNo} is listed twice`);
      seen.add(s.semNo);
      if (!s.gpa) add(2, `${at}.gpa`, `${name}: enter the GPA`);
      else if (num(s.gpa) == null || num(s.gpa)! < 0 || num(s.gpa)! > gpaMax) add(2, `${at}.gpa`, `${name}: GPA is between 0 and ${gpaMax}`);
      if (s.hasArrear) {
        const cur = num(s.currentArrears);
        const tot = num(s.totalArrears);
        if (s.currentArrears && (cur == null || cur < 0 || !Number.isInteger(cur))) add(2, `${at}.currentArrears`, `${name}: current arrears is a whole number`);
        if (s.totalArrears && (tot == null || tot < 0 || !Number.isInteger(tot))) add(2, `${at}.totalArrears`, `${name}: total arrears is a whole number`);
        if (cur != null && tot != null && tot < cur) add(2, `${at}.totalArrears`, `${name}: total arrears can’t be less than current arrears`);
      }
    });
  }
  for (const [k, L] of [['hslc', 'HSSLC'], ['sslc', 'SSLC']] as const) {
    const sc = p.education[k];
    if (!sc.applicable) continue;
    // Switched on → school name, year of passing, marks obtained and total marks are all needed (marksheet stays optional).
    if (!sc.schoolName) add(2, `education.${k}.schoolName`, `${L}: enter the school name`);
    if (!sc.yearOfPassing) add(2, `education.${k}.yearOfPassing`, `${L}: enter the year of passing`);
    else if (!isYear(sc.yearOfPassing)) add(2, `education.${k}.yearOfPassing`, `${L}: enter a 4-digit year of passing`);
    const got = num(sc.marksObtained);
    const total = num(sc.totalMarks);
    if (!sc.marksObtained) add(2, `education.${k}.marksObtained`, `${L}: enter the marks obtained`);
    else if (got == null || got < 0) add(2, `education.${k}.marksObtained`, `${L}: marks obtained is a number`);
    if (!sc.totalMarks) add(2, `education.${k}.totalMarks`, `${L}: enter the total marks`);
    else if (total == null || total <= 0) add(2, `education.${k}.totalMarks`, `${L}: total marks is more than 0`);
    if (got != null && total != null && total > 0 && got > total) add(2, `education.${k}.marksObtained`, `${L}: marks obtained can’t be more than the total marks`);
  }

  // Step 3
  const range = (step: Issue['step'], at: string, name: string, from: string, to: string) => {
    if (from && !isDate(from)) add(step, `${at}.startDate`, `${name}: enter a valid start date`);
    if (to && !isDate(to)) add(step, `${at}.endDate`, `${name}: enter a valid end date`);
    if (from && to && isDate(from) && isDate(to) && to < from) add(step, `${at}.endDate`, `${name}: end date is before the start date`);
  };
  p.professional.internships.forEach((x, i) => {
    const at = `professional.internships.${i}`;
    const name = `Internship ${i + 1}`;
    if (!started(x, files.has(`pro.internship.${x.uid}`))) return;
    if (!x.jobTitle) add(3, `${at}.jobTitle`, `${name}: add the job title`);
    if (!x.companyName) add(3, `${at}.companyName`, `${name}: add the company name`);
    range(3, at, name, x.startDate, x.endDate);
  });
  (['academicProjects', 'otherProjects'] as const).forEach((key) => {
    p.professional[key].forEach((x, i) => {
      const at = `professional.${key}.${i}`;
      const name = `${key === 'academicProjects' ? 'Academic project' : 'Other project'} ${i + 1}`;
      if (!started(x)) return;
      if (!x.title) add(3, `${at}.title`, `${name}: add the project title`);
      if (x.githubUrl && !isUrl(x.githubUrl)) add(3, `${at}.githubUrl`, `${name}: GitHub URL starts with https://`);
    });
  });

  // Step 4
  const c = p.certifications;
  c.offline.forEach((x, i) => {
    const at = `certifications.offline.${i}`;
    if (!started(x, files.has(`cert.offline.${x.uid}`))) return;
    if (!x.name) add(4, `${at}.name`, `Certification ${i + 1}: add the certification name`);
    range(4, at, `Certification ${i + 1}`, x.startDate, x.endDate);
  });
  c.online.forEach((x, i) => {
    const at = `certifications.online.${i}`;
    if (!started(x, files.has(`cert.online.${x.uid}`))) return;
    if (!x.courseName) add(4, `${at}.courseName`, `Online course ${i + 1}: add the course name`);
    range(4, at, `Online course ${i + 1}`, x.startDate, x.endDate);
  });
  const score = (at: string, name: string, v: string) => {
    if (v && (num(v) == null || num(v)! < 0)) add(4, `${at}.score`, `${name}: score is a number`);
  };
  c.employability.forEach((x, i) => {
    const at = `certifications.employability.${i}`;
    if (!started(x, files.has(`cert.employability.${x.uid}`))) return;
    if (!x.platform) add(4, `${at}.platform`, `Employability assessment ${i + 1}: choose the assessment`);
    score(at, `Employability assessment ${i + 1}`, x.score);
    if (x.heldOn && !isDate(x.heldOn)) add(4, `${at}.heldOn`, `Employability assessment ${i + 1}: enter a valid date`);
  });
  c.otherAssessments.forEach((x, i) => {
    const at = `certifications.otherAssessments.${i}`;
    if (!started(x, files.has(`cert.other.${x.uid}`))) return;
    if (!x.name) add(4, `${at}.name`, `Assessment ${i + 1}: add the assessment name`);
    score(at, `Assessment ${i + 1}`, x.score);
    if (x.heldOn && !isDate(x.heldOn)) add(4, `${at}.heldOn`, `Assessment ${i + 1}: enter a valid date`);
  });
  c.achievements.forEach((x, i) => {
    const at = `certifications.achievements.${i}`;
    if (!started(x, files.has(`cert.achievement.${x.uid}`))) return;
    if (!x.name) add(4, `${at}.name`, `Achievement ${i + 1}: add the achievement name`);
    if (x.heldOn && !isDate(x.heldOn)) add(4, `${at}.heldOn`, `Achievement ${i + 1}: enter a valid date`);
  });
  for (const [k, L] of [['linkedin', 'LinkedIn URL'], ['github', 'GitHub URL'], ['portfolio', 'Portfolio URL']] as const) {
    if (c.links[k] && !isUrl(c.links[k])) add(4, `certifications.links.${k}`, `${L} starts with https://`);
  }
  for (const k of CODING_PLATFORMS) {
    if (c.coding[k] && !HANDLE_RE.test(c.coding[k])) add(4, `certifications.coding.${k}`, `${CODING_META[k].name}: just the username — letters, numbers, dot, underscore or dash`);
  }
  return out;
}
