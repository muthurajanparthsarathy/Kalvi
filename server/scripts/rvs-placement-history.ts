/**
 * Dev only: RVS College's placement, season by season — called by reset-rvs.ts once the people exist.
 *
 * One season per final-year batch: 2023–24 (B.E. 2020–2024), 2024–25 (2021–2025), 2025–26 (2022–2026) are over —
 * every drive held, every round published, offers made — and 2026–27 (2023–2027) is running now: three drives done,
 * one being marked, one reviewing answers, two still to come. Twelve companies; packages grow a little each year.
 * Writes rows directly (eligibility from the real rules in eligibility.ts), so no invitation or result emails go out.
 * Also used by seed-tn-colleges.ts for other colleges: `collegeName` goes on the student profiles and campus venues.
 */
import type { NotInterestedReason, ParticipationStatus, Prisma } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { hashToken, newToken } from '../src/lib/crypto.js';
import { CATALOG } from '../src/modules/placement/catalog.js';
import { labelsFor } from '../src/modules/placement/drives.js';
import { evaluate, headline, readCriteria } from '../src/modules/placement/eligibility.js';
import { derived, profileSchema, readProfile } from '../src/modules/placement/profile.js';

// The college being seeded — its name on the student profiles and in "<college> campus" venues — and its degree.
let COLLEGE = 'RVS College';
let DEGREE = 'B.E.';

// A seeded sequence: the same data every run.
let state = 20201030;
const rnd = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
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
const some = <T>(xs: readonly T[], n: number): T[] => shuffle([...xs]).slice(0, n);
/** Run `fn` over the items, `n` at a time. */
async function inPool<T>(items: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i]!, i);
    }
  }));
}

// ── Student profiles, by department ──
type Subject = 'CSE' | 'ECE' | 'EEE' | 'MECH' | 'CIVIL';
const FULL_NAME: Record<Subject, string> = { CSE: 'Computer Science and Engineering', ECE: 'Electronics and Communication Engineering', EEE: 'Electrical and Electronics Engineering', MECH: 'Mechanical Engineering', CIVIL: 'Civil Engineering' };
const SCHOOLS = ['DAV Matriculation', 'PSBB', 'Velammal Matriculation', 'SBOA School', 'Kendriya Vidyalaya', 'St. Joseph’s Higher Secondary', 'Bharathi Vidya Bhavan', 'Government Higher Secondary School', 'Chinmaya Vidyalaya', 'Sri Vijay Vidyalaya'];
const CITIES: Array<[string, string]> = [['Chennai', '600040'], ['Coimbatore', '641004'], ['Madurai', '625002'], ['Trichy', '620017'], ['Salem', '636007'], ['Erode', '638011'], ['Vellore', '632006'], ['Tirunelveli', '627002'], ['Thanjavur', '613001'], ['Karur', '639001']];
const STREETS = ['Anna Salai', 'Gandhi Road', 'Nehru Street', 'Kamarajar Salai', 'Bharathi Nagar', 'VOC Street', 'Periyar Nagar', 'Raja Street'];
const LANGS: Record<Subject, string[]> = { CSE: ['Java', 'Python', 'C++', 'JavaScript', 'SQL'], ECE: ['C', 'Embedded C', 'Python', 'Verilog'], EEE: ['C', 'MATLAB', 'Python'], MECH: ['C', 'Python', 'MATLAB'], CIVIL: ['C', 'Python'] };
const TOOLS: Record<Subject, string[]> = { CSE: ['Git', 'VS Code', 'Docker', 'Postman'], ECE: ['Keil', 'Proteus', 'MATLAB', 'Arduino IDE'], EEE: ['MATLAB', 'Simulink', 'AutoCAD Electrical', 'PLC'], MECH: ['AutoCAD', 'SolidWorks', 'ANSYS', 'CATIA'], CIVIL: ['AutoCAD', 'STAAD.Pro', 'Revit', 'Primavera'] };
const OTHER: Record<Subject, string[]> = { CSE: ['React', 'Node.js', 'Data structures & algorithms', 'Machine learning'], ECE: ['IoT', 'PCB design', 'Digital electronics'], EEE: ['Power electronics', 'Electrical machines', 'Solar PV design'], MECH: ['GD&T', 'Manufacturing processes', 'Thermal analysis'], CIVIL: ['Structural design', 'Surveying', 'Estimation & costing'] };
const INTEREST: Record<Subject, string[]> = { CSE: ['Web development', 'Machine learning', 'Cloud computing', 'Cyber security'], ECE: ['Embedded systems', 'IoT', 'VLSI', 'Communication systems'], EEE: ['Power systems', 'Electric vehicles', 'Renewable energy'], MECH: ['Product design', 'Manufacturing', 'Automobile engineering'], CIVIL: ['Structural engineering', 'Construction management', 'Transportation engineering'] };
const SUMMARY: Record<Subject, string> = {
  CSE: 'Computer science student who enjoys building web apps and solving problems with data structures.',
  ECE: 'Electronics student interested in embedded systems and IoT, with hands-on microcontroller projects.',
  EEE: 'Electrical engineering student interested in power systems, drives and renewable energy.',
  MECH: 'Mechanical engineering student with a liking for design, CAD and manufacturing.',
  CIVIL: 'Civil engineering student interested in structural design and running construction sites.',
};
const PROJECTS: Record<Subject, Array<[string, string, string[]]>> = {
  CSE: [['Campus event portal', 'A web portal for students to find and register for college events.', ['React', 'Node.js', 'PostgreSQL']], ['Crop disease detection', 'Classifies leaf images into common crop diseases.', ['Python', 'TensorFlow']], ['Library seat booking', 'Students book reading-room seats by the hour.', ['Java', 'Spring Boot', 'MySQL']]],
  ECE: [['Smart energy meter', 'Reads home power use and sends it to a phone app.', ['Embedded C', 'ESP32', 'IoT']], ['Vehicle accident alert', 'Detects a crash and sends the location by SMS.', ['Arduino', 'GSM', 'GPS']], ['FPGA traffic controller', 'A four-way junction controller on an FPGA.', ['Verilog', 'Xilinx']]],
  EEE: [['Solar MPPT charger', 'Maximum power point tracking for a 100 W panel.', ['MATLAB', 'Simulink']], ['BLDC motor speed control', 'Closed-loop speed control for an e-bike motor.', ['Embedded C', 'Power electronics']], ['Substation fault monitor', 'Monitors feeder faults and logs them.', ['PLC', 'SCADA']]],
  MECH: [['Low-cost 3D printer', 'A Cartesian printer built from salvaged parts.', ['SolidWorks', 'Arduino']], ['Brake disc thermal study', 'Thermal analysis of a ventilated brake disc.', ['ANSYS', 'CATIA']], ['Solar dryer for farm produce', 'A forced-convection solar dryer for small farmers.', ['AutoCAD', 'Fabrication']]],
  CIVIL: [['G+3 residential building design', 'Analysis and design of a four-storey building.', ['STAAD.Pro', 'AutoCAD']], ['Fly-ash bricks study', 'Strength tests on bricks with 30% fly ash.', ['Lab testing', 'Excel']], ['Rainwater harvesting for the campus', 'Catchment and tank design for the hostel blocks.', ['AutoCAD', 'Surveying']]],
};
const INTERNSHIPS: Record<Subject, Array<[string, string]>> = {
  CSE: [['Software Development Intern', 'Zylker Web Studio'], ['Web Developer Intern', 'Brightline Apps']], ECE: [['Embedded Intern', 'Circuitry Labs'], ['IoT Intern', 'Smartgrid Devices']],
  EEE: [['Electrical Intern', 'TANGEDCO substation'], ['Design Intern', 'Voltaire Switchgear']], MECH: [['Production Intern', 'Hosur Auto Components'], ['Design Intern', 'Precision Tooling Works']],
  CIVIL: [['Site Engineer Intern', 'Pallava Constructions'], ['Design Intern', 'Kaveri Structural Consultants']],
};
const COURSES: Record<Subject, Array<[string, string]>> = {
  CSE: [['Programming in Java', 'NPTEL'], ['Data Structures and Algorithms', 'NPTEL'], ['Python for Everybody', 'Coursera'], ['Cloud Practitioner Essentials', 'AWS Skill Builder']],
  ECE: [['Embedded Systems Design', 'NPTEL'], ['Introduction to IoT', 'NPTEL'], ['Digital Circuits', 'NPTEL']],
  EEE: [['Electric Vehicles', 'NPTEL'], ['Power System Analysis', 'NPTEL'], ['Solar Energy', 'Coursera']],
  MECH: [['Computer Aided Design', 'NPTEL'], ['SolidWorks Associate', 'Dassault Systèmes'], ['Manufacturing Processes', 'NPTEL']],
  CIVIL: [['Design of Steel Structures', 'NPTEL'], ['Construction Project Management', 'Coursera'], ['Revit Architecture', 'Autodesk']],
};
const ACHIEVEMENTS: Array<[string, string]> = [['Smart India Hackathon — finalist', 'Hackathon'], ['Paper presented at the national symposium', 'Paper Presentation'], ['Inter-college coding contest — 2nd place', 'Coding Contest'], ['Zonal athletics — 400 m bronze', 'Sports'], ['College cultural fest — best anchor', 'Cultural']];
const ROLES_FOR: Record<Subject, string[]> = { CSE: ['Software Engineer', 'Full Stack Developer', 'Data Analyst'], ECE: ['Embedded Engineer', 'Software Engineer'], EEE: ['Graduate Engineer Trainee', 'Design Engineer'], MECH: ['Design Engineer', 'Production Engineer'], CIVIL: ['Site Engineer', 'Planning Engineer'] };
const emptyHigher = { applicable: false, collegeName: '', degree: '', department: '', graduationYear: '', semesters: [] };

type Kind = 'strong' | 'meets' | 'lowSslc' | 'lowCgpa' | 'arrears' | 'noSslc';
function profileFor(kind: Kind, roll: string, subject: Subject, admission: number) {
  const done = 6; // registered at the start of the final year: six semesters' results in
  const sslc = kind === 'noSslc' ? null : kind === 'lowSslc' ? between(62, 69.5) : kind === 'strong' ? between(90, 98.6) : between(72, 96);
  const hslc = kind === 'strong' ? between(85, 97.5) : between(66, 94);
  const cgpa = kind === 'lowCgpa' ? between(5.6, 6.3, 2) : kind === 'strong' ? between(8, 9.4, 2) : between(6.6, 8.8, 2);
  const gpas = Array.from({ length: done }, () => Math.min(10, Math.max(5, cgpa + between(-0.35, 0.35, 2))));
  const arrears = kind === 'arrears' ? int(1, 3) : kind !== 'strong' && chance(0.1) ? 1 : 0;
  const r = roll.toLowerCase();
  const semesters = gpas.map((g, i) => {
    const latest = arrears > 0 && i === gpas.length - 1;
    return { uid: `u${i + 1}${r}`, semNo: String(i + 1), gpa: g.toFixed(2), status: 'Marks received', hasArrear: latest, currentArrears: latest ? String(arrears) : '', totalArrears: latest ? String(arrears) : '' };
  });
  const fy = admission + 3;
  const [city, pin] = pick(CITIES);
  const project = pick(PROJECTS[subject]);
  const internship = pick(INTERNSHIPS[subject]);
  const courses = some(COURSES[subject], chance(0.65) ? int(1, 2) : 0);
  const d = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
  return {
    basic: { dob: `${admission - 18}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`, panNo: '', aadhaarNo: '', address: `${int(2, 180)}, ${pick(STREETS)}, ${city} – ${pin}, Tamil Nadu`, summary: SUMMARY[subject] },
    education: {
      pg: emptyHigher,
      diploma: emptyHigher,
      ug: { applicable: true, collegeName: COLLEGE, degree: DEGREE, department: FULL_NAME[subject], graduationYear: String(admission + 4), semesters },
      hslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: String(admission), totalMarks: '600', marksObtained: String(Math.round(hslc * 6)), percentage: (Math.round(hslc * 6) / 6).toFixed(2) },
      sslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: String(admission - 2), totalMarks: '500', marksObtained: sslc === null ? '' : String(Math.round(sslc * 5)), percentage: sslc === null ? '' : (Math.round(sslc * 5) / 5).toFixed(2) },
    },
    professional: {
      skills: { programmingLanguages: some(LANGS[subject], int(2, 3)), tools: some(TOOLS[subject], 2), softSkills: some(CATALOG.softSkills, 2), otherSkills: some(OTHER[subject], int(1, 2)), areasOfInterest: some(INTEREST[subject], 2) },
      internships: chance(0.35)
        ? [{ uid: `in${r}`, jobTitle: internship[0], companyName: internship[1], location: pick(CITIES)[0], startDate: d(admission + 2, 5), endDate: d(admission + 2, 6), responsibilities: 'Worked with the team on day-to-day tasks and a small project of my own.', projectsWorkedOn: '' }]
        : [],
      academicProjects: [{ uid: `ap${r}`, title: project[0], description: project[1], technologies: project[2], groupOrSingle: pick(['Group', 'Group', 'Single'] as const), duration: pick(['3 months', '4 months', '6 months']), githubUrl: '' }],
      otherProjects: [],
    },
    certifications: {
      links: { github: '', linkedin: '', portfolio: '' },
      online: courses.map(([courseName, platform], i) => ({ uid: `on${i}${r}`, courseName, platform, startDate: d(admission + 1, 1), endDate: d(admission + 1, 4) })),
      offline: [],
      employability: chance(0.5) ? [{ uid: `em${r}`, platform: pick(['AMCAT', 'eLitmus', 'CoCubes', 'TCS NQT']), score: String(int(55, 92)), heldOn: d(fy, int(6, 9)) }] : [],
      otherAssessments: [],
      achievements: chance(0.2) ? [((a) => ({ uid: `ac${r}`, name: a[0], type: a[1], heldOn: d(fy, int(1, 9)) }))(pick(ACHIEVEMENTS))] : [],
    },
  };
}

// ── Companies ──
type CompanyDef = { name: string; about: string; industries: string[]; city: string; contact: [string, string]; slug: string };
const COMPANIES: CompanyDef[] = [
  { name: 'Thamirabarani Technologies', slug: 'thamirabarani-tech', about: 'IT services and consulting for banks and retailers; hires freshers in large batches every year.', industries: ['IT Services'], city: 'Chennai', contact: ['Lavanya Krishnan', 'Campus hiring manager'] },
  { name: 'Kongu Softworks', slug: 'kongusoftworks', about: 'Product company building billing and inventory software for small businesses.', industries: ['Software Product'], city: 'Coimbatore', contact: ['Hari Prasad M.', 'University relations lead'] },
  { name: 'Kurinji Bank', slug: 'kurinjibank', about: 'Private-sector bank with 400 branches across Tamil Nadu and Kerala.', industries: ['Banking, Financial Services & Insurance (BFSI)'], city: 'Madurai', contact: ['Nirmala Devi S.', 'Assistant vice president, HR'] },
  { name: 'Tamarai Precision Engineering', slug: 'tamarai-precision', about: 'Precision machined parts and assemblies for automotive and pump makers.', industries: ['Manufacturing', 'Core Engineering'], city: 'Hosur', contact: ['Prakash Raman', 'Plant HR manager'] },
  { name: 'Cauvery Data Labs', slug: 'cauverydatalabs', about: 'Analytics and BI consultancy — dashboards, forecasting and data engineering.', industries: ['Consulting', 'IT Services'], city: 'Chennai', contact: ['Shabana Begum', 'HR business partner'] },
  { name: 'Western Ghats Automation', slug: 'wg-automation', about: 'Embedded controllers and automation panels for factories and farms.', industries: ['Electronics & Semiconductors'], city: 'Coimbatore', contact: ['Vinoth Kumar P.', 'Engineering manager'] },
  { name: 'Nellai Energy Systems', slug: 'nellaienergy', about: 'Transformers, switchgear and solar EPC for utilities and industry.', industries: ['Energy & Power', 'Core Engineering'], city: 'Tirunelveli', contact: ['Muthukumar S.', 'Head, talent acquisition'] },
  { name: 'Pallava Constructions', slug: 'pallavaconstructions', about: 'Builds apartments, schools and hospitals across Tamil Nadu.', industries: ['Construction & Infrastructure'], city: 'Chennai', contact: ['Rajeshwari T.', 'HR manager'] },
  { name: 'Chola Infra Projects', slug: 'cholainfra', about: 'Roads, bridges and water projects for state and national agencies.', industries: ['Construction & Infrastructure', 'Core Engineering'], city: 'Trichy', contact: ['Senthil Nathan K.', 'Talent acquisition lead'] },
  { name: 'Vaigai Cloud Systems', slug: 'vaigaicloud', about: 'Cloud migration and DevOps for mid-size companies in India and the Gulf.', industries: ['IT Services', 'Cloud'], city: 'Bengaluru', contact: ['Deepika Narayanan', 'Campus recruiter'] },
  { name: 'Kaveri Motors', slug: 'kaverimotors', about: 'Two-wheeler and EV components — motors, controllers and frames.', industries: ['Automotive', 'Manufacturing'], city: 'Hosur', contact: ['Arul Prakash', 'Plant HR head'] },
  { name: 'Marina Fintech', slug: 'marinafintech', about: 'Payments and lending platform — a dream offer for the strongest coders.', industries: ['Fintech', 'Software Product'], city: 'Chennai', contact: ['Sneha Iyer', 'Engineering recruiter'] },
];

// ── Drives: a template each, held in seasons ──
type RoundDef = { name: string; description: string; duration: string; online: boolean; venue: string };
type DriveTpl = { company: string; roles: string[]; skills: string[]; depts: Subject[]; ctc: [number, number] | null; type: string; mode: string; venue: string; target: number; about: string; sslc?: string; hsslc?: string; cgpa?: string; maxArrears?: string | null; rounds: RoundDef[]; pass: number[] };
const R = {
  apt: { name: 'Aptitude test', description: 'Quantitative, logical and verbal', duration: '60 minutes', online: false, venue: 'Computer Lab 1' },
  code: { name: 'Online coding test', description: 'Two DSA problems and MCQs', duration: '90 minutes', online: true, venue: '' },
  written: { name: 'Written test', description: 'Engineering fundamentals and aptitude', duration: '75 minutes', online: false, venue: 'Seminar Hall' },
  tech: { name: 'Technical interview', description: 'Core subjects and the academic project', duration: '30 minutes', online: false, venue: 'Placement cell' },
  gd: { name: 'Group discussion', description: 'A current-affairs topic in groups of six', duration: '20 minutes', online: false, venue: 'Conference Room' },
  hr: { name: 'HR interview', description: 'Fit, expectations and relocation', duration: '15 minutes', online: false, venue: 'Placement cell' },
} satisfies Record<string, RoundDef>;
const TPL: Record<string, DriveTpl> = {
  thamira: { company: 'Thamirabarani Technologies', roles: ['Software Engineer', 'Graduate Engineer Trainee'], skills: ['Aptitude', 'Communication', 'Java', 'SQL'], depts: ['CSE', 'ECE', 'EEE'], ctc: [3.6, 3.6], type: 'Full-time', mode: 'Offline', venue: 'RVS College campus', target: 25, about: 'Mass graduate-trainee hiring for the final years.', cgpa: '6.5', maxArrears: '0', rounds: [R.apt, R.tech, R.hr], pass: [0.62, 0.62, 0.88] },
  kongu: { company: 'Kongu Softworks', roles: ['Software Engineer Intern', 'Full Stack Developer'], skills: ['Data structures & algorithms', 'Java', 'JavaScript', 'SQL', 'Git'], depts: ['CSE', 'ECE'], ctc: [6, 8], type: 'Internship + PPO', mode: 'Hybrid', venue: 'Coimbatore', target: 8, about: 'Six-month internship on the billing product with a pre-placement offer.', sslc: '70', cgpa: '7', maxArrears: '0', rounds: [R.code, R.tech, R.hr], pass: [0.5, 0.55, 0.8] },
  kurinji: { company: 'Kurinji Bank', roles: ['Management Trainee', 'Relationship Officer'], skills: ['Communication', 'Aptitude', 'Excel'], depts: ['CSE', 'ECE', 'EEE', 'MECH', 'CIVIL'], ctc: [4.2, 5], type: 'Full-time', mode: 'Hybrid', venue: 'Madurai', target: 12, about: 'Management trainees and relationship officers for branch banking.', cgpa: '6', maxArrears: null, rounds: [R.apt, R.gd, R.hr], pass: [0.55, 0.55, 0.8] },
  tamarai: { company: 'Tamarai Precision Engineering', roles: ['Design Engineer', 'Production Engineer'], skills: ['AutoCAD', 'SolidWorks', 'Problem solving'], depts: ['MECH', 'EEE'], ctc: [3.8, 4.6], type: 'Full-time', mode: 'Offline', venue: 'Hosur plant', target: 8, about: 'Design office and machining lines at the Hosur plant.', cgpa: '6.5', maxArrears: '1', rounds: [R.written, R.tech], pass: [0.6, 0.6] },
  cauvery: { company: 'Cauvery Data Labs', roles: ['Data Analyst', 'Business Analyst'], skills: ['SQL', 'Excel', 'Power BI', 'Python', 'Data analysis'], depts: ['CSE', 'ECE', 'EEE'], ctc: [5.5, 6.5], type: 'Full-time', mode: 'Online', venue: 'Chennai', target: 6, about: 'Analysts for client dashboards and forecasting work.', hsslc: '70', cgpa: '7', maxArrears: '0', rounds: [R.code, R.tech], pass: [0.45, 0.6] },
  western: { company: 'Western Ghats Automation', roles: ['Embedded Engineer'], skills: ['Embedded C', 'IoT', 'PLC'], depts: ['ECE', 'EEE'], ctc: [4.2, 4.8], type: 'Full-time', mode: 'Offline', venue: 'RVS College campus', target: 8, about: 'Controllers for drip irrigation and factory panels.', sslc: '70', cgpa: '6.5', maxArrears: '1', rounds: [R.written, R.tech], pass: [0.55, 0.6] },
  nellai: { company: 'Nellai Energy Systems', roles: ['Graduate Engineer Trainee'], skills: ['Power systems', 'AutoCAD', 'Communication'], depts: ['EEE', 'MECH', 'CIVIL'], ctc: [4.5, 4.5], type: 'Full-time', mode: 'Offline', venue: 'RVS College campus', target: 8, about: 'Trainees for the transformer and solar EPC divisions.', cgpa: '6.5', maxArrears: '0', rounds: [R.written, R.tech, R.hr], pass: [0.55, 0.6, 0.85] },
  pallava: { company: 'Pallava Constructions', roles: ['Site Engineer', 'Planning Engineer'], skills: ['AutoCAD', 'Estimation & costing', 'Surveying'], depts: ['CIVIL'], ctc: [3.6, 4.2], type: 'Full-time', mode: 'Offline', venue: 'RVS College campus', target: 8, about: 'Site and planning engineers for residential and hospital projects.', cgpa: '6', maxArrears: '1', rounds: [R.written, R.tech], pass: [0.6, 0.65] },
  chola: { company: 'Chola Infra Projects', roles: ['Graduate Engineer Trainee'], skills: ['Structural design', 'AutoCAD', 'Communication'], depts: ['CIVIL', 'MECH'], ctc: [4.2, 4.2], type: 'Full-time', mode: 'Offline', venue: 'Trichy', target: 6, about: 'Trainees for road, bridge and water projects.', cgpa: '6.5', maxArrears: '0', rounds: [R.apt, R.tech, R.hr], pass: [0.55, 0.6, 0.85] },
  vaigai: { company: 'Vaigai Cloud Systems', roles: ['Cloud Engineer', 'DevOps Engineer'], skills: ['Linux', 'AWS', 'Docker', 'Python'], depts: ['CSE'], ctc: [7, 9], type: 'Full-time', mode: 'Online', venue: 'Bengaluru', target: 5, about: 'Cloud and DevOps engineers for migration projects.', sslc: '75', cgpa: '7.5', maxArrears: '0', rounds: [R.code, R.tech, R.hr], pass: [0.4, 0.5, 0.85] },
  kaveri: { company: 'Kaveri Motors', roles: ['Graduate Engineer Trainee'], skills: ['Manufacturing processes', 'Electrical machines', 'Problem solving'], depts: ['MECH', 'EEE', 'ECE'], ctc: [4, 4.4], type: 'Full-time', mode: 'Offline', venue: 'Hosur plant', target: 10, about: 'Trainees for the motor, controller and frame lines.', cgpa: '6', maxArrears: '1', rounds: [R.written, R.tech, R.hr], pass: [0.6, 0.6, 0.85] },
  marina: { company: 'Marina Fintech', roles: ['Software Developer'], skills: ['Data structures & algorithms', 'Java', 'System design'], depts: ['CSE', 'ECE'], ctc: [10, 12], type: 'Full-time', mode: 'Online', venue: 'Chennai', target: 3, about: 'Dream offer — backend engineers for the payments platform.', sslc: '80', hsslc: '80', cgpa: '8', maxArrears: '0', rounds: [R.code, R.tech, R.tech, R.hr], pass: [0.3, 0.5, 0.6, 0.9] },
};
const ROLE_SKILLS: Record<string, string[]> = {
  'Software Engineer': ['Data structures & algorithms', 'Java', 'Python', 'SQL', 'Git'],
  'Software Engineer Intern': ['Data structures & algorithms', 'Java', 'SQL', 'Git'],
  'Software Developer': ['Data structures & algorithms', 'Java', 'System design', 'SQL'],
  'Full Stack Developer': ['JavaScript', 'React', 'Node.js', 'SQL', 'Git'],
  'Graduate Engineer Trainee': ['Aptitude', 'Communication', 'Problem solving'],
  'Management Trainee': ['Communication', 'Aptitude', 'Excel', 'Presentation'],
  'Relationship Officer': ['Communication', 'Negotiation', 'Excel'],
  'Design Engineer': ['AutoCAD', 'SolidWorks', 'MATLAB', 'Problem solving'],
  'Production Engineer': ['Manufacturing processes', 'GD&T', 'Problem solving'],
  'Data Analyst': ['SQL', 'Excel', 'Power BI', 'Python', 'Data analysis'],
  'Business Analyst': ['Excel', 'SQL', 'Data analysis', 'Communication'],
  'Embedded Engineer': ['Embedded C', 'IoT', 'Digital electronics'],
  'Site Engineer': ['AutoCAD', 'Surveying', 'Estimation & costing'],
  'Planning Engineer': ['Primavera', 'Estimation & costing', 'Excel'],
  'Cloud Engineer': ['Linux', 'AWS', 'Docker'],
  'DevOps Engineer': ['Linux', 'Docker', 'CI/CD', 'Python'],
};
const REJECT_REASONS = ['Attendance below 75%', 'Did not attend the pre-placement talk', 'Already holds an offer from another drive'];
const NOT_INTERESTED: Array<[NotInterestedReason, string]> = [
  ['HIGHER_STUDIES', 'Preparing for GATE'], ['GOVT_EXAM', 'Preparing for TNPSC Group 2'], ['HIGHER_STUDIES', 'Applying for MS abroad'],
  ['ENTREPRENEURSHIP', 'Joining the family business'], ['GOVT_EXAM', 'Preparing for bank PO exams'], ['PERSONAL', 'Health reasons'],
];

type Stage = 'done' | 'marking' | 'reviewing' | 'invited' | 'justInvited';
/** A drive in a season: its template, the day it's held (days from the season's anchor) and how far it has got. */
type Held = { tpl: keyof typeof TPL; day: number; stage: Stage };
type SeasonDef = { name: string; admission: number; anchor: string; status: 'ACTIVE' | 'CLOSED'; raise: number; drives: Held[]; current: boolean };

export type Staffing = { officerId: string; dpcByDept: Map<string, string>; pcId: string };

export async function seedPlacementHistory(collegeId: string, timezone: string, staffing: Staffing, opts: { collegeName?: string; degree?: string } = {}) {
  COLLEGE = opts.collegeName ?? 'RVS College';
  DEGREE = opts.degree ?? 'B.E.';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  const year = Number(today.slice(0, 4));
  const SEASONS: SeasonDef[] = [
    { name: '2023–24', admission: 2020, anchor: '2023-08-01', status: 'CLOSED', raise: 0, current: false, drives: [['thamira', 25], ['kongu', 40], ['kurinji', 55], ['tamarai', 70], ['western', 90], ['nellai', 110], ['pallava', 125], ['kaveri', 150], ['cauvery', 175]].map(([tpl, day]) => ({ tpl: tpl as keyof typeof TPL, day: day as number, stage: 'done' as Stage })) },
    { name: '2024–25', admission: 2021, anchor: '2024-08-01', status: 'CLOSED', raise: 0.08, current: false, drives: [['thamira', 22], ['vaigai', 35], ['kongu', 45], ['kurinji', 60], ['chola', 72], ['tamarai', 85], ['western', 100], ['nellai', 120], ['kaveri', 140], ['cauvery', 165]].map(([tpl, day]) => ({ tpl: tpl as keyof typeof TPL, day: day as number, stage: 'done' as Stage })) },
    { name: '2025–26', admission: 2022, anchor: '2025-08-01', status: 'CLOSED', raise: 0.15, current: false, drives: [['thamira', 20], ['marina', 30], ['kongu', 42], ['vaigai', 55], ['kurinji', 65], ['pallava', 78], ['tamarai', 90], ['chola', 105], ['western', 118], ['kaveri', 135], ['cauvery', 160]].map(([tpl, day]) => ({ tpl: tpl as keyof typeof TPL, day: day as number, stage: 'done' as Stage })) },
    {
      name: `${year}–${String(year + 1).slice(2)}`, admission: year - 3, anchor: today, status: 'ACTIVE', raise: 0.22, current: true,
      drives: [{ tpl: 'thamira', day: -32, stage: 'done' }, { tpl: 'kongu', day: -20, stage: 'done' }, { tpl: 'kurinji', day: -9, stage: 'done' }, { tpl: 'tamarai', day: -3, stage: 'marking' }, { tpl: 'cauvery', day: 2, stage: 'reviewing' }, { tpl: 'pallava', day: 12, stage: 'invited' }, { tpl: 'marina', day: 21, stage: 'justInvited' }],
    },
  ];

  const departments = await prisma.department.findMany({ where: { collegeId }, select: { id: true, code: true, degreeId: true } });
  const deptCode = new Map(departments.map((d) => [d.id, d.code as Subject]));
  const batches = await prisma.batch.findMany({ where: { collegeId }, select: { id: true, admissionYear: true, degreeId: true } });
  const L = await labelsFor(collegeId);
  const officer = await prisma.user.findUniqueOrThrow({ where: { id: staffing.officerId }, select: { id: true, name: true } });
  const nameOf = new Map((await prisma.user.findMany({ where: { id: { in: [...staffing.dpcByDept.values(), staffing.pcId] } }, select: { id: true, name: true } })).map((u) => [u.id, u]));
  const pc = nameOf.get(staffing.pcId)!;

  // Vocabulary the companies and drives use.
  const vocab: Array<[string, string[]]> = [
    ['industry', [...new Set(COMPANIES.flatMap((c) => c.industries))]],
    ['job_role', [...new Set(Object.values(TPL).flatMap((d) => d.roles))]],
    ['skill', [...new Set([...Object.values(TPL).flatMap((d) => d.skills), ...Object.values(ROLE_SKILLS).flat()])]],
  ];
  for (const [kind, labels] of vocab) {
    const have = new Set((await prisma.fieldOption.findMany({ where: { collegeId, kind }, select: { label: true } })).map((x) => x.label.trim().toLowerCase()));
    const fresh = labels.filter((l) => !have.has(l.toLowerCase()));
    if (fresh.length) await prisma.fieldOption.createMany({ data: fresh.map((label, i) => ({ collegeId, kind, label, sortOrder: have.size + i, createdById: officer.id })) });
  }
  for (const [role, skills] of Object.entries(ROLE_SKILLS)) await prisma.placementRoleSkills.upsert({ where: { collegeId_role: { collegeId, role } }, create: { collegeId, role, skills, updatedById: officer.id }, update: { skills } });

  // Companies — added before the first season.
  const companyId = new Map<string, string>();
  for (const [i, c] of COMPANIES.entries()) {
    const email = `campus@${c.slug}.example.com`;
    const row = await prisma.placementCompany.create({
      data: {
        collegeId, name: c.name, about: c.about, industries: c.industries, industry: c.industries.join(', '), website: `https://${c.slug}.example.com`,
        contacts: [{ uid: `c${i}a`, name: c.contact[0], designation: c.contact[1], primaryEmail: email, primaryPhone: `+91 9${String(84012 + i * 731).padStart(4, '0')} ${String(10000 + i * 4111).slice(0, 5)}`, secondaryEmail: '', secondaryPhone: '', isPrimary: true }],
        contactName: c.contact[0], primaryEmail: email, primaryPhone: `+91 9${String(84012 + i * 731).padStart(4, '0')} ${String(10000 + i * 4111).slice(0, 5)}`, city: c.city, state: 'Tamil Nadu', country: 'India', createdById: officer.id, createdAt: new Date(Date.parse('2023-06-15T10:00:00+05:30') + i * 86_400_000),
      },
      select: { id: true },
    });
    companyId.set(c.name, row.id);
  }

  const out: string[] = [];
  for (const S of SEASONS) {
    const day = (n: number) => new Date(Date.parse(`${S.anchor}T00:00:00Z`) + n * 86_400_000);
    const iso = (n: number) => day(n).toISOString().slice(0, 10);
    const at = (n: number, hhmm = '10:00', plusMin = 0) => new Date(Date.parse(`${iso(n)}T${hhmm}:00+05:30`) + plusMin * 60_000);
    const past = (d: Date) => (d.getTime() > Date.now() ? new Date(Date.now() - 60_000) : d);
    const batch = batches.find((b) => b.admissionYear === S.admission);
    if (!batch) continue;
    const students = await prisma.user.findMany({ where: { collegeId, kind: 'STUDENT', batchId: batch.id }, select: { id: true, name: true, rollNumber: true, batchId: true, degreeId: true, departmentId: true, sectionId: true }, orderBy: { rollNumber: 'asc' } });
    const opens = S.current ? at(-88, '09:00') : at(0, '09:00');
    const closes = S.current ? at(34, '18:00') : at(35, '18:00');
    const season = await prisma.placementSeason.create({ data: { collegeId, name: S.name, eligibleBatchIds: [batch.id], windowOpensAt: opens, windowClosesAt: closes, reminderDays: [3, 7], reminderBeforeClose: 2, status: S.status, createdAt: new Date(opens.getTime() - 2 * 86_400_000) } });

    // Who does what this season: a few opt out; in the running season some are still registering or being reviewed.
    type Plan = 'approved' | 'verified' | 'pending' | 'interested' | 'notInterested';
    const counts: Array<[Plan, number]> = S.current ? [['notInterested', 12], ['interested', 6], ['pending', 10], ['verified', 8]] : [['notInterested', int(12, 20)]];
    const plans: Plan[] = shuffle([...counts.flatMap(([p, n]) => Array<Plan>(n).fill(p)), ...Array<Plan>(Math.max(0, students.length - counts.reduce((a, [, n]) => a + n, 0))).fill('approved')]);
    const pool: Array<{ partId: string; user: (typeof students)[number]; profile: unknown; kind: Kind; offers: number }> = [];
    const tally: Record<Plan, number> = { approved: 0, verified: 0, pending: 0, interested: 0, notInterested: 0 };
    const sentBase = S.current ? at(-88, '10:00') : at(0, '10:00');
    const dayFrom = S.current ? -88 : 0;
    await inPool(students, 2, async (u, i) => {
      const plan = plans[i] ?? 'approved';
      tally[plan]++;
      const subject = deptCode.get(u.departmentId!) ?? 'CSE';
      const dpcId = staffing.dpcByDept.get(u.departmentId!) ?? officer.id;
      const dpc = nameOf.get(dpcId) ?? officer;
      const sent = new Date(sentBase.getTime() + int(0, 40) * 60_000);
      const responded = at(dayFrom + int(2, 12), '11:00', int(0, 600));
      const event = (type: string, when: Date, to: ParticipationStatus | null, from: ParticipationStatus | null, actor: { id: string; name: string } | null, extra: Partial<Prisma.ParticipationEventCreateManyParticipationInput> = {}) => ({
        collegeId, type, toStatus: to, fromStatus: from, source: (actor ? 'WEB_PORTAL' : 'SYSTEM') as 'WEB_PORTAL' | 'SYSTEM', actorId: actor?.id ?? null, actorName: actor?.name ?? null, createdAt: when, ...extra,
      });
      const invitation = { collegeId, tokenHash: hashToken(newToken()), state: 'ANSWERED' as const, sentAt: sent, deliveredAt: new Date(sent.getTime() + 60_000), openedAt: new Date(responded.getTime() - int(5, 300) * 60_000), answeredAt: responded, expiresAt: closes, createdAt: sent };
      const invited = event('invited', sent, null, null, null);
      const me = { id: u.id, name: u.name };
      if (plan === 'notInterested') {
        const [reason, note] = pick(NOT_INTERESTED);
        await prisma.placementParticipation.create({ data: { collegeId, seasonId: season.id, userId: u.id, status: 'NOT_INTERESTED', reasonCode: reason, reasonNote: note, respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: u.id, createdAt: sent, invitations: { create: invitation }, events: { createMany: { data: [invited, event('status_changed', responded, 'NOT_INTERESTED', 'NOT_DECIDED', me, { reasonCode: reason, note })] } } } });
        return;
      }
      if (plan === 'interested') {
        await prisma.placementParticipation.create({ data: { collegeId, seasonId: season.id, userId: u.id, status: 'INTERESTED', respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: u.id, createdAt: sent, invitations: { create: invitation }, events: { createMany: { data: [invited, event('status_changed', responded, 'INTERESTED', 'NOT_DECIDED', me)] } } } });
        return;
      }
      const kind = pick<Kind>(['strong', 'strong', 'strong', 'meets', 'meets', 'meets', 'meets', 'meets', 'lowSslc', 'lowCgpa', 'arrears', 'noSslc']);
      const profile = profileSchema.parse(profileFor(kind, u.rollNumber ?? u.id.slice(-8), subject, S.admission));
      const marks = derived(readProfile(profile, false), false);
      const isVerified = plan !== 'pending';
      const isApproved = plan === 'approved';
      const registered = isApproved ? at(dayFrom + int(14, 24), '15:00', int(0, 900)) : isVerified ? past(at(int(-14, -7), '15:00', int(0, 900))) : past(at(int(-6, -1), '15:00', int(0, 300)));
      const verified = isApproved ? at(dayFrom + int(27, 31), '11:00', int(0, 400)) : past(at(int(-5, -1), '11:00', int(0, 400)));
      const approved = at(dayFrom + int(33, 36), '12:00', int(0, 400));
      const status: ParticipationStatus = isApproved ? 'APPROVED' : isVerified ? 'VERIFIED' : 'REGISTERED';
      const p = await prisma.placementParticipation.create({
        data: {
          collegeId, seasonId: season.id, userId: u.id, status, respondedAt: responded, responseSource: 'WEB_PORTAL', actorId: isApproved ? pc.id : isVerified ? dpc.id : u.id, createdAt: sent, registeredAt: registered,
          ...(isVerified ? { verifiedAt: verified, verifiedById: dpc.id } : {}),
          ...(isApproved ? { approvedAt: approved, approvedById: pc.id } : {}),
          invitations: { create: invitation },
          events: {
            createMany: {
              data: [
                invited,
                event('status_changed', responded, 'INTERESTED', 'NOT_DECIDED', me),
                event('status_changed', registered, 'REGISTERED', 'INTERESTED', me),
                ...(isVerified ? [event('status_changed', verified, 'VERIFIED', 'REGISTERED', dpc)] : []),
                ...(isApproved ? [event('status_changed', approved, 'APPROVED', 'VERIFIED', pc)] : []),
              ],
            },
          },
          registration: {
            create: {
              collegeId, profile: profile as unknown as Prisma.InputJsonValue, step: 4, reviewStatus: isApproved ? 'APPROVED' : isVerified ? 'VERIFIED' : 'PENDING_VERIFICATION',
              cgpa: marks.overallCgpa, tenthPct: marks.sslcPct, twelfthPct: marks.hslcPct, activeBacklogs: marks.arrears.current,
              preferredRoles: some(ROLES_FOR[subject], int(1, 2)), preferredLocations: some(['Chennai', 'Coimbatore', 'Bengaluru', 'Madurai', 'Hyderabad'], int(1, 2)), confirmedAt: registered,
              ...(isVerified ? { detailsReviewedAt: verified, detailsReviewedById: dpc.id, verifiedAt: verified, verifiedById: dpc.id } : {}),
              ...(isApproved ? { approvedAt: approved, approvedById: pc.id } : {}),
            },
          },
        },
        select: { id: true },
      });
      if (isApproved) pool.push({ partId: p.id, user: u, profile, kind, offers: 0 });
    });
    pool.sort((a, b) => (a.user.rollNumber ?? '').localeCompare(b.user.rollNumber ?? ''));

    // Drives, oldest first — a student with an offer mostly sits out the drives after it.
    let offers = 0;
    for (const H of [...S.drives].sort((a, b) => a.day - b.day)) {
      const d = TPL[H.tpl]!;
      const ctc = d.ctc ? ([Number((d.ctc[0] * (1 + S.raise)).toFixed(1)), Number((d.ctc[1] * (1 + S.raise)).toFixed(1))] as [number, number]) : null;
      const range = (v?: string) => (v ? { start: v, op: 'gte', end: '' } : { start: '', op: '', end: '' });
      const deptIds = departments.filter((x) => d.depts.includes(x.code as Subject)).map((x) => x.id);
      const criteria = {
        batchIds: [batch.id], degreeIds: [batch.degreeId], departmentIds: deptIds,
        sslc: range(d.sslc), hsslc: range(d.hsslc), diplomaCgpa: range(), overallCgpa: range(d.cgpa),
        arrears: d.maxArrears == null ? { notConcerned: true, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: '' } : { notConcerned: false, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: d.maxArrears },
        tests: [],
      };
      const invitedDay = H.stage === 'justInvited' ? -1 : Math.min(H.day - 10, S.current ? -5 : H.day - 10);
      const lastAnswer = S.current ? Math.min(H.day - 1, 0) : H.day - 1;
      const nRounds = d.rounds.length;
      const roundDay = (i: number) => H.day + (i >= 2 ? 1 : 0);
      const roundEnd = (i: number) => (i === 0 ? '11:30' : '17:00');
      const published = (i: number) => at(roundDay(i), roundEnd(i), 90).toISOString();
      const publishedRounds = H.stage === 'done' ? nRounds : H.stage === 'marking' ? 1 : 0;
      const rounds = d.rounds.map((r, i) => ({
        no: i + 1, name: r.name, description: r.description, duration: r.duration,
        schedule: { date: iso(roundDay(i)), startTime: i === 0 ? '10:00' : '13:00', endTime: roundEnd(i), mode: r.online ? 'Online' : 'Offline (On campus)', venue: r.venue, link: r.online ? `https://${COMPANIES.find((c) => c.name === d.company)!.slug}.example.com/campus` : '', instructions: r.online ? 'Join 10 minutes early with your camera on' : 'Bring your college ID card and two copies of your resume', status: 'SCHEDULED', notifiedAt: at(Math.min(roundDay(i) - 3, invitedDay), '17:00').toISOString() },
        resultsPublishedAt: i < publishedRounds ? published(i) : null,
      }));
      const drive = await prisma.placementDrive.create({
        data: {
          collegeId, company: d.company, companyId: companyId.get(d.company)!, roles: d.roles, role: d.roles.join(', '), skills: d.skills,
          driveDate: day(H.day), heldUntil: nRounds > 2 ? day(H.day + 1) : null, venue: d.venue.replace('RVS College', COLLEGE), status: S.current ? 'OPEN' : 'CLOSED',
          opensAt: at(invitedDay, '10:00'), departmentCodes: d.depts, driveMode: d.mode, driveType: d.type, about: d.about,
          criteria, criteriaVersion: 1, rounds, targetCount: d.target, ctcMin: ctc?.[0] ?? null, ctcMax: ctc?.[1] ?? null, createdById: officer.id, createdAt: at(invitedDay - 3, '11:00'),
        },
      });
      const rules = readCriteria(drive.criteria);
      const t = { eligible: 0, accepted: 0, offers: 0 };
      const rows: Prisma.PlacementDriveCandidateCreateManyInput[] = [];
      for (const s of pool) {
        const u = s.user;
        const ev = evaluate({ batchId: u.batchId, degreeId: u.degreeId, departmentId: u.departmentId, pgStudent: false }, readProfile(s.profile, false), rules, L);
        const eligible = ev.result === 'ELIGIBLE';
        const answerRate = { done: 0.92, marking: 0.9, reviewing: 0.75, invited: 0.35, justInvited: 0 }[H.stage];
        const placedAlready = s.offers > 0 && (ctc?.[1] ?? 0) < 9;
        const r = rnd();
        const response = !eligible ? 'PENDING' : placedAlready && chance(0.75) ? 'DECLINED' : r < answerRate * 0.9 ? 'ACCEPTED' : r < answerRate ? 'DECLINED' : 'PENDING';
        const reviewRate = { done: 1, marking: 1, reviewing: 0.6, invited: 0, justInvited: 0 }[H.stage];
        const r2 = rnd();
        const staffStatus = response !== 'ACCEPTED' ? 'PENDING' : r2 < reviewRate * 0.94 ? 'APPROVED' : r2 < reviewRate ? 'REJECTED' : 'PENDING';
        const results: Record<string, Record<string, string>> = {};
        if (staffStatus === 'APPROVED' && publishedRounds > 0) {
          const absent = chance(0.08);
          for (let i = 0; i < nRounds; i++) {
            const no = String(i + 1);
            const boost = s.kind === 'strong' ? 0.12 : s.kind === 'meets' ? 0.03 : -0.05;
            const sel = rnd() < Math.min(0.97, (d.pass[i] ?? 0.6) + boost);
            const result = i === 0 && absent ? 'NOT_ATTENDED' : sel ? 'SELECTED' : 'NOT_SELECTED';
            const last = i === nRounds - 1;
            const mark: Record<string, string> = {
              result, score: result === 'NOT_ATTENDED' ? '' : String(sel ? int(62, 96) : int(25, 58)),
              remarks: result === 'NOT_ATTENDED' ? 'Absent' : sel ? pick(['Good', 'Clear basics', 'Confident', 'Strong problem solving', '']) : pick(['Below cut-off', 'Weak fundamentals', 'Needs more practice', '']),
              updatedAt: published(i),
            };
            if (sel && last) Object.assign(mark, { role: pick(d.roles), ctc: ctc ? String(Number(((ctc[0] + ctc[1]) / 2).toFixed(2))) : '' });
            if (i < publishedRounds) results[no] = { ...mark, notified: result };
            else if (H.stage === 'marking' && chance(0.7)) results[no] = { ...mark, updatedAt: past(at(-1, '16:00')).toISOString() };
            if (result !== 'SELECTED' || i >= publishedRounds) break;
            if (last) {
              t.offers++;
              s.offers++;
            }
          }
        }
        const invitedOn = at(invitedDay, '10:30', int(0, 30));
        const between2 = (lo: number, hi: number, hhmm: string) => past(at(lo, hhmm, int(0, Math.max(0, hi - lo) * 1440)));
        rows.push({
          collegeId, driveId: drive.id, participationId: s.partId, userId: u.id,
          eligibility: ev.result, reasons: ev.reasons as unknown as Prisma.InputJsonValue, reason: headline(ev.reasons), criteriaVersion: 1, evaluatedAt: invitedOn,
          inviteStatus: eligible ? 'SENT' : 'NOT_INVITED', invitedAt: eligible ? invitedOn : null,
          response, respondedAt: response === 'PENDING' ? null : between2(invitedDay + 1, lastAnswer - 2, '09:00'),
          staffStatus, staffReason: staffStatus === 'REJECTED' ? pick(REJECT_REASONS) : null,
          reviewedAt: staffStatus === 'PENDING' ? null : between2(lastAnswer - 1, lastAnswer - 1, '11:00'), reviewedById: staffStatus === 'PENDING' ? null : staffing.pcId,
          results: results as Prisma.InputJsonValue, createdAt: invitedOn,
        });
        if (eligible) t.eligible++;
        if (response === 'ACCEPTED') t.accepted++;
      }
      await prisma.placementDriveCandidate.createMany({ data: rows });
      await prisma.placementDrive.update({ where: { id: drive.id }, data: { appliedCount: t.accepted } });
      offers += t.offers;
    }
    const placed = pool.filter((s) => s.offers > 0).length;
    out.push(`${S.name} (${DEGREE} ${S.admission}):${students.length} students — ${tally.approved} approved, ${tally.notInterested} not interested${S.current ? `, ${tally.pending + tally.verified + tally.interested} still registering` : ''}; ${S.drives.length} drives, ${offers} offers, ${placed} placed`);
    console.log(`  ${out[out.length - 1]}`);
  }
  return out;
}
