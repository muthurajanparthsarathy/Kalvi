/**
 * Dev only: placement demo data for Meridian College (MCE), on its existing final-year students (2023 batches).
 *   npm run demo:meridian-placement -w server            (REPLACE=1 clears Meridian's companies and drives and redoes it)
 * Also runs at the end of `demo:reset-meridian`.
 *
 * Writes rows directly — no invitation or result emails go out.
 *  - Reviewers: each department's Placement Coordinator verifies (DPC), Placement Officer Karthik confirms (PC).
 *  - The 150 final-year students: most registered and approved (marks on both sides of the drive criteria), a few
 *    waiting for verification / confirmation, sent back for changes, not interested or not decided yet.
 *  - 7 companies (Vaigai Power Systems has no drive yet); 6 drives, dated around today: two completed (every round
 *    published, offers made), two ongoing (round 1 published, round 2 being marked · invitations answered and being
 *    reviewed) and two upcoming (invited, few or no answers yet). Eligibility comes from the real rules (eligibility.ts `evaluate`).
 * Student 23cs001@meridian.edu.in (the sign-in shortcut) is approved, placed at Nilgiri Infotech and in Marina's drive.
 */
import { pathToFileURL } from 'node:url';
import type { ParticipationStatus, Prisma } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { labelsFor } from '../src/modules/placement/drives.js';
import { evaluate, headline, readCriteria } from '../src/modules/placement/eligibility.js';
import { derived, profileSchema, readProfile } from '../src/modules/placement/profile.js';

// Its own seeded sequence: the same data every run.
let state = 20261020;
const rnd = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0), state / 4294967296);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const between = (a: number, b: number, dp = 1) => Number((a + rnd() * (b - a)).toFixed(dp));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const chance = (p: number) => rnd() < p;
const shuffle = <T>(xs: T[]) => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return xs;
};

const SCHOOLS = ['DAV', 'PSBB', 'Chettinad Vidyashram', 'Velammal', 'SBOA', 'Kendriya Vidyalaya', 'St. Joseph’s'];
const CITIES = ['Chennai', 'Coimbatore', 'Madurai', 'Trichy', 'Salem', 'Erode', 'Vellore', 'Tirunelveli'];
const STREETS = ['Anna Salai', 'Gandhi Road', 'Nehru Street', 'Kamarajar Salai', 'Bharathi Nagar'];
const LANGS: Record<string, string[]> = { CSE: ['Java', 'Python', 'C++', 'JavaScript', 'TypeScript', 'Go'], IT: ['Java', 'Python', 'JavaScript', 'SQL', 'C#'], ECE: ['C', 'Embedded C', 'Python', 'Verilog'], EEE: ['C', 'MATLAB', 'Python', 'PLC'], MECH: ['C', 'Python', 'MATLAB'] };
const ROLES_FOR: Record<string, string[]> = { CSE: ['Software Engineer', 'Full Stack Developer', 'Data Analyst'], IT: ['Software Engineer', 'QA / Test Engineer', 'DevOps Engineer'], ECE: ['Design Engineer', 'Network Engineer', 'Software Engineer'], EEE: ['Design Engineer', 'Production Engineer', 'Graduate Engineer Trainee'], MECH: ['Design Engineer', 'Production Engineer', 'Graduate Engineer Trainee'] };
const REJECT_REASONS = ['Attendance below 75%', 'Did not attend the pre-placement talk', 'Disciplinary hold'];
const emptyHigher = { applicable: false, collegeName: '', degree: '', department: '', graduationYear: '', semesters: [] };

/** Where a student's marks land against the drive criteria. */
type Kind = 'strong' | 'meets' | 'lowSslc' | 'lowCgpa' | 'arrears' | 'noSslc';

function profileFor(kind: Kind, roll: string, degree: string, dept: string) {
  const sslc = kind === 'noSslc' ? null : kind === 'lowSslc' ? between(72, 79.5) : kind === 'strong' ? between(90, 98.6) : between(80.5, 97);
  const hslc = kind === 'strong' ? between(85, 97.5) : between(70, 95);
  const cgpa = kind === 'lowCgpa' ? between(5.6, 6.4, 2) : kind === 'strong' ? between(7.8, 9.4, 2) : between(6.6, 8.9, 2);
  const gpas = Array.from({ length: 6 }, () => Math.min(10, Math.max(5, cgpa + between(-0.35, 0.35, 2))));
  const arrears = kind === 'arrears' ? int(2, 3) : kind !== 'strong' && chance(0.12) ? 1 : 0;
  const latest = (i: number) => arrears > 0 && i === gpas.length - 1;
  const langs = [...new Set([pick(LANGS[dept] ?? LANGS.CSE!), pick(LANGS[dept] ?? LANGS.CSE!)])];
  return {
    basic: { dob: `2005-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`, panNo: '', address: `${int(2, 180)}, ${pick(STREETS)}, ${pick(CITIES)}`, summary: '', aadhaarNo: '' },
    education: {
      pg: emptyHigher,
      diploma: emptyHigher,
      ug: {
        applicable: true,
        collegeName: 'Meridian College of Engineering',
        degree,
        department: dept,
        graduationYear: '2027',
        semesters: gpas.map((g, i) => ({ uid: `s${i + 1}${roll.toLowerCase()}`, semNo: String(i + 1), gpa: g.toFixed(2), status: 'Marks received', hasArrear: latest(i), currentArrears: latest(i) ? String(arrears) : '', totalArrears: latest(i) ? String(arrears) : '' })),
      },
      hslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: '2023', totalMarks: '600', marksObtained: String(Math.round(hslc * 6)), percentage: String(hslc) },
      sslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: '2021', totalMarks: '500', marksObtained: sslc === null ? '' : String(Math.round(sslc * 5)), percentage: sslc === null ? '' : String(sslc) },
    },
    professional: { skills: { tools: ['Git'], softSkills: ['Teamwork', 'Communication'], otherSkills: [], areasOfInterest: [], programmingLanguages: langs }, internships: [], otherProjects: [], academicProjects: [] },
    certifications: { links: { github: '', linkedin: '', portfolio: '' }, online: [], offline: [], achievements: [], employability: [], otherAssessments: [] },
  };
}

// ── Companies ──
type CompanyDef = { name: string; about: string; industries: string[]; website: string; city: string; contact: { name: string; designation: string; email: string; phone: string } };
const COMPANIES: CompanyDef[] = [
  { name: 'Nilgiri Infotech', about: 'IT services and consulting for banks, insurers and retailers; hires freshers in large batches every year.', industries: ['IT Services'], website: 'https://nilgiri-infotech.example.com', city: 'Chennai', contact: { name: 'Revathi Sundaram', designation: 'Campus hiring manager', email: 'campus@nilgiri-infotech.example.com', phone: '+91 98401 22310' } },
  { name: 'Kaveri Software Labs', about: 'Product company building SaaS for small businesses — billing, CRM and support desks.', industries: ['Software Product'], website: 'https://kaverilabs.example.com', city: 'Chennai', contact: { name: 'Arvind Balan', designation: 'University relations lead', email: 'university@kaverilabs.example.com', phone: '+91 98402 44871' } },
  { name: 'Coromandel Motors', about: 'Commercial-vehicle maker with plants in Hosur and Oragadam.', industries: ['Automobile', 'Manufacturing'], website: 'https://coromandel-motors.example.com', city: 'Hosur', contact: { name: 'Prabhakar Iyer', designation: 'Deputy manager, talent acquisition', email: 'gethiring@coromandel-motors.example.com', phone: '+91 94430 51200' } },
  { name: 'Marina Analytics', about: 'Analytics and BI consultancy — dashboards, forecasting and data engineering.', industries: ['Consulting', 'IT Services'], website: 'https://marina-analytics.example.com', city: 'Chennai', contact: { name: 'Fathima Rizwana', designation: 'HR business partner', email: 'careers@marina-analytics.example.com', phone: '+91 99620 18834' } },
  { name: 'Palar Electronics', about: 'Designs and builds embedded controllers for power and automotive electronics.', industries: ['Electronics & Semiconductors'], website: 'https://palar-electronics.example.com', city: 'Coimbatore', contact: { name: 'Senthil Nathan', designation: 'Engineering manager', email: 'jobs@palar-electronics.example.com', phone: '+91 97890 63021' } },
  { name: 'Bayline Bank', about: 'Private-sector bank with 600 branches across South India.', industries: ['Banking, Financial Services & Insurance (BFSI)'], website: 'https://baylinebank.example.com', city: 'Chennai', contact: { name: 'Meenakshi Venkat', designation: 'Assistant vice president, HR', email: 'campus.hr@baylinebank.example.com', phone: '+91 98848 70112' } },
  { name: 'Vaigai Power Systems', about: 'Switchgear, transformers and solar EPC.', industries: ['Energy & Power', 'Core Engineering'], website: 'https://vaigaipower.example.com', city: 'Madurai', contact: { name: 'Gopinath K.', designation: 'Plant HR head', email: 'hr@vaigaipower.example.com', phone: '+91 94422 30987' } },
];

// ── Drives ──
type Crit = { depts: string[]; sslc?: string; hsslc?: string; cgpa?: string; maxArrears?: string | null };
type RoundDef = { name: string; description: string; duration: string; mode: string; venue?: string; link?: string; day: number; start: string; end: string };
type Stage = 'done' | 'marking' | 'reviewing' | 'invited' | 'justInvited';
type DriveDef = { company: string; roles: string[]; skills: string[]; from: number; until?: number; mode: string; type: string; venue: string; ctc: [number, number] | null; target: number; about: string; crit: Crit; rounds: RoundDef[]; stage: Stage; pass: number[] };
const ALL = ['CSE', 'IT', 'ECE', 'EEE', 'MECH'];
const DRIVES: DriveDef[] = [
  {
    company: 'Nilgiri Infotech', roles: ['Graduate Engineer Trainee', 'System Engineer'], skills: ['Aptitude', 'Communication', 'Java', 'SQL'], from: -35, until: -34, mode: 'Offline', type: 'Full-time', venue: 'Meridian campus', ctc: [4, 4], target: 60,
    about: 'Mass recruitment for the 2027 graduate trainee programme — open to every branch.', crit: { depts: ALL, cgpa: '6', maxArrears: '1' }, stage: 'done', pass: [0.6, 0.7],
    rounds: [
      { name: 'Aptitude test', description: 'Quantitative, logical and verbal', duration: '60 minutes', mode: 'Offline (On campus)', venue: 'Main block, Labs 1–4', day: -35, start: '09:30', end: '10:30' },
      { name: 'Technical & HR interview', description: 'Basics of the branch, a project walk-through and HR questions', duration: '30 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: -34, start: '09:00', end: '17:00' },
    ],
  },
  {
    company: 'Kaveri Software Labs', roles: ['Software Engineer', 'Full Stack Developer'], skills: ['Data structures & algorithms', 'Java', 'JavaScript', 'SQL', 'Git'], from: -21, until: -19, mode: 'Hybrid', type: 'Full-time', venue: 'Chennai', ctc: [8, 12], target: 10,
    about: 'Product engineering roles on the billing and CRM teams. Six-week onboarding bootcamp before team allocation.', crit: { depts: ['CSE', 'IT'], sslc: '85', cgpa: '7.5', maxArrears: '0' }, stage: 'done', pass: [0.5, 0.55, 0.85],
    rounds: [
      { name: 'Online coding test', description: 'Two DSA problems and MCQs', duration: '90 minutes', mode: 'Online', link: 'https://assess.kaverilabs.example.com/campus', day: -21, start: '10:00', end: '11:30' },
      { name: 'Technical interview', description: 'DSA, system basics and projects', duration: '45 minutes', mode: 'Online', link: 'https://meet.kaverilabs.example.com/tech', day: -20, start: '09:30', end: '17:30' },
      { name: 'HR interview', description: 'Fit, expectations and relocation', duration: '20 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: -19, start: '10:00', end: '15:00' },
    ],
  },
  {
    company: 'Coromandel Motors', roles: ['Design Engineer', 'Production Engineer'], skills: ['AutoCAD', 'SolidWorks', 'PLC', 'Problem solving'], from: -4, until: 2, mode: 'Offline', type: 'Full-time', venue: 'Hosur plant', ctc: [5.5, 5.5], target: 12,
    about: 'Graduate engineers for the design office and the assembly lines at Hosur.', crit: { depts: ['MECH', 'EEE'], cgpa: '6.5', maxArrears: '2' }, stage: 'marking', pass: [0.6, 0.6],
    rounds: [
      { name: 'Written test', description: 'Engineering fundamentals and aptitude', duration: '75 minutes', mode: 'Offline (On campus)', venue: 'Seminar Hall', day: -4, start: '10:00', end: '11:15' },
      { name: 'Technical interview', description: 'Core subjects and the final-year project', duration: '30 minutes', mode: 'Offline (Company premises)', venue: 'Coromandel Motors, Hosur', day: -1, start: '09:00', end: '16:00' },
    ],
  },
  {
    company: 'Marina Analytics', roles: ['Data Analyst', 'Business Analyst'], skills: ['SQL', 'Excel', 'Power BI', 'Python', 'Data analysis'], from: -1, until: 4, mode: 'Online', type: 'Full-time', venue: 'Chennai', ctc: [6, 7], target: 8,
    about: 'Analysts for client dashboards and forecasting work; SQL and Excel are a must.', crit: { depts: ['CSE', 'IT', 'ECE'], hsslc: '75', cgpa: '7', maxArrears: '1' }, stage: 'reviewing', pass: [],
    rounds: [
      { name: 'Online assessment', description: 'SQL, Excel and analytical reasoning', duration: '60 minutes', mode: 'Online', link: 'https://marina-analytics.example.com/assess', day: 2, start: '11:00', end: '12:00' },
      { name: 'Case interview', description: 'Work through a small business data case', duration: '40 minutes', mode: 'Online', link: 'https://meet.marina-analytics.example.com/case', day: 4, start: '10:00', end: '16:00' },
    ],
  },
  {
    company: 'Palar Electronics', roles: ['Design Engineer'], skills: ['Embedded C', 'IoT', 'Verilog'], from: 15, mode: 'Offline', type: 'Internship + PPO', venue: 'Meridian campus', ctc: [4.5, 6], target: 6,
    about: 'Six-month internship on embedded controllers with a pre-placement offer for those who do well.', crit: { depts: ['ECE', 'EEE'], sslc: '80', cgpa: '7', maxArrears: '0' }, stage: 'invited', pass: [],
    rounds: [
      { name: 'Technical test', description: 'Digital electronics, C and microcontrollers', duration: '60 minutes', mode: 'Offline (On campus)', venue: 'ECE lab', day: 15, start: '10:00', end: '11:00' },
      { name: 'Interview', description: 'Lab-style problem and a project discussion', duration: '30 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: 15, start: '13:00', end: '17:00' },
    ],
  },
  {
    company: 'Bayline Bank', roles: ['Management Trainee'], skills: ['Communication', 'Aptitude', 'Excel'], from: 23, mode: 'Hybrid', type: 'Full-time', venue: 'Chennai', ctc: [5, 5], target: 15,
    about: 'Management trainees for branch banking and operations; one-year rotation before posting.', crit: { depts: ALL, cgpa: '6.5', maxArrears: null }, stage: 'justInvited', pass: [],
    rounds: [
      { name: 'Online test', description: 'Aptitude, banking awareness and English', duration: '60 minutes', mode: 'Online', link: 'https://baylinebank.example.com/campus-test', day: 23, start: '10:00', end: '11:00' },
      { name: 'Group discussion', description: 'A current-affairs topic in groups of eight', duration: '20 minutes', mode: 'Offline (On campus)', venue: 'Conference Room', day: 24, start: '10:00', end: '13:00' },
      { name: 'Panel interview', description: 'With the regional HR panel', duration: '20 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: 24, start: '14:00', end: '17:00' },
    ],
  },
];
const ROLE_SKILLS: Record<string, string[]> = {
  'Software Engineer': ['Data structures & algorithms', 'Java', 'Python', 'SQL', 'Git', 'OOP'],
  'Full Stack Developer': ['JavaScript', 'TypeScript', 'React', 'Node.js', 'SQL', 'Git'],
  'Data Analyst': ['SQL', 'Excel', 'Power BI', 'Python', 'Data analysis'],
  'Design Engineer': ['AutoCAD', 'SolidWorks', 'MATLAB', 'Problem solving'],
  'Graduate Engineer Trainee': ['Aptitude', 'Communication', 'Problem solving'],
  'Management Trainee': ['Communication', 'Aptitude', 'Excel', 'Presentation'],
};

export async function seedMeridianPlacement(opts: { replace?: boolean } = {}) {
  const college = await prisma.college.findUniqueOrThrow({ where: { code: 'MCE' }, select: { id: true, timezone: true } });
  const collegeId = college.id;
  const have = await prisma.placementCompany.count({ where: { collegeId } });
  if (have && !opts.replace) {
    console.log(`  Meridian already has ${have} placement companies — run with REPLACE=1 to clear and redo them.`);
    return null;
  }
  const season = await prisma.placementSeason.findFirst({ where: { collegeId, status: 'ACTIVE' } });
  if (!season) throw new Error('Meridian has no active placement season — run demo:reset-meridian first');

  // Times: day 0 = today in the college's time zone; a date is its UTC midnight (as drives store them).
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: college.timezone }).format(new Date());
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000);
  const iso = (n: number) => day(n).toISOString().slice(0, 10);
  const at = (n: number, hhmm = '10:00', plusMin = 0) => new Date(Date.parse(`${iso(n)}T${hhmm}:00+05:30`) + plusMin * 60_000);
  const past = (d: Date) => (d.getTime() > Date.now() ? new Date(Date.now() - 60_000) : d);

  if (opts.replace) {
    await prisma.placementDrive.deleteMany({ where: { collegeId } });
    await prisma.placementCompany.deleteMany({ where: { collegeId } });
    await prisma.placementRoleSkills.deleteMany({ where: { collegeId } });
    await prisma.placementReviewer.deleteMany({ where: { collegeId } });
    await prisma.placementRegistration.deleteMany({ where: { collegeId } });
    await prisma.participationEvent.deleteMany({ where: { collegeId, participation: { seasonId: season.id } } });
    await prisma.preferenceRequest.deleteMany({ where: { collegeId } });
    await prisma.placementParticipation.updateMany({
      where: { collegeId, seasonId: season.id },
      data: { status: 'NOT_DECIDED', reasonCode: null, reasonNote: null, respondedAt: null, responseSource: null, actorId: null, registeredAt: null, verifiedAt: null, verifiedById: null, approvedAt: null, approvedById: null },
    });
  }

  // The season's opt-in opened before the earliest answers below (and closes a month from now).
  await prisma.placementSeason.update({ where: { id: season.id }, data: { windowOpensAt: at(-75, '09:00'), windowClosesAt: at(30, '18:00') } });

  // ── People ──
  const officer = await prisma.user.findUniqueOrThrow({ where: { email: 'karthik.13@meridian.edu.in' }, select: { id: true, name: true } });
  const departments = await prisma.department.findMany({ where: { collegeId }, select: { id: true, code: true, degreeId: true } });
  const degrees = await prisma.degree.findMany({ where: { collegeId }, select: { id: true, shortName: true, level: true } });
  const batches = await prisma.batch.findMany({ where: { collegeId }, select: { id: true, admissionYear: true, degreeId: true } });
  const coordinators = await prisma.user.findMany({
    where: { collegeId, deletedAt: null, userRoles: { some: { role: { OR: [{ key: 'placement_coordinator' }, { name: 'Event & Placement Coordinator' }] } } } },
    select: { id: true, name: true, departmentId: true },
    orderBy: { email: 'asc' },
  });
  const dpcOf = new Map<string, { id: string; name: string }>();
  for (const d of departments) {
    const own = coordinators.filter((c) => c.departmentId === d.id);
    if (own.length) dpcOf.set(d.id, own[0]!);
    for (const c of own.slice(0, 1)) await prisma.placementReviewer.upsert({ where: { collegeId_userId_stage: { collegeId, userId: c.id, stage: 'DPC' } }, create: { collegeId, userId: c.id, stage: 'DPC', scopes: [{ departmentId: d.id }], updatedById: officer.id }, update: { scopes: [{ departmentId: d.id }] } });
  }
  await prisma.placementReviewer.upsert({
    where: { collegeId_userId_stage: { collegeId, userId: officer.id, stage: 'PC' } },
    create: { collegeId, userId: officer.id, stage: 'PC', scopes: departments.map((d) => ({ departmentId: d.id })), updatedById: officer.id },
    update: { scopes: departments.map((d) => ({ departmentId: d.id })) },
  });
  for (const [role, skills] of Object.entries(ROLE_SKILLS)) await prisma.placementRoleSkills.upsert({ where: { collegeId_role: { collegeId, role } }, create: { collegeId, role, skills, updatedById: officer.id }, update: { skills } });

  // ── Final-year students: participation and registration ──
  const parts = await prisma.placementParticipation.findMany({
    where: { collegeId, seasonId: season.id, user: { deletedAt: null } },
    select: { id: true, userId: true, user: { select: { id: true, name: true, email: true, rollNumber: true, batchId: true, degreeId: true, departmentId: true } } },
    orderBy: { user: { rollNumber: 'asc' } },
  });
  type Plan = 'approved' | 'verified' | 'pending' | 'changes' | 'interested' | 'notInterested' | 'undecided';
  const plans: Plan[] = shuffle([...Array<Plan>(8).fill('notInterested'), ...Array<Plan>(5).fill('undecided'), ...Array<Plan>(3).fill('interested'), ...Array<Plan>(4).fill('pending'), ...Array<Plan>(3).fill('verified'), ...Array<Plan>(2).fill('changes')]);
  const NOT_INTERESTED: Array<['HIGHER_STUDIES' | 'GOVT_EXAM' | 'ENTREPRENEURSHIP' | 'GOING_ABROAD' | 'PERSONAL', string]> = [
    ['HIGHER_STUDIES', 'Preparing for GATE / M.E.'], ['HIGHER_STUDIES', 'Applying for MS abroad'], ['GOVT_EXAM', 'Preparing for TNPSC Group 1'], ['GOVT_EXAM', 'Preparing for UPSC'],
    ['ENTREPRENEURSHIP', 'Joining the family business'], ['GOING_ABROAD', 'Moving to Singapore with family'], ['PERSONAL', 'Health reasons'], ['HIGHER_STUDIES', 'MBA entrance — CAT'],
  ];
  const tally: Record<Plan, number> = { approved: 0, verified: 0, pending: 0, changes: 0, interested: 0, notInterested: 0, undecided: 0 };
  const pool: Array<{ partId: string; user: (typeof parts)[number]['user']; profile: unknown; pg: boolean; kind: Kind }> = [];
  let k = 0;
  for (const p of parts) {
    const u = p.user;
    const demo = u.email === '23cs001@meridian.edu.in';
    // About one in seven is in one of the other states; the rest are approved.
    const plan: Plan = demo ? 'approved' : chance(0.19) && k < plans.length ? plans[k++]! : 'approved';
    tally[plan]++;
    const dept = departments.find((d) => d.id === u.departmentId)!;
    const degree = degrees.find((g) => g.id === u.degreeId)!;
    const dpc = dpcOf.get(dept.id) ?? officer;
    const responded = at(int(-72, -66), '11:00', int(0, 600));
    const event = (to: ParticipationStatus, when: Date, actor: { id: string; name: string } | null, extra: Partial<Prisma.ParticipationEventUncheckedCreateInput> = {}) =>
      prisma.participationEvent.create({ data: { collegeId, participationId: p.id, type: 'status_changed', toStatus: to, source: actor ? 'WEB_PORTAL' : 'SYSTEM', actorId: actor?.id ?? null, actorName: actor?.name ?? null, createdAt: when, ...extra } });

    if (plan === 'undecided') continue;
    if (plan === 'notInterested') {
      const [reason, note] = NOT_INTERESTED[tally.notInterested - 1] ?? ['PERSONAL', ''];
      await prisma.placementParticipation.update({ where: { id: p.id }, data: { status: 'NOT_INTERESTED', reasonCode: reason, reasonNote: note, respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: u.id } });
      await event('NOT_INTERESTED', responded, u, { fromStatus: 'NOT_DECIDED', reasonCode: reason, note });
      continue;
    }
    if (plan === 'interested') {
      await prisma.placementParticipation.update({ where: { id: p.id }, data: { status: 'INTERESTED', respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: u.id } });
      await event('INTERESTED', responded, u, { fromStatus: 'NOT_DECIDED' });
      continue;
    }
    const kind: Kind = demo ? 'strong' : pick<Kind>(['strong', 'strong', 'strong', 'meets', 'meets', 'meets', 'meets', 'meets', 'lowSslc', 'lowCgpa', 'arrears', 'noSslc']);
    const profile = profileSchema.parse(profileFor(kind, u.rollNumber ?? u.id, degree.shortName, dept.code));
    const pg = degree.level === 'PG';
    const marks = derived(readProfile(profile, pg), pg);
    const registered = at(int(-64, -58), '15:00', int(0, 900));
    const verified = at(int(-56, -53), '11:00', int(0, 400));
    const approved = at(int(-51, -49), '12:00', int(0, 400));
    const status = plan === 'approved' ? 'APPROVED' : plan === 'verified' ? 'VERIFIED' : 'REGISTERED';
    const reviewStatus = plan === 'approved' ? 'APPROVED' : plan === 'verified' ? 'VERIFIED' : plan === 'changes' ? 'CHANGES_REQUIRED' : 'PENDING_VERIFICATION';
    const late = plan === 'pending' || plan === 'changes' ? at(int(-4, -1), '18:00', int(0, 200)) : registered;
    await prisma.placementParticipation.update({
      where: { id: p.id },
      data: {
        status, respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: u.id, registeredAt: late,
        ...(plan === 'approved' || plan === 'verified' ? { verifiedAt: verified, verifiedById: dpc.id } : {}),
        ...(plan === 'approved' ? { approvedAt: approved, approvedById: officer.id } : {}),
      },
    });
    await prisma.placementRegistration.create({
      data: {
        collegeId, participationId: p.id, profile: profile as unknown as Prisma.InputJsonValue, step: 4, reviewStatus,
        reviewNote: plan === 'changes' ? pick(['Upload the SSLC mark sheet — the one attached is the HSSLC sheet', 'Semester 5 GPA does not match the mark sheet; please correct it']) : null,
        cgpa: marks.overallCgpa, tenthPct: marks.sslcPct, twelfthPct: marks.hslcPct, activeBacklogs: marks.arrears.current, preferredRoles: [pick(ROLES_FOR[dept.code] ?? ROLES_FOR.CSE!)], preferredLocations: [pick(['Chennai', 'Bengaluru', 'Coimbatore', 'Hyderabad'])],
        confirmedAt: late,
        ...(plan === 'approved' || plan === 'verified' ? { detailsReviewedAt: verified, detailsReviewedById: dpc.id, verifiedAt: verified, verifiedById: dpc.id } : {}),
        ...(plan === 'approved' ? { approvedAt: approved, approvedById: officer.id } : {}),
      },
    });
    await event('INTERESTED', responded, u, { fromStatus: 'NOT_DECIDED' });
    await event('REGISTERED', late, u, { fromStatus: 'INTERESTED' });
    if (plan === 'approved' || plan === 'verified') await event('VERIFIED', verified, dpc, { fromStatus: 'REGISTERED' });
    if (plan === 'approved') {
      await event('APPROVED', approved, officer, { fromStatus: 'VERIFIED' });
      pool.push({ partId: p.id, user: u, profile, pg, kind });
    }
  }
  console.log(`  Final year: ${Object.entries(tally).map(([k, n]) => `${n} ${k}`).join(', ')}`);

  // ── Companies ──
  const companyId = new Map<string, string>();
  for (const [i, c] of COMPANIES.entries()) {
    const row = await prisma.placementCompany.create({
      data: {
        collegeId, name: c.name, about: c.about, industries: c.industries, industry: c.industries.join(', '), website: c.website,
        contacts: [{ uid: `c${i}a`, name: c.contact.name, designation: c.contact.designation, primaryEmail: c.contact.email, primaryPhone: c.contact.phone, secondaryEmail: '', secondaryPhone: '', isPrimary: true }],
        contactName: c.contact.name, primaryEmail: c.contact.email, primaryPhone: c.contact.phone, city: c.city, state: 'Tamil Nadu', country: 'India', createdById: officer.id, createdAt: at(-70 + i * 3),
      },
    });
    companyId.set(c.name, row.id);
  }

  // ── Drives and their candidates ──
  const L = await labelsFor(collegeId);
  const deptId = (code: string) => departments.find((d) => d.code === code)!.id;
  const finalBatches = batches.filter((b) => b.admissionYear === 2023).map((b) => b.id);
  const range = (v?: string) => (v ? { start: v, op: 'gte', end: '' } : { start: '', op: '', end: '' });
  const summary: string[] = [];
  const demoUser = pool.find((x) => x.user.email === '23cs001@meridian.edu.in')?.user.id;
  for (const d of DRIVES) {
    const depts = d.crit.depts.map(deptId);
    const criteria = {
      batchIds: finalBatches, degreeIds: [...new Set(departments.filter((x) => depts.includes(x.id)).map((x) => x.degreeId))], departmentIds: depts,
      sslc: range(d.crit.sslc), hsslc: range(d.crit.hsslc), diplomaCgpa: range(), overallCgpa: range(d.crit.cgpa),
      arrears: d.crit.maxArrears == null ? { notConcerned: true, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: '' } : { notConcerned: false, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: d.crit.maxArrears },
      tests: [],
    };
    // The drive was put up (and its eligible students invited) on `invited`, before today; answers and staff reviews
    // came in between then and the drive (or today, whichever is first).
    const invited = d.stage === 'justInvited' ? -1 : Math.min(d.from - 10, -6);
    const lastAnswer = Math.min(d.from - 1, 0);
    const between2 = (lo: number, hi: number, hhmm: string) => past(at(lo, hhmm, int(0, Math.max(0, hi - lo) * 1440)));
    const opens = at(invited, '10:00');
    const published = (r: RoundDef) => at(r.day, r.end, 90).toISOString();
    const nRounds = d.rounds.length;
    const publishedRounds = d.stage === 'done' ? nRounds : d.stage === 'marking' ? 1 : 0;
    const rounds = d.rounds.map((r, i) => ({
      no: i + 1, name: r.name, description: r.description, duration: r.duration,
      schedule: { date: iso(r.day), startTime: r.start, endTime: r.end, mode: r.mode, venue: r.venue ?? '', link: r.link ?? '', instructions: r.mode.startsWith('Offline') ? 'Bring your college ID card and two copies of your resume' : 'Join 10 minutes early with your camera on', status: 'SCHEDULED', notifiedAt: at(Math.min(r.day - 3, invited), '17:00').toISOString() },
      resultsPublishedAt: i < publishedRounds ? published(r) : null,
    }));
    const drive = await prisma.placementDrive.create({
      data: {
        collegeId, company: d.company, companyId: companyId.get(d.company)!, roles: d.roles, role: d.roles.join(', '), skills: d.skills,
        driveDate: day(d.from), heldUntil: d.until != null ? day(d.until) : null, venue: d.venue, status: 'OPEN',
        opensAt: opens, departmentCodes: d.crit.depts, driveMode: d.mode, driveType: d.type, about: d.about,
        criteria, criteriaVersion: 1, rounds, targetCount: d.target, ctcMin: d.ctc?.[0] ?? null, ctcMax: d.ctc?.[1] ?? null, createdById: officer.id, createdAt: at(invited - 3, '11:00'),
      },
    });
    const rules = readCriteria(drive.criteria);
    const t = { eligible: 0, accepted: 0, approved: 0, offers: 0 };
    for (const s of pool) {
      const u = s.user;
      const ev = evaluate({ batchId: u.batchId, degreeId: u.degreeId, departmentId: u.departmentId, pgStudent: s.pg }, readProfile(s.profile, s.pg), rules, L);
      const eligible = ev.result === 'ELIGIBLE';
      const demo = u.id === demoUser && (d.company === 'Nilgiri Infotech' || d.company === 'Marina Analytics');
      const answerRate = { done: 0.92, marking: 0.9, reviewing: 0.7, invited: 0.3, justInvited: 0 }[d.stage];
      const r = rnd();
      const response = !eligible ? 'PENDING' : demo ? 'ACCEPTED' : r < answerRate * 0.88 ? 'ACCEPTED' : r < answerRate ? 'DECLINED' : 'PENDING';
      const reviewRate = { done: 1, marking: 1, reviewing: 0.55, invited: 0, justInvited: 0 }[d.stage];
      const r2 = rnd();
      const staffStatus = response !== 'ACCEPTED' ? 'PENDING' : demo || r2 < reviewRate * 0.93 ? 'APPROVED' : r2 < reviewRate ? 'REJECTED' : 'PENDING';
      // Round results: published rounds carry `notified`; in a marking drive the next round's marks are drafts.
      const results: Record<string, Record<string, string>> = {};
      if (staffStatus === 'APPROVED' && publishedRounds > 0) {
        const absent = !demo && chance(0.04);
        for (let i = 0; i < nRounds; i++) {
          const no = String(i + 1);
          const strong = s.kind === 'strong' ? 0.15 : 0;
          const sel = demo || rnd() < Math.min(0.97, (d.pass[i] ?? 0.6) + strong);
          const result = i === 0 && absent ? 'NOT_ATTENDED' : sel ? 'SELECTED' : 'NOT_SELECTED';
          const last = i === nRounds - 1;
          const mark: Record<string, string> = {
            result, score: result === 'NOT_ATTENDED' ? '' : String(sel ? int(62, 96) : int(25, 58)),
            remarks: result === 'NOT_ATTENDED' ? 'Absent' : sel ? pick(['Good', 'Clear basics', 'Confident', 'Strong problem solving', '']) : pick(['Below cut-off', 'Weak fundamentals', 'Needs more practice', '']),
            updatedAt: published(d.rounds[i]!),
          };
          if (sel && last) Object.assign(mark, { role: pick(d.roles), ctc: String(d.ctc ? (d.ctc[0] + d.ctc[1]) / 2 : '') });
          if (i < publishedRounds) results[no] = { ...mark, notified: result };
          else if (d.stage === 'marking' && chance(0.7) && !demo) results[no] = { ...mark, updatedAt: past(at(-1, '16:00')).toISOString() };
          if (result !== 'SELECTED' || i >= publishedRounds) break;
          if (last) t.offers++;
        }
      }
      const invitedAt = at(invited, '10:30', int(0, 30));
      await prisma.placementDriveCandidate.create({
        data: {
          collegeId, driveId: drive.id, participationId: s.partId, userId: u.id,
          eligibility: ev.result, reasons: ev.reasons as unknown as Prisma.InputJsonValue, reason: headline(ev.reasons), criteriaVersion: 1, evaluatedAt: invitedAt,
          inviteStatus: eligible ? 'SENT' : 'NOT_INVITED', invitedAt: eligible ? invitedAt : null,
          response, respondedAt: response === 'PENDING' ? null : between2(invited + 1, lastAnswer - 2, '09:00'),
          staffStatus, staffReason: staffStatus === 'REJECTED' ? pick(REJECT_REASONS) : null,
          reviewedAt: staffStatus === 'PENDING' ? null : between2(lastAnswer - 1, lastAnswer - 1, '11:00'), reviewedById: staffStatus === 'PENDING' ? null : officer.id,
          results: results as Prisma.InputJsonValue, createdAt: invitedAt,
        },
      });
      if (eligible) t.eligible++;
      if (response === 'ACCEPTED') t.accepted++;
      if (staffStatus === 'APPROVED') t.approved++;
    }
    await prisma.placementDrive.update({ where: { id: drive.id }, data: { appliedCount: t.accepted } });
    summary.push(`${d.company}: ${t.eligible} eligible, ${t.accepted} accepted, ${t.approved} approved${t.offers ? `, ${t.offers} offers` : ''}`);
  }
  for (const line of summary) console.log(`  ${line}`);
  return { companies: COMPANIES.length, drives: DRIVES.length, ...tally };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo data in production.');
    process.exit(1);
  }
  seedMeridianPlacement({ replace: process.env.REPLACE === '1' })
    .then(() => console.log('Done.'))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
