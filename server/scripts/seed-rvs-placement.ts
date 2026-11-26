/**
 * Dev only: placement demo data for RVS College (RC), on 80 of its own students — everyone in the season's batches.
 *   npm run demo:rvs-placement -w server            (REPLACE=1 clears RVS's placement data and redoes it)
 *
 * Writes rows directly — no invitation or result emails go out.
 *  - Season 2026–27 for B.E. 2024–2028, M.E. / MCA / MBA 2025–2027 and M.E. / MCA 2026–2028 (the 80 students);
 *    nobody else is in those batches, so the season never invites anyone else.
 *  - Every student was invited; most said interested, registered with a full profile (marks, skills, projects,
 *    internships, certifications) and were verified by their department's DPC reviewer and confirmed by its PC reviewer
 *    (the College Admin where either isn't set). 12 registered late and are still being reviewed: 7 wait for DPC
 *    verification, 5 for PC confirmation (none is in a drive yet). 3 are interested but haven't registered; 6 aren't
 *    interested. Priya (24BCS001, the student sign-in to try) hasn't decided yet: invited and reminded twice, no answer.
 *  - 8 companies (Kodai Consulting Group has no drive yet); 7 drives dated around today: three completed (every round
 *    published, offers made), one being marked (round 1 published), one reviewing answers, and two upcoming.
 *    Eligibility comes from the real rules (eligibility.ts `evaluate`); results are Selected / Not selected /
 *    Not attended round by round.
 */
import { pathToFileURL } from 'node:url';
import type { NotInterestedReason, ParticipationStatus, Prisma } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { positionOf } from '../src/core/academic.js';
import { hashToken, newToken } from '../src/lib/crypto.js';
import { CATALOG } from '../src/modules/placement/catalog.js';
import { labelsFor } from '../src/modules/placement/drives.js';
import { evaluate, headline, readCriteria } from '../src/modules/placement/eligibility.js';
import { derived, profileSchema, readProfile } from '../src/modules/placement/profile.js';

// Its own seeded sequence (mulberry32 — a plain LCG ties each student's draws to the last one's): the same data every run.
let state = 20261027;
const rnd = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const between = (a: number, b: number, dp = 1) => Number((a + rnd() * (b - a)).toFixed(dp));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const some = <T>(xs: readonly T[], n: number): T[] => shuffle([...xs]).slice(0, n);
const chance = (p: number) => rnd() < p;
const shuffle = <T>(xs: T[]) => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return xs;
};

/** The season's batches: degree short name and admission year. */
const SEASON_BATCHES: Array<[string, number]> = [['B.E.', 2024], ['M.E.', 2025], ['MCA', 2025], ['MBA', 2025], ['M.E.', 2026], ['MCA', 2026]];
const OFFICER_EMAIL = 'roobankr5@gmail.com';
/** The student to sign in as and try Placement from the start: invited, not decided yet. */
const UNDECIDED_EMAIL = 'priya.24bcs001@rvscollege.test';

// ── Student profiles ──
/** A department's subject, by its code (B.E. and M.E. share codes). */
type Subject = 'CSE' | 'EEE' | 'ECE' | 'MECH' | 'MCA' | 'MBA';
const SUBJECT: Record<string, Subject> = { CX: 'CSE', EX: 'EEE', EX2: 'ECE', MX: 'MECH', CA: 'MCA', MBA: 'MBA' };
const FULL_NAME: Record<Subject, string> = {
  CSE: 'Computer Science and Engineering', EEE: 'Electrical and Electronics Engineering', ECE: 'Electronics and Communication Engineering',
  MECH: 'Mechanical Engineering', MCA: 'Computer Applications', MBA: 'Management Studies',
};
const SCHOOLS = ['DAV Matriculation', 'PSBB', 'Velammal Matriculation', 'SBOA School', 'Kendriya Vidyalaya', 'St. Joseph’s Higher Secondary', 'Bharathi Vidya Bhavan', 'Government Higher Secondary School'];
const CITIES: Array<[string, string]> = [['Chennai', '600040'], ['Coimbatore', '641004'], ['Madurai', '625002'], ['Trichy', '620017'], ['Salem', '636007'], ['Erode', '638011'], ['Vellore', '632006'], ['Tirunelveli', '627002'], ['Thanjavur', '613001']];
const STREETS = ['Anna Salai', 'Gandhi Road', 'Nehru Street', 'Kamarajar Salai', 'Bharathi Nagar', 'VOC Street', 'Periyar Nagar', 'Raja Street'];
const UG_COLLEGES = ['PSG College of Technology', 'Thiagarajar College of Engineering', 'Government College of Technology, Coimbatore', 'Kumaraguru College of Technology', 'Sri Krishna College of Engineering'];
const ARTS_COLLEGES = ['Madras Christian College', 'Loyola College', 'Bishop Heber College', 'PSG College of Arts & Science', 'The American College'];
/** MCA / MBA students' bachelor's: [degree, department]. */
const UG_FOR: Record<'MCA' | 'MBA', Array<[string, string]>> = {
  MCA: [['B.Sc.', 'Computer Science'], ['BCA', 'Computer Applications'], ['B.Sc.', 'Information Technology']],
  MBA: [['BBA', 'Business Administration'], ['B.Com', 'Commerce'], ['B.Sc.', 'Mathematics']],
};

const LANGS: Record<Subject, string[]> = { CSE: ['Java', 'Python', 'C++', 'JavaScript', 'SQL'], ECE: ['C', 'Embedded C', 'Python', 'Verilog'], EEE: ['C', 'MATLAB', 'Python'], MECH: ['C', 'Python', 'MATLAB'], MCA: ['Java', 'Python', 'JavaScript', 'SQL', 'C#'], MBA: [] };
const TOOLS: Record<Subject, string[]> = { CSE: ['Git', 'VS Code', 'Docker', 'Postman'], ECE: ['Keil', 'Proteus', 'MATLAB', 'Arduino IDE'], EEE: ['MATLAB', 'Simulink', 'AutoCAD Electrical', 'PLC'], MECH: ['AutoCAD', 'SolidWorks', 'ANSYS', 'CATIA'], MCA: ['Git', 'VS Code', 'Postman', 'MySQL Workbench'], MBA: ['Excel', 'Power BI', 'Tally', 'Google Analytics'] };
const OTHER: Record<Subject, string[]> = { CSE: ['React', 'Node.js', 'Data structures & algorithms', 'Machine learning'], ECE: ['IoT', 'PCB design', 'Digital electronics'], EEE: ['Power electronics', 'Electrical machines', 'Solar PV design'], MECH: ['GD&T', 'Manufacturing processes', 'Thermal analysis'], MCA: ['React', 'Spring Boot', 'Data analysis'], MBA: ['Financial analysis', 'Digital marketing', 'Market research', 'Data analysis'] };
const INTEREST: Record<Subject, string[]> = { CSE: ['Web development', 'Machine learning', 'Cloud computing', 'Cyber security'], ECE: ['Embedded systems', 'IoT', 'VLSI', 'Communication systems'], EEE: ['Power systems', 'Electric vehicles', 'Renewable energy'], MECH: ['Product design', 'Manufacturing', 'Automobile engineering'], MCA: ['Full stack development', 'Data analytics', 'Mobile apps'], MBA: ['Finance', 'Marketing', 'Human resources', 'Business analytics'] };
const SUMMARY: Record<Subject, string> = {
  CSE: 'Computer science student who enjoys building web apps and solving problems with data structures.',
  ECE: 'Electronics student interested in embedded systems and IoT, with hands-on microcontroller projects.',
  EEE: 'Electrical engineering student interested in power systems, drives and renewable energy.',
  MECH: 'Mechanical engineering student with a liking for design, CAD and manufacturing.',
  MCA: 'Computer applications student focused on full stack development and databases.',
  MBA: 'Management student interested in finance, marketing and business analytics.',
};
const PROJECTS: Record<Subject, Array<[string, string, string[]]>> = {
  CSE: [['Campus event portal', 'A web portal for students to find and register for college events.', ['React', 'Node.js', 'PostgreSQL']], ['Crop disease detection', 'Classifies leaf images into common crop diseases.', ['Python', 'TensorFlow']], ['Library seat booking', 'Students book reading-room seats by the hour.', ['Java', 'Spring Boot', 'MySQL']]],
  ECE: [['Smart energy meter', 'Reads home power use and sends it to a phone app.', ['Embedded C', 'ESP32', 'IoT']], ['Vehicle accident alert', 'Detects a crash and sends the location by SMS.', ['Arduino', 'GSM', 'GPS']], ['FPGA traffic controller', 'A four-way junction controller on an FPGA.', ['Verilog', 'Xilinx']]],
  EEE: [['Solar MPPT charger', 'Maximum power point tracking for a 100 W panel.', ['MATLAB', 'Simulink']], ['BLDC motor speed control', 'Closed-loop speed control for an e-bike motor.', ['Embedded C', 'Power electronics']], ['Substation fault monitor', 'Monitors feeder faults and logs them.', ['PLC', 'SCADA']]],
  MECH: [['Low-cost 3D printer', 'A Cartesian printer built from salvaged parts.', ['SolidWorks', 'Arduino']], ['Brake disc thermal study', 'Thermal analysis of a ventilated brake disc.', ['ANSYS', 'CATIA']], ['Solar dryer for farm produce', 'A forced-convection solar dryer for small farmers.', ['AutoCAD', 'Fabrication']]],
  MCA: [['Online exam system', 'Timed online tests with auto-marking.', ['Java', 'Spring Boot', 'MySQL']], ['Inventory app for a pharmacy', 'Stock, expiry alerts and billing.', ['React', 'Node.js', 'MongoDB']], ['Hostel complaint tracker', 'Students raise and track hostel complaints.', ['Python', 'Django']]],
  MBA: [['Consumer survey on EV adoption', 'Survey of 200 buyers on what holds back EV purchases.', ['Excel', 'SPSS']], ['Working-capital study', 'Working-capital management at a textile firm.', ['Excel', 'Financial analysis']], ['Social media campaign analysis', 'Measured a local brand’s Instagram campaign.', ['Google Analytics', 'Power BI']]],
};
const INTERNSHIPS: Record<Subject, Array<[string, string]>> = {
  CSE: [['Software Development Intern', 'Zylker Web Studio'], ['Web Developer Intern', 'Brightline Apps']], ECE: [['Embedded Intern', 'Circuitry Labs'], ['IoT Intern', 'Smartgrid Devices']],
  EEE: [['Electrical Intern', 'Tamil Nadu Generation and Distribution substation'], ['Design Intern', 'Voltaire Switchgear']], MECH: [['Production Intern', 'Hosur Auto Components'], ['Design Intern', 'Precision Tooling Works']],
  MCA: [['Full Stack Intern', 'Brightline Apps'], ['QA Intern', 'Testwise Solutions']], MBA: [['Finance Intern', 'Kaveri Textiles'], ['Marketing Intern', 'Spice Route Foods']],
};
const COURSES: Record<Subject, Array<[string, string]>> = {
  CSE: [['Programming in Java', 'NPTEL'], ['Data Structures and Algorithms', 'NPTEL'], ['Python for Everybody', 'Coursera'], ['Cloud Practitioner Essentials', 'AWS Skill Builder']],
  ECE: [['Embedded Systems Design', 'NPTEL'], ['Introduction to IoT', 'NPTEL'], ['Digital Circuits', 'NPTEL']],
  EEE: [['Electric Vehicles', 'NPTEL'], ['Power System Analysis', 'NPTEL'], ['Solar Energy', 'Coursera']],
  MECH: [['Computer Aided Design', 'NPTEL'], ['SolidWorks Associate', 'Dassault Systèmes'], ['Manufacturing Processes', 'NPTEL']],
  MCA: [['Full Stack Web Development', 'Coursera'], ['Database Management Systems', 'NPTEL'], ['Programming in Java', 'NPTEL']],
  MBA: [['Financial Markets', 'Coursera'], ['Digital Marketing', 'Google'], ['Business Analytics with Excel', 'Coursera']],
};
const ACHIEVEMENTS: Array<[string, string]> = [['Smart India Hackathon — finalist', 'Hackathon'], ['Paper presented at the national symposium', 'Paper Presentation'], ['Inter-college coding contest — 2nd place', 'Coding Contest'], ['Zonal athletics — 400 m bronze', 'Sports'], ['College cultural fest — best anchor', 'Cultural']];
const ROLES_FOR: Record<Subject, string[]> = { CSE: ['Software Engineer', 'Full Stack Developer', 'Data Analyst'], ECE: ['Embedded Engineer', 'Software Engineer'], EEE: ['Graduate Engineer Trainee', 'Design Engineer'], MECH: ['Design Engineer', 'Production Engineer'], MCA: ['Software Engineer', 'Full Stack Developer', 'Data Analyst'], MBA: ['Management Trainee', 'Business Analyst', 'Relationship Officer'] };
const emptyHigher = { applicable: false, collegeName: '', degree: '', department: '', graduationYear: '', semesters: [] };

/** Where a student's marks land against the drive criteria. */
type Kind = 'strong' | 'meets' | 'lowSslc' | 'lowCgpa' | 'arrears' | 'noSslc';
type Student = { roll: string; name: string; subject: Subject; degree: string; pg: boolean; admission: number; done: number };

function profileFor(kind: Kind, s: Student) {
  const sslc = kind === 'noSslc' ? null : kind === 'lowSslc' ? between(62, 69.5) : kind === 'strong' ? between(90, 98.6) : between(72, 96);
  const hslc = kind === 'strong' ? between(85, 97.5) : between(66, 94);
  const cgpa = kind === 'lowCgpa' ? between(5.6, 6.3, 2) : kind === 'strong' ? between(8, 9.4, 2) : between(6.6, 8.8, 2);
  const gpas = (n: number) => Array.from({ length: n }, () => Math.min(10, Math.max(5, cgpa + between(-0.35, 0.35, 2))));
  const arrears = kind === 'arrears' ? int(1, 3) : kind !== 'strong' && chance(0.1) ? 1 : 0;
  const sems = (level: string, list: number[], withArrears: boolean) =>
    list.map((g, i) => {
      const latest = withArrears && arrears > 0 && i === list.length - 1;
      return { uid: `${level}${i + 1}${s.roll.toLowerCase()}`, semNo: String(i + 1), gpa: g.toFixed(2), status: 'Marks received', hasArrear: latest, currentArrears: latest ? String(arrears) : '', totalArrears: latest ? String(arrears) : '' };
    });
  // The current programme (here at RVS) and, for PG students, the bachelor's before it.
  const grad = s.admission + (s.pg ? 2 : 4);
  const ugYears = s.pg ? (s.degree === 'M.E.' ? 4 : 3) : 4;
  const ugFrom = s.pg ? s.admission - ugYears : s.admission;
  const here = { applicable: true, collegeName: 'RVS College', degree: s.degree, department: FULL_NAME[s.subject], graduationYear: String(grad) };
  const [ugDegree, ugDept] = s.subject === 'MCA' || s.subject === 'MBA' ? pick(UG_FOR[s.subject]) : ['B.E.', FULL_NAME[s.subject]];
  const ug = s.pg
    ? { applicable: true, collegeName: s.degree === 'M.E.' ? pick(UG_COLLEGES) : pick(ARTS_COLLEGES), degree: ugDegree, department: ugDept, graduationYear: String(s.admission), semesters: sems('u', gpas(ugYears * 2), s.done === 0) }
    : { ...here, semesters: sems('u', gpas(s.done), true) };
  const pg = s.pg ? { ...here, semesters: sems('p', gpas(s.done), true) } : emptyHigher;
  const [city, pin] = pick(CITIES);
  const langs = LANGS[s.subject].length ? some(LANGS[s.subject], int(2, 3)) : [];
  const project = pick(PROJECTS[s.subject]);
  const intern = s.done >= 2 || s.pg ? chance(s.pg ? 0.45 : 0.3) : false;
  const internship = pick(INTERNSHIPS[s.subject]);
  const courses = some(COURSES[s.subject], chance(0.65) ? int(1, 2) : 0);
  const finalYear = s.pg ? s.admission === 2025 : false;
  const halfYear = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
  return {
    basic: { dob: `${ugFrom - 18}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`, panNo: '', aadhaarNo: '', address: `${int(2, 180)}, ${pick(STREETS)}, ${city} – ${pin}, Tamil Nadu`, summary: SUMMARY[s.subject] },
    education: {
      pg,
      diploma: emptyHigher,
      ug,
      hslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: String(ugFrom), totalMarks: '600', marksObtained: String(Math.round(hslc * 6)), percentage: (Math.round(hslc * 6) / 6).toFixed(2) },
      sslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: String(ugFrom - 2), totalMarks: '500', marksObtained: sslc === null ? '' : String(Math.round(sslc * 5)), percentage: sslc === null ? '' : (Math.round(sslc * 5) / 5).toFixed(2) },
    },
    professional: {
      skills: { programmingLanguages: langs, tools: some(TOOLS[s.subject], 2), softSkills: some(CATALOG.softSkills, 2), otherSkills: some(OTHER[s.subject], int(1, 2)), areasOfInterest: some(INTEREST[s.subject], 2) },
      internships: intern
        ? [{ uid: `in${s.roll.toLowerCase()}`, jobTitle: internship[0], companyName: internship[1], location: pick(CITIES)[0], startDate: halfYear(s.pg ? s.admission : s.admission + 2, 5), endDate: halfYear(s.pg ? s.admission : s.admission + 2, 6), responsibilities: 'Worked with the team on day-to-day tasks and a small project of my own.', projectsWorkedOn: '' }]
        : [],
      academicProjects: [{ uid: `ap${s.roll.toLowerCase()}`, title: project[0], description: project[1], technologies: project[2], groupOrSingle: pick(['Group', 'Group', 'Single'] as const), duration: pick(['3 months', '4 months', '6 months']), githubUrl: '' }],
      otherProjects: [],
    },
    certifications: {
      links: { github: '', linkedin: '', portfolio: '' },
      online: courses.map(([courseName, platform], i) => ({ uid: `on${i}${s.roll.toLowerCase()}`, courseName, platform, startDate: halfYear(s.admission + (s.pg ? 0 : 1), 1), endDate: halfYear(s.admission + (s.pg ? 0 : 1), 4) })),
      offline: [],
      employability: finalYear || (!s.pg && chance(0.4)) ? [{ uid: `em${s.roll.toLowerCase()}`, platform: pick(['AMCAT', 'eLitmus', 'CoCubes', 'TCS NQT']), score: String(int(55, 92)), heldOn: halfYear(2026, int(6, 9)) }] : [],
      otherAssessments: [],
      achievements: chance(0.2) ? [((a) => ({ uid: `ac${s.roll.toLowerCase()}`, name: a[0], type: a[1], heldOn: halfYear(2026, int(1, 9)) }))(pick(ACHIEVEMENTS))] : [],
    },
  };
}

// ── Companies ──
type CompanyDef = { name: string; about: string; industries: string[]; website: string; city: string; contact: { name: string; designation: string; email: string; phone: string } };
const COMPANIES: CompanyDef[] = [
  { name: 'Thamirabarani Technologies', about: 'IT services and consulting for banks and retailers; hires freshers in large batches every year.', industries: ['IT Services'], website: 'https://thamirabarani-tech.example.com', city: 'Chennai', contact: { name: 'Lavanya Krishnan', designation: 'Campus hiring manager', email: 'campus@thamirabarani-tech.example.com', phone: '+91 98401 55120' } },
  { name: 'Kongu Softworks', about: 'Product company building billing and inventory software for small businesses.', industries: ['Software Product'], website: 'https://kongusoftworks.example.com', city: 'Coimbatore', contact: { name: 'Hari Prasad M.', designation: 'University relations lead', email: 'campus@kongusoftworks.example.com', phone: '+91 98943 21876' } },
  { name: 'Kurinji Bank', about: 'Private-sector bank with 400 branches across Tamil Nadu and Kerala.', industries: ['Banking, Financial Services & Insurance (BFSI)'], website: 'https://kurinjibank.example.com', city: 'Madurai', contact: { name: 'Nirmala Devi S.', designation: 'Assistant vice president, HR', email: 'campus.hr@kurinjibank.example.com', phone: '+91 94433 70218' } },
  { name: 'Tamarai Precision Engineering', about: 'Precision machined parts and assemblies for automotive and pump makers.', industries: ['Manufacturing', 'Core Engineering'], website: 'https://tamarai-precision.example.com', city: 'Hosur', contact: { name: 'Prakash Raman', designation: 'Plant HR manager', email: 'hr@tamarai-precision.example.com', phone: '+91 94422 81034' } },
  { name: 'Cauvery Data Labs', about: 'Analytics and BI consultancy — dashboards, forecasting and data engineering.', industries: ['Consulting', 'IT Services'], website: 'https://cauverydatalabs.example.com', city: 'Chennai', contact: { name: 'Shabana Begum', designation: 'HR business partner', email: 'careers@cauverydatalabs.example.com', phone: '+91 99620 47713' } },
  { name: 'Western Ghats Automation', about: 'Embedded controllers and automation panels for factories and farms.', industries: ['Electronics & Semiconductors'], website: 'https://wg-automation.example.com', city: 'Coimbatore', contact: { name: 'Vinoth Kumar P.', designation: 'Engineering manager', email: 'jobs@wg-automation.example.com', phone: '+91 97890 12456' } },
  { name: 'Nellai Energy Systems', about: 'Transformers, switchgear and solar EPC for utilities and industry.', industries: ['Energy & Power', 'Core Engineering'], website: 'https://nellaienergy.example.com', city: 'Tirunelveli', contact: { name: 'Muthukumar S.', designation: 'Head, talent acquisition', email: 'hr@nellaienergy.example.com', phone: '+91 94431 66092' } },
  { name: 'Kodai Consulting Group', about: 'Management consulting for family-run businesses — strategy, finance and operations.', industries: ['Consulting'], website: 'https://kodaiconsulting.example.com', city: 'Chennai', contact: { name: 'Aishwarya Raghavan', designation: 'Talent partner', email: 'talent@kodaiconsulting.example.com', phone: '+91 98840 33571' } },
];

// ── Drives ──
/** Who a drive is open to: [degree short name, admission year, department codes]. */
type Open = Array<[string, number, string[]]>;
type Crit = { open: Open; sslc?: string; hsslc?: string; cgpa?: string; maxArrears?: string | null };
type RoundDef = { name: string; description: string; duration: string; mode: string; venue?: string; link?: string; day: number; start: string; end: string };
type Stage = 'done' | 'marking' | 'reviewing' | 'invited' | 'justInvited';
type DriveDef = { company: string; roles: string[]; skills: string[]; from: number; until?: number; mode: string; type: string; venue: string; ctc: [number, number] | null; target: number; about: string; crit: Crit; rounds: RoundDef[]; stage: Stage; pass: number[] };
const DRIVES: DriveDef[] = [
  {
    company: 'Thamirabarani Technologies', roles: ['Software Engineer', 'Graduate Engineer Trainee'], skills: ['Aptitude', 'Communication', 'Java', 'SQL'], from: -32, until: -31, mode: 'Offline', type: 'Full-time', venue: 'RVS College campus', ctc: [4.5, 4.5], target: 12,
    about: 'Graduate trainee programme for the 2027 pass-outs — M.E. (CSE, ECE) and MCA.', crit: { open: [['M.E.', 2025, ['CX', 'EX2']], ['MCA', 2025, ['CA']]], cgpa: '6.5', maxArrears: '0' }, stage: 'done', pass: [0.6, 0.6, 0.85],
    rounds: [
      { name: 'Aptitude test', description: 'Quantitative, logical and verbal', duration: '60 minutes', mode: 'Offline (On campus)', venue: 'Computer Lab 1', day: -32, start: '09:30', end: '10:30' },
      { name: 'Technical interview', description: 'Programming basics, DBMS and a project walk-through', duration: '30 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: -32, start: '13:00', end: '17:00' },
      { name: 'HR interview', description: 'Fit, expectations and relocation', duration: '15 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: -31, start: '10:00', end: '13:00' },
    ],
  },
  {
    company: 'Kongu Softworks', roles: ['Software Engineer Intern', 'Full Stack Developer'], skills: ['Data structures & algorithms', 'Java', 'JavaScript', 'SQL', 'Git'], from: -20, until: -18, mode: 'Hybrid', type: 'Internship + PPO', venue: 'Coimbatore', ctc: [6, 8], target: 10,
    about: 'Six-month internship on the billing product with a pre-placement offer for those who do well.', crit: { open: [['B.E.', 2024, ['CX', 'EX2']], ['MCA', 2026, ['CA']], ['M.E.', 2026, ['CX']]], sslc: '70', cgpa: '7', maxArrears: '0' }, stage: 'done', pass: [0.55, 0.6, 0.8],
    rounds: [
      { name: 'Online coding test', description: 'Two DSA problems and MCQs', duration: '90 minutes', mode: 'Online', link: 'https://assess.kongusoftworks.example.com/campus', day: -20, start: '10:00', end: '11:30' },
      { name: 'Technical interview', description: 'DSA, OOP and projects', duration: '45 minutes', mode: 'Online', link: 'https://meet.kongusoftworks.example.com/tech', day: -19, start: '09:30', end: '17:30' },
      { name: 'HR discussion', description: 'Internship terms, stipend and the PPO', duration: '20 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: -18, start: '10:00', end: '15:00' },
    ],
  },
  {
    company: 'Kurinji Bank', roles: ['Management Trainee', 'Relationship Officer'], skills: ['Communication', 'Aptitude', 'Excel'], from: -9, until: -8, mode: 'Hybrid', type: 'Full-time', venue: 'Madurai', ctc: [4.2, 5], target: 8,
    about: 'Management trainees and relationship officers for branch banking; one-year rotation before posting.', crit: { open: [['MBA', 2025, ['MBA']], ['MCA', 2025, ['CA']]], cgpa: '6', maxArrears: null }, stage: 'done', pass: [0.65, 0.6, 0.8],
    rounds: [
      { name: 'Online test', description: 'Aptitude, banking awareness and English', duration: '60 minutes', mode: 'Online', link: 'https://kurinjibank.example.com/campus-test', day: -9, start: '10:00', end: '11:00' },
      { name: 'Group discussion', description: 'A current-affairs topic in groups of six', duration: '20 minutes', mode: 'Offline (On campus)', venue: 'Conference Room', day: -8, start: '10:00', end: '12:00' },
      { name: 'Panel interview', description: 'With the regional HR panel', duration: '20 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: -8, start: '14:00', end: '17:00' },
    ],
  },
  {
    company: 'Tamarai Precision Engineering', roles: ['Design Engineer', 'Production Engineer'], skills: ['AutoCAD', 'SolidWorks', 'Problem solving'], from: -3, until: 1, mode: 'Offline', type: 'Internship + PPO', venue: 'Hosur plant', ctc: [4, 5], target: 8,
    about: 'Plant internship in the design office and on the machining lines, with a pre-placement offer.', crit: { open: [['B.E.', 2024, ['MX', 'EX']], ['M.E.', 2025, ['MX', 'EX']], ['M.E.', 2026, ['MX']]], cgpa: '6.5', maxArrears: '1' }, stage: 'marking', pass: [0.65, 0.6],
    rounds: [
      { name: 'Written test', description: 'Engineering fundamentals and aptitude', duration: '75 minutes', mode: 'Offline (On campus)', venue: 'Seminar Hall', day: -3, start: '10:00', end: '11:15' },
      { name: 'Technical interview', description: 'Core subjects and the academic project', duration: '30 minutes', mode: 'Offline (Company premises)', venue: 'Tamarai Precision Engineering, Hosur', day: -1, start: '09:00', end: '16:00' },
    ],
  },
  {
    company: 'Cauvery Data Labs', roles: ['Data Analyst', 'Business Analyst'], skills: ['SQL', 'Excel', 'Power BI', 'Python', 'Data analysis'], from: 2, until: 3, mode: 'Online', type: 'Full-time', venue: 'Chennai', ctc: [5.5, 6.5], target: 6,
    about: 'Analysts for client dashboards and forecasting work; SQL and Excel are a must.', crit: { open: [['M.E.', 2025, ['CX']], ['MCA', 2025, ['CA']], ['MBA', 2025, ['MBA']]], hsslc: '70', cgpa: '7', maxArrears: '0' }, stage: 'reviewing', pass: [],
    rounds: [
      { name: 'Online assessment', description: 'SQL, Excel and analytical reasoning', duration: '60 minutes', mode: 'Online', link: 'https://cauverydatalabs.example.com/assess', day: 2, start: '11:00', end: '12:00' },
      { name: 'Case interview', description: 'Work through a small business data case', duration: '40 minutes', mode: 'Online', link: 'https://meet.cauverydatalabs.example.com/case', day: 3, start: '10:00', end: '16:00' },
    ],
  },
  {
    company: 'Western Ghats Automation', roles: ['Embedded Engineer Intern'], skills: ['Embedded C', 'IoT', 'PLC'], from: 12, mode: 'Offline', type: 'Internship', venue: 'RVS College campus', ctc: null, target: 8,
    about: 'Three-month internship building controllers for drip irrigation and factory panels.', crit: { open: [['B.E.', 2024, ['EX2', 'EX']], ['M.E.', 2026, ['EX2', 'EX']]], sslc: '70', cgpa: '6.5', maxArrears: '1' }, stage: 'invited', pass: [],
    rounds: [
      { name: 'Technical test', description: 'Digital electronics, C and microcontrollers', duration: '60 minutes', mode: 'Offline (On campus)', venue: 'ECE lab', day: 12, start: '10:00', end: '11:00' },
      { name: 'Interview', description: 'A lab-style problem and a project discussion', duration: '30 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: 12, start: '13:00', end: '17:00' },
    ],
  },
  {
    company: 'Nellai Energy Systems', roles: ['Graduate Engineer Trainee'], skills: ['Power systems', 'AutoCAD', 'Communication'], from: 21, mode: 'Offline', type: 'Full-time', venue: 'RVS College campus', ctc: [4.8, 4.8], target: 5,
    about: 'Graduate engineer trainees for the transformer and solar EPC divisions.', crit: { open: [['M.E.', 2025, ['EX', 'EX2', 'MX']]], cgpa: '6.5', maxArrears: '0' }, stage: 'justInvited', pass: [],
    rounds: [
      { name: 'Written test', description: 'Electrical and mechanical fundamentals', duration: '60 minutes', mode: 'Offline (On campus)', venue: 'Seminar Hall', day: 21, start: '10:00', end: '11:00' },
      { name: 'Technical & HR interview', description: 'Core subjects, the M.E. project and HR questions', duration: '30 minutes', mode: 'Offline (On campus)', venue: 'Placement cell', day: 21, start: '13:00', end: '17:00' },
    ],
  },
];
const ROLE_SKILLS: Record<string, string[]> = {
  'Software Engineer': ['Data structures & algorithms', 'Java', 'Python', 'SQL', 'Git'],
  'Software Engineer Intern': ['Data structures & algorithms', 'Java', 'SQL', 'Git'],
  'Full Stack Developer': ['JavaScript', 'React', 'Node.js', 'SQL', 'Git'],
  'Graduate Engineer Trainee': ['Aptitude', 'Communication', 'Problem solving'],
  'Management Trainee': ['Communication', 'Aptitude', 'Excel', 'Presentation'],
  'Relationship Officer': ['Communication', 'Negotiation', 'Excel'],
  'Design Engineer': ['AutoCAD', 'SolidWorks', 'MATLAB', 'Problem solving'],
  'Production Engineer': ['Manufacturing processes', 'GD&T', 'Problem solving'],
  'Data Analyst': ['SQL', 'Excel', 'Power BI', 'Python', 'Data analysis'],
  'Business Analyst': ['Excel', 'SQL', 'Data analysis', 'Communication'],
  'Embedded Engineer Intern': ['Embedded C', 'IoT', 'Digital electronics'],
};
const REJECT_REASONS = ['Attendance below 75%', 'Did not attend the pre-placement talk', 'Already holds an offer from another drive'];
const NOT_INTERESTED: Array<[NotInterestedReason, string]> = [
  ['HIGHER_STUDIES', 'Preparing for GATE / PhD admission'], ['GOVT_EXAM', 'Preparing for TNPSC Group 2'], ['HIGHER_STUDIES', 'Applying for MS abroad'],
  ['ENTREPRENEURSHIP', 'Joining the family business'], ['GOVT_EXAM', 'Preparing for bank PO exams'], ['PERSONAL', 'Health reasons'],
];

export async function seedRvsPlacement(opts: { replace?: boolean } = {}) {
  const college = await prisma.college.findUniqueOrThrow({ where: { code: 'RC' }, select: { id: true, timezone: true } });
  const collegeId = college.id;
  const [haveSeasons, haveCompanies] = await Promise.all([prisma.placementSeason.count({ where: { collegeId } }), prisma.placementCompany.count({ where: { collegeId } })]);
  if ((haveSeasons || haveCompanies) && !opts.replace) {
    console.log(`  RVS already has ${haveSeasons} placement season(s) and ${haveCompanies} companies — run with REPLACE=1 to clear and redo them.`);
    return null;
  }
  if (opts.replace) {
    // Drives (and their candidates), companies, role skills; the seasons take participations, registrations,
    // invitations and events with them.
    await prisma.placementDrive.deleteMany({ where: { collegeId } });
    await prisma.placementCompany.deleteMany({ where: { collegeId } });
    await prisma.placementRoleSkills.deleteMany({ where: { collegeId } });
    await prisma.placementSeason.deleteMany({ where: { collegeId } });
  }

  // Times: day 0 = today in the college's time zone; a date is its UTC midnight (as drives store them).
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: college.timezone }).format(new Date());
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000);
  const iso = (n: number) => day(n).toISOString().slice(0, 10);
  const at = (n: number, hhmm = '10:00', plusMin = 0) => new Date(Date.parse(`${iso(n)}T${hhmm}:00+05:30`) + plusMin * 60_000);
  const past = (d: Date) => (d.getTime() > Date.now() ? new Date(Date.now() - 60_000) : d);

  // ── Structure and people ──
  const officer = await prisma.user.findFirstOrThrow({ where: { collegeId, email: OFFICER_EMAIL, deletedAt: null }, select: { id: true, name: true } });
  // Each department's DPC reviewer (Placement → DPC & PC reviewers) verifies its students and its PC reviewer confirms
  // them; nobody set → the College Admin.
  const reviewerOf = async (stage: 'DPC' | 'PC') => {
    const m = new Map<string, { id: string; name: string }>();
    for (const r of await prisma.placementReviewer.findMany({ where: { collegeId, stage, user: { deletedAt: null } }, select: { scopes: true, user: { select: { id: true, name: true } } } }))
      for (const c of Array.isArray(r.scopes) ? (r.scopes as Array<{ departmentId?: string }>) : []) if (c.departmentId && !m.has(c.departmentId)) m.set(c.departmentId, r.user);
    return m;
  };
  const [dpcOf, pcOf] = await Promise.all([reviewerOf('DPC'), reviewerOf('PC')]);
  const departments = await prisma.department.findMany({ where: { collegeId }, select: { id: true, code: true, degreeId: true } });
  const degrees = await prisma.degree.findMany({ where: { collegeId }, select: { id: true, shortName: true, level: true, durationYears: true } });
  const batches = await prisma.batch.findMany({ where: { collegeId }, include: { degree: { select: { shortName: true, durationYears: true } }, terms: true } });
  const batchOf = (degree: string, year: number) => {
    const b = batches.find((x) => x.degree.shortName === degree && x.admissionYear === year);
    if (!b) throw new Error(`No ${degree} ${year} batch in RVS`);
    return b;
  };
  const seasonBatches = SEASON_BATCHES.map(([g, y]) => batchOf(g, y));
  const students = await prisma.user.findMany({
    where: { collegeId, kind: 'STUDENT', deletedAt: null, batchId: { in: seasonBatches.map((b) => b.id) } },
    select: { id: true, name: true, email: true, rollNumber: true, batchId: true, degreeId: true, departmentId: true },
    orderBy: { rollNumber: 'asc' },
  });
  if (students.length !== 80) console.log(`  Note: ${students.length} students in the season's batches (expected 80).`);

  // ── Season: the opt-in opened on 1 August-ish and closes a month from now ──
  const season = await prisma.placementSeason.create({
    data: { collegeId, name: '2026–27', eligibleBatchIds: seasonBatches.map((b) => b.id), windowOpensAt: at(-88, '09:00'), windowClosesAt: at(34, '18:00'), reminderDays: [3, 7], reminderBeforeClose: 2, status: 'ACTIVE', createdAt: at(-90, '11:00') },
  });

  // ── Vocabulary: industries, job roles and skills the companies and drives use; each job role's skills ──
  const vocab: Array<[string, string[]]> = [
    ['industry', [...new Set(COMPANIES.flatMap((c) => c.industries))]],
    ['job_role', [...new Set(DRIVES.flatMap((d) => d.roles))]],
    ['skill', [...new Set([...DRIVES.flatMap((d) => d.skills), ...Object.values(ROLE_SKILLS).flat()])]],
  ];
  for (const [kind, labels] of vocab) {
    const have = new Set((await prisma.fieldOption.findMany({ where: { collegeId, kind }, select: { label: true } })).map((x) => x.label.trim().toLowerCase()));
    const fresh = labels.filter((l) => !have.has(l.toLowerCase()));
    if (fresh.length) await prisma.fieldOption.createMany({ data: fresh.map((label, i) => ({ collegeId, kind, label, sortOrder: have.size + i, createdById: officer.id })) });
  }
  for (const [role, skills] of Object.entries(ROLE_SKILLS)) await prisma.placementRoleSkills.upsert({ where: { collegeId_role: { collegeId, role } }, create: { collegeId, role, skills, updatedById: officer.id }, update: { skills } });

  // ── The 80 students: invited, answered, registered and approved (or not) ──
  // pending = registered lately, waiting for DPC verification; verified = waiting for PC confirmation. Neither is in a
  // drive yet — a registration joins the open drives when it's confirmed.
  type Plan = 'approved' | 'verified' | 'pending' | 'interested' | 'notInterested' | 'undecided';
  const PLANNED: Array<[Plan, number]> = [['notInterested', NOT_INTERESTED.length], ['interested', 3], ['pending', 7], ['verified', 5]];
  const plans: Plan[] = shuffle([...PLANNED.flatMap(([p, n]) => Array<Plan>(n).fill(p)), ...Array<Plan>(Math.max(0, students.length - PLANNED.reduce((a, [, n]) => a + n, 0))).fill('approved')]);
  const tally: Record<Plan, number> = { approved: 0, verified: 0, pending: 0, interested: 0, notInterested: 0, undecided: 0 };
  const pool: Array<{ partId: string; user: (typeof students)[number]; profile: unknown; pg: boolean; kind: Kind }> = [];
  const invitedAt = at(-88, '10:00');
  for (const [i, u] of students.entries()) {
    const plan: Plan = u.email === UNDECIDED_EMAIL ? 'undecided' : (plans[i] ?? 'approved');
    const dept = departments.find((d) => d.id === u.departmentId)!;
    const degree = degrees.find((g) => g.id === u.degreeId)!;
    const batch = batches.find((b) => b.id === u.batchId)!;
    const subject = SUBJECT[dept.code] ?? 'CSE';
    const pg = degree.level === 'PG';
    const dpc = dpcOf.get(dept.id) ?? officer;
    const pc = pcOf.get(dept.id) ?? officer;
    const sent = new Date(invitedAt.getTime() + int(0, 40) * 60_000);
    const responded = at(int(-86, -76), '11:00', int(0, 600));
    const event = (type: string, when: Date, to: ParticipationStatus | null, from: ParticipationStatus | null, actor: { id: string; name: string } | null, extra: Partial<Prisma.ParticipationEventCreateManyParticipationInput> = {}) => ({
      collegeId, type, toStatus: to, fromStatus: from, source: (actor ? 'WEB_PORTAL' : 'SYSTEM') as 'WEB_PORTAL' | 'SYSTEM', actorId: actor?.id ?? null, actorName: actor?.name ?? null, createdAt: when, ...extra,
    });
    const invitation = { collegeId, tokenHash: hashToken(newToken()), state: 'ANSWERED' as const, sentAt: sent, deliveredAt: new Date(sent.getTime() + 60_000), openedAt: new Date(responded.getTime() - int(5, 300) * 60_000), answeredAt: responded, expiresAt: season.windowClosesAt, createdAt: sent };
    const invited = event('invited', sent, null, null, null);
    tally[plan]++;

    if (plan === 'notInterested') {
      const [reason, note] = NOT_INTERESTED[tally.notInterested - 1]!;
      await prisma.placementParticipation.create({
        data: {
          collegeId, seasonId: season.id, userId: u.id, status: 'NOT_INTERESTED', reasonCode: reason, reasonNote: note, respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: u.id, createdAt: sent,
          invitations: { create: invitation },
          events: { createMany: { data: [invited, event('status_changed', responded, 'NOT_INTERESTED', 'NOT_DECIDED', u, { reasonCode: reason, note })] } },
        },
      });
      continue;
    }
    if (plan === 'undecided') {
      // Delivered, not answered; the two scheduled reminders went out (so the reminder job doesn't send them again).
      const reminded = [3, 7].map((d) => new Date(sent.getTime() + d * 86_400_000));
      await prisma.placementParticipation.create({
        data: {
          collegeId, seasonId: season.id, userId: u.id, status: 'NOT_DECIDED', createdAt: sent,
          invitations: {
            create: [
              { collegeId, tokenHash: hashToken(newToken()), state: 'DELIVERED' as const, sentAt: sent, deliveredAt: new Date(sent.getTime() + 60_000), remindersSent: 2, lastRemindedAt: reminded[1]!, expiresAt: season.windowClosesAt, createdAt: sent },
              ...reminded.map((at) => ({ collegeId, tokenHash: hashToken(newToken()), state: 'DELIVERED' as const, sentAt: at, deliveredAt: new Date(at.getTime() + 60_000), expiresAt: season.windowClosesAt, createdAt: at })),
            ],
          },
          events: { createMany: { data: [invited, ...reminded.map((at) => event('reminded', at, null, null, null, { note: 'Reminder sent' }))] } },
        },
      });
      continue;
    }
    if (plan === 'interested') {
      await prisma.placementParticipation.create({
        data: {
          collegeId, seasonId: season.id, userId: u.id, status: 'INTERESTED', respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: u.id, createdAt: sent,
          invitations: { create: invitation },
          events: { createMany: { data: [invited, event('status_changed', responded, 'INTERESTED', 'NOT_DECIDED', u)] } },
        },
      });
      continue;
    }
    const kind = pick<Kind>(['strong', 'strong', 'strong', 'meets', 'meets', 'meets', 'meets', 'meets', 'lowSslc', 'lowCgpa', 'arrears', 'noSslc']);
    const done = Math.max(0, positionOf(batch, batch.degree.durationYears).semester - 1);
    const s: Student = { roll: u.rollNumber ?? u.id.slice(-8), name: u.name, subject, degree: degree.shortName, pg, admission: batch.admissionYear, done };
    const profile = profileSchema.parse(profileFor(kind, s));
    const marks = derived(readProfile(profile, pg), pg);
    // Approved early in the season; the others registered in the last two weeks and are still being reviewed.
    const isVerified = plan !== 'pending';
    const isApproved = plan === 'approved';
    const registered = isApproved ? at(int(-70, -56), '15:00', int(0, 900)) : isVerified ? at(int(-14, -7), '15:00', int(0, 900)) : at(int(-6, -1), '15:00', int(0, 300));
    const verified = isApproved ? at(int(-52, -47), '11:00', int(0, 400)) : at(int(-5, -1), '11:00', int(0, 400));
    const approved = at(int(-45, -41), '12:00', int(0, 400));
    const status: ParticipationStatus = isApproved ? 'APPROVED' : isVerified ? 'VERIFIED' : 'REGISTERED';
    const p = await prisma.placementParticipation.create({
      data: {
        collegeId, seasonId: season.id, userId: u.id, status, respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: isApproved ? pc.id : isVerified ? dpc.id : u.id, createdAt: sent,
        registeredAt: registered,
        ...(isVerified ? { verifiedAt: verified, verifiedById: dpc.id } : {}),
        ...(isApproved ? { approvedAt: approved, approvedById: pc.id } : {}),
        invitations: { create: invitation },
        events: {
          createMany: {
            data: [
              invited,
              event('status_changed', responded, 'INTERESTED', 'NOT_DECIDED', u),
              event('status_changed', registered, 'REGISTERED', 'INTERESTED', u),
              ...(isVerified ? [event('status_changed', verified, 'VERIFIED', 'REGISTERED', dpc)] : []),
              ...(isApproved ? [event('status_changed', approved, 'APPROVED', 'VERIFIED', pc)] : []),
            ],
          },
        },
        registration: {
          create: {
            collegeId, profile: profile as unknown as Prisma.InputJsonValue, step: 4, reviewStatus: isApproved ? 'APPROVED' : isVerified ? 'VERIFIED' : 'PENDING_VERIFICATION',
            cgpa: marks.overallCgpa, tenthPct: marks.sslcPct, twelfthPct: marks.hslcPct, activeBacklogs: marks.arrears.current,
            preferredRoles: some(ROLES_FOR[subject], int(1, 2)), preferredLocations: some(['Chennai', 'Coimbatore', 'Bengaluru', 'Madurai', 'Hyderabad'], int(1, 2)),
            confirmedAt: registered,
            ...(isVerified ? { detailsReviewedAt: verified, detailsReviewedById: dpc.id, verifiedAt: verified, verifiedById: dpc.id } : {}),
            ...(isApproved ? { approvedAt: approved, approvedById: pc.id } : {}),
          },
        },
      },
      select: { id: true },
    });
    if (isApproved) pool.push({ partId: p.id, user: u, profile, pg, kind });
  }
  console.log(`  Students: ${Object.entries(tally).map(([k, n]) => `${n} ${k}`).join(', ')}`);

  // ── Companies ──
  const companyId = new Map<string, string>();
  for (const [i, c] of COMPANIES.entries()) {
    const row = await prisma.placementCompany.create({
      data: {
        collegeId, name: c.name, about: c.about, industries: c.industries, industry: c.industries.join(', '), website: c.website,
        contacts: [{ uid: `c${i}a`, name: c.contact.name, designation: c.contact.designation, primaryEmail: c.contact.email, primaryPhone: c.contact.phone, secondaryEmail: '', secondaryPhone: '', isPrimary: true }],
        contactName: c.contact.name, primaryEmail: c.contact.email, primaryPhone: c.contact.phone, city: c.city, state: 'Tamil Nadu', country: 'India', createdById: officer.id, createdAt: at(-80 + i * 4),
      },
      select: { id: true },
    });
    companyId.set(c.name, row.id);
  }

  // ── Drives and their candidates ──
  const L = await labelsFor(collegeId);
  const deptOf = (degree: string, code: string) => {
    const g = degrees.find((x) => x.shortName === degree)!;
    const d = departments.find((x) => x.degreeId === g.id && x.code === code);
    if (!d) throw new Error(`No ${degree} department ${code}`);
    return d.id;
  };
  const range = (v?: string) => (v ? { start: v, op: 'gte', end: '' } : { start: '', op: '', end: '' });
  const summary: string[] = [];
  for (const d of DRIVES) {
    const criteria = {
      batchIds: [...new Set(d.crit.open.map(([g, y]) => batchOf(g, y).id))],
      degreeIds: [...new Set(d.crit.open.map(([g]) => degrees.find((x) => x.shortName === g)!.id))],
      departmentIds: [...new Set(d.crit.open.flatMap(([g, , codes]) => codes.map((c) => deptOf(g, c))))],
      sslc: range(d.crit.sslc), hsslc: range(d.crit.hsslc), diplomaCgpa: range(), overallCgpa: range(d.crit.cgpa),
      arrears: d.crit.maxArrears == null ? { notConcerned: true, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: '' } : { notConcerned: false, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: d.crit.maxArrears },
      tests: [],
    };
    // The drive was put up (and its eligible students invited) on `invited`, before today; answers and staff reviews
    // came in between then and the drive (or today, whichever is first).
    const invited = d.stage === 'justInvited' ? -1 : Math.min(d.from - 10, -5);
    const lastAnswer = Math.min(d.from - 1, 0);
    const between2 = (lo: number, hi: number, hhmm: string) => past(at(lo, hhmm, int(0, Math.max(0, hi - lo) * 1440)));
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
        opensAt: at(invited, '10:00'), departmentCodes: [...new Set(d.crit.open.flatMap(([, , codes]) => codes))], driveMode: d.mode, driveType: d.type, about: d.about,
        criteria, criteriaVersion: 1, rounds, targetCount: d.target, ctcMin: d.ctc?.[0] ?? null, ctcMax: d.ctc?.[1] ?? null, createdById: officer.id, createdAt: at(invited - 3, '11:00'),
      },
    });
    const rules = readCriteria(drive.criteria);
    const t = { eligible: 0, accepted: 0, approved: 0, attended: 0, offers: 0 };
    const rows: Prisma.PlacementDriveCandidateCreateManyInput[] = [];
    for (const s of pool) {
      const u = s.user;
      const ev = evaluate({ batchId: u.batchId, degreeId: u.degreeId, departmentId: u.departmentId, pgStudent: s.pg }, readProfile(s.profile, s.pg), rules, L);
      const eligible = ev.result === 'ELIGIBLE';
      const answerRate = { done: 0.92, marking: 0.9, reviewing: 0.75, invited: 0.35, justInvited: 0 }[d.stage];
      const r = rnd();
      const response = !eligible ? 'PENDING' : r < answerRate * 0.88 ? 'ACCEPTED' : r < answerRate ? 'DECLINED' : 'PENDING';
      const reviewRate = { done: 1, marking: 1, reviewing: 0.6, invited: 0, justInvited: 0 }[d.stage];
      const r2 = rnd();
      const staffStatus = response !== 'ACCEPTED' ? 'PENDING' : r2 < reviewRate * 0.93 ? 'APPROVED' : r2 < reviewRate ? 'REJECTED' : 'PENDING';
      // Round results: published rounds carry `notified`; in a drive being marked the next round's marks are drafts.
      const results: Record<string, Record<string, string>> = {};
      if (staffStatus === 'APPROVED' && publishedRounds > 0) {
        const absent = chance(0.12);
        if (!absent) t.attended++;
        for (let i = 0; i < nRounds; i++) {
          const no = String(i + 1);
          const strong = s.kind === 'strong' ? 0.08 : 0;
          const sel = rnd() < Math.min(0.97, (d.pass[i] ?? 0.6) + strong);
          const result = i === 0 && absent ? 'NOT_ATTENDED' : sel ? 'SELECTED' : 'NOT_SELECTED';
          const last = i === nRounds - 1;
          const mark: Record<string, string> = {
            result, score: result === 'NOT_ATTENDED' ? '' : String(sel ? int(62, 96) : int(25, 58)),
            remarks: result === 'NOT_ATTENDED' ? 'Absent' : sel ? pick(['Good', 'Clear basics', 'Confident', 'Strong problem solving', '']) : pick(['Below cut-off', 'Weak fundamentals', 'Needs more practice', '']),
            updatedAt: published(d.rounds[i]!),
          };
          if (sel && last) Object.assign(mark, { role: pick(d.roles), ctc: d.ctc ? String((d.ctc[0] + d.ctc[1]) / 2) : '' });
          if (i < publishedRounds) results[no] = { ...mark, notified: result };
          else if (d.stage === 'marking' && chance(0.7)) results[no] = { ...mark, updatedAt: past(at(-1, '16:00')).toISOString() };
          if (result !== 'SELECTED' || i >= publishedRounds) break;
          if (last) t.offers++;
        }
      }
      const invitedOn = at(invited, '10:30', int(0, 30));
      rows.push({
        collegeId, driveId: drive.id, participationId: s.partId, userId: u.id,
        eligibility: ev.result, reasons: ev.reasons as unknown as Prisma.InputJsonValue, reason: headline(ev.reasons), criteriaVersion: 1, evaluatedAt: invitedOn,
        inviteStatus: eligible ? 'SENT' : 'NOT_INVITED', invitedAt: eligible ? invitedOn : null,
        response, respondedAt: response === 'PENDING' ? null : between2(invited + 1, lastAnswer - 2, '09:00'),
        staffStatus, staffReason: staffStatus === 'REJECTED' ? pick(REJECT_REASONS) : null,
        reviewedAt: staffStatus === 'PENDING' ? null : between2(lastAnswer - 1, lastAnswer - 1, '11:00'), reviewedById: staffStatus === 'PENDING' ? null : officer.id,
        results: results as Prisma.InputJsonValue, createdAt: invitedOn,
      });
      if (eligible) t.eligible++;
      if (response === 'ACCEPTED') t.accepted++;
      if (staffStatus === 'APPROVED') t.approved++;
    }
    await prisma.placementDriveCandidate.createMany({ data: rows });
    await prisma.placementDrive.update({ where: { id: drive.id }, data: { appliedCount: t.accepted } });
    summary.push(`${d.company} (${d.stage}): ${t.eligible} eligible, ${t.accepted} accepted, ${t.approved} approved${publishedRounds ? `, ${t.attended} attended` : ''}${t.offers ? `, ${t.offers} offers` : ''}`);
  }
  for (const line of summary) console.log(`  ${line}`);
  return { students: students.length, companies: COMPANIES.length, drives: DRIVES.length, ...tally };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo data in production.');
    process.exit(1);
  }
  seedRvsPlacement({ replace: process.env.REPLACE === '1' })
    .then(() => console.log('Done.'))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
