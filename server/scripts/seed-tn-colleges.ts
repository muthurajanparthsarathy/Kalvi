/**
 * Dev only: turn the four test drafts into Tamil Nadu colleges, set each one up with data, take it live and issue its
 * first invoice. Every new account's password is 123.
 *   CONFIRM=TN MAIL_SEND_ALL= RESENDMAIL_API_KEY= RESEND_API_KEY= SMTP_HOST= npx tsx --env-file=.env scripts/seed-tn-colleges.ts
 *   ONLY=PSGCT … runs just that college.
 *
 *   VS College (VS01)           → PSG College of Technology, Coimbatore (PSGCT)
 *   VINITH THAVASIKUMAR (VT)    → Francis Xavier Engineering College, Tirunelveli (FXEC)
 *   grfdfdffdf (GFDF)           → Thiagarajar College of Engineering, Madurai (TCE)
 *   Basia Hoover (LEIS)         → Sri Sairam Engineering College, Chennai (SSEC)
 * and renames the two other sample colleges through the console's own Edit (their code and workspace address stay —
 * they are fixed once a college is activated): Sample Renewal College (SRC) → Kongu Engineering College, Perundurai;
 * Demo Onboarding College (DOC) → Mepco Schlenk Engineering College, Sivakasi. RVS College is left as it is.
 * Kongu and Mepco are then set to Affiliated (to Anna University), and a new university — Vellore Institute of
 * Technology (VIT), B.Tech — is started in onboarding and taken the same way as the four.
 * Kongu (Live, made by seed-renewal-sample.ts with no people) is then set up like the four: what activation would
 * have made (College Admin, roles, terminology, module settings), the same data for its modules (Placement, LMS),
 * and its invoice issued under the sample name is voided and issued again under the new one.
 *
 * Each college goes the way the console takes one, with the app's own code at every step:
 *  1. The draft gets its details, College Admin, modules (Placement, LMS, Hall booking) and commercials — billed from
 *     today, no trial (onboarding.updateDraft) — then is activated (onboarding.activate: roles, terminology, module
 *     settings, subscription, the admin's account).
 *  2. The college's own setup: roles, B.E. with CSE / ECE / EEE / MECH and four batches (sections A and B), staff and
 *     students, placement reviewers, halls with teams and three months of bookings, the academic calendar, six LMS
 *     courses with work, and the 2026–27 placement season with companies and drives (rvs-placement-history.ts).
 *  3. Go live (profile.goLive — refuses until setup steps 1–7 are really done).
 *  4. Its first invoice (invoices.generateDueInvoices for that college only). Kalvi's billing details (the seller) get
 *     sample values first when they were never set.
 * Mail stays off for the whole run: it refuses to start unless no mail provider is configured and MAIL_SEND_ALL is off.
 * Safe to run again: a Live college is skipped (its invoice isn't issued twice), and a college whose run stopped after
 * its LMS courses gets the rest — the placement season, go live and the invoice.
 */
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { hashPassword } from 'better-auth/crypto';
import { env } from '../src/config/env.js';
import { forTenant, prisma } from '../src/db/prisma.js';
import type { AuditActor } from '../src/core/audit.js';
import { loadModules, registry } from '../src/core/modules/registry.js';
import { enabledModules, loadAccess } from '../src/core/permissions/access.js';
import { COLLEGE_ADMIN, expandLevel, provisionSystemRoles, roleTemplates, syncPermissionCatalog } from '../src/core/permissions/engine.js';
import { defaultTerms } from '../src/core/terminology/terms.js';
import { calendarInput, createCalendarEntry } from '../src/college/calendar.js';
import * as fields from '../src/college/fields.js';
import { goLive } from '../src/college/profile.js';
import { createRole } from '../src/college/roles.js';
import { computeSetup } from '../src/college/setup.js';
import { batchPosition, deriveBatch } from '../src/lib/batch.js';
import { clock } from '../src/lib/clock.js';
import * as hall from '../src/modules/hall/service.js';
import { slotsOf } from '../src/modules/hall/common.js';
import type { Ctx as LmsCtx } from '../src/modules/lms/common.js';
import * as courses from '../src/modules/lms/courses.js';
import * as content from '../src/modules/lms/content.js';
import * as enrol from '../src/modules/lms/enrolment.js';
import * as work from '../src/modules/lms/work.js';
import { activate, adminSection, collegeSection, commercialsSection, createDraft, modulesSection, updateDraft } from '../src/platform/onboarding.js';
import { billing, generateDueInvoices, saveBillingProfile, voidInvoice } from '../src/platform/invoices.js';
import { updateCollege } from '../src/platform/service.js';
import { seedPlacementHistory } from './rvs-placement-history.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed colleges in production.');
  process.exit(1);
}
if (process.env.CONFIRM !== 'TN') {
  console.error('This renames and sets up four draft colleges on the shared database. Run it with CONFIRM=TN to go ahead.');
  process.exit(1);
}
if (env.mailMode !== 'console' || env.MAIL_SEND_ALL) {
  console.error('Mail must be off for this run: start it with MAIL_SEND_ALL= RESENDMAIL_API_KEY= RESEND_API_KEY= SMTP_HOST=');
  process.exit(1);
}

const PASSWORD = '123';
const MODULES = ['placement', 'lms', 'hall'];
type Gender = 'MALE' | 'FEMALE';
type Cycle = 'ANNUAL' | 'SEMESTER' | 'MONTHLY';
type Def = {
  /** The test draft it is made from; null = a new college, started in onboarding like the console's New college. */
  from: string | null;
  /** Engineering college (default) or a University — awards its own degrees, so no affiliation. */
  type?: 'Engineering' | 'University';
  institution?: 'AUTONOMOUS' | 'AFFILIATED' | 'UNIVERSITY';
  /** The degree its departments run (default B.E.). */
  degree?: { code: string; name: string; shortName: string };
  /** Where its staff and students start in the name lists (default: its place in DEFS). */
  nameSeed?: number;
  name: string;
  shortName: string;
  code: string;
  slug: string;
  city: string;
  domain: string;
  licensed: number;
  /** Students a department a batch (even: half in section A, half in B). */
  perBatch: number;
  cycle: Cycle;
  discountPct: number;
  poNumber: string;
  admin: [string, Gender];
};
const DEFS: Def[] = [
  { from: 'VS01', name: 'PSG College of Technology', shortName: 'PSG Tech', code: 'PSGCT', slug: 'psgtech', city: 'Coimbatore', domain: 'psgtech.test', licensed: 1200, perBatch: 36, cycle: 'ANNUAL', discountPct: 10, poNumber: 'PSGCT/PO/2026/118', admin: ['Karthikeyan', 'MALE'] },
  { from: 'VT', name: 'Francis Xavier Engineering College', shortName: 'Francis Xavier', code: 'FXEC', slug: 'fxec', city: 'Tirunelveli', domain: 'fxec.test', licensed: 900, perBatch: 24, cycle: 'SEMESTER', discountPct: 5, poNumber: 'FXEC/IT/2026/42', admin: ['Jebaraj', 'MALE'] },
  { from: 'GFDF', name: 'Thiagarajar College of Engineering', shortName: 'TCE', code: 'TCE', slug: 'tce', city: 'Madurai', domain: 'tce.test', licensed: 1000, perBatch: 30, cycle: 'ANNUAL', discountPct: 12, poNumber: 'TCE/PUR/2026/77', admin: ['Meenakshi', 'FEMALE'] },
  { from: 'LEIS', name: 'Sri Sairam Engineering College', shortName: 'Sairam', code: 'SSEC', slug: 'sairam', city: 'Chennai', domain: 'sairam.test', licensed: 1200, perBatch: 32, cycle: 'ANNUAL', discountPct: 8, poNumber: 'SSEC/PO/2026/203', admin: ['Vignesh', 'MALE'] },
  // A university (deemed), started new: B.Tech, no affiliating university.
  { from: null, type: 'University', institution: 'UNIVERSITY', degree: { code: 'BTECH', name: 'Bachelor of Technology', shortName: 'B.Tech.' }, nameSeed: 5, name: 'Vellore Institute of Technology', shortName: 'VIT', code: 'VIT', slug: 'vit', city: 'Vellore', domain: 'vit.test', licensed: 3000, perBatch: 40, cycle: 'ANNUAL', discountPct: 12, poNumber: 'VIT/PUR/2026/311', admin: ['Prakash', 'MALE'] },
];

/** Colleges whose Institution is switched to Affiliated (affiliated to Anna University), through the console's Edit. */
const AFFILIATED = ['KEC', 'MSEC'];

/** The other sample colleges: a real name only (from = the sample name it must still have). */
const RENAMES = [
  { code: 'SRC', newCode: 'KEC', slug: 'kongu', from: 'Sample Renewal College', name: 'Kongu Engineering College', shortName: 'Kongu Engineering', city: 'Perundurai', domain: 'kongu.test' },
  { code: 'DOC', newCode: 'MSEC', slug: 'mepco', from: 'Demo Onboarding College', name: 'Mepco Schlenk Engineering College', shortName: 'Mepco Schlenk', city: 'Sivakasi', domain: 'mepco.test' },
];

/** Kongu (was Sample Renewal College): Live already, set up like the four. Its subscription is kept as it is. */
const KONGU: Def = { from: 'SRC', name: 'Kongu Engineering College', shortName: 'Kongu Engineering', code: 'KEC', slug: 'kongu', city: 'Perundurai', domain: 'kongu.test', licensed: 500, perBatch: 30, cycle: 'ANNUAL', discountPct: 0, poNumber: '', admin: ['Kalaiselvi', 'FEMALE'] };
const KONGU_OLD_NAME = 'Sample Renewal College';

/** Kalvi's billing details when none were ever saved — sample values (the GSTIN is the form's own example). */
const SAMPLE_BILLING = {
  name: 'Kalvi',
  address: '2nd Floor, 14 Anna Salai, Chennai – 600002',
  state: 'Tamil Nadu',
  gstin: '33ABCDE1234F1Z5',
  pan: 'ABCDE1234F',
  email: '',
  bank: { name: '', account: '', ifsc: '' },
  prefix: 'KAL',
  paymentDays: 30,
  sac: '997331',
};

const DEPTS = [
  ['CSE', 'Computer Science & Engineering', 'CS'],
  ['ECE', 'Electronics & Communication Engineering', 'EC'],
  ['EEE', 'Electrical & Electronics Engineering', 'EE'],
  ['MECH', 'Mechanical Engineering', 'ME'],
] as const;
const STAFF_M = ['Arun', 'Balaji', 'Chandran', 'Dhanasekar', 'Elango', 'Ganesan', 'Gopal', 'Jayakumar', 'Kannan', 'Karthik', 'Kumaresan', 'Manikandan', 'Murugesan', 'Nagarajan', 'Palanisamy', 'Prabhu', 'Rajkumar', 'Ramesh', 'Sakthivel', 'Saravanan', 'Senthil', 'Shankar', 'Sivakumar', 'Subramani', 'Sundaram', 'Thangaraj', 'Velmurugan', 'Venkatesh', 'Vijayakumar', 'Anand', 'Bharathi', 'Dhinesh', 'Ilango', 'Kathiravan', 'Mohan', 'Pandian', 'Rajesh', 'Selvam', 'Thirumal', 'Mathivanan'];
const STAFF_F = ['Amutha', 'Anitha', 'Bhuvaneswari', 'Chitra', 'Devi', 'Geetha', 'Jayanthi', 'Kalaiselvi', 'Kavitha', 'Lakshmi', 'Malathi', 'Meena', 'Nirmala', 'Padma', 'Priya', 'Radha', 'Revathi', 'Sangeetha', 'Saranya', 'Shanthi', 'Sudha', 'Suganya', 'Uma', 'Vani', 'Vasanthi', 'Vijaya', 'Gomathi', 'Indira', 'Jothi', 'Mangai'];
const STUDENT_F = ['Aishwarya', 'Bhavana', 'Divya', 'Gayathri', 'Janani', 'Kaviya', 'Keerthana', 'Madhumitha', 'Monisha', 'Nithya', 'Pavithra', 'Ramya', 'Sandhiya', 'Sowmya', 'Vaishnavi', 'Yamini', 'Sneha', 'Pooja', 'Harshini', 'Abinaya', 'Anusha', 'Deepika', 'Dharani', 'Hema', 'Indhu', 'Jeevitha', 'Kalaivani', 'Lavanya', 'Mahalakshmi', 'Nandhini', 'Preethi', 'Revathi', 'Shalini', 'Swetha', 'Thenmozhi', 'Varshini'];
const STUDENT_M = ['Ajay', 'Bharath', 'Dinesh', 'Ezhil', 'Gowtham', 'Hariharan', 'Jayasurya', 'Karthikeyan', 'Lokesh', 'Manoj', 'Naveen', 'Pradeep', 'Raghul', 'Santhosh', 'Sridhar', 'Tamilselvan', 'Vignesh', 'Yuvaraj', 'Arjun', 'Balaji', 'Akash', 'Dhanush', 'Gokul', 'Kishore', 'Madhavan', 'Nithish', 'Prasanth', 'Ragavendra', 'Sabari', 'Surya', 'Thirumalai', 'Vasanth', 'Vishal', 'Aravind', 'Kavin', 'Saravanan'];
const INI = 'ABCDEGHJKLMNPRSTV'.split('');

// ── LMS courses: a subject for one department's batch, or for every department of a batch ──
type Q = { prompt: string; options: string[]; right: number[] };
type CourseDef = {
  code: string;
  title: string;
  description: string;
  dept: string | null;
  /** Year of study: 1 (first years) … 4 (final years). */
  year: number;
  /** Staff slot that teaches it (dept:slot), and an optional assistant. */
  teacher: string;
  assistant?: string;
  units: Array<[string, string[]]>;
  note: { title: string; body: string };
  link?: { title: string; url: string };
  quiz: { single: Q; tf: { prompt: string; answer: boolean }; multiple: Q };
  youDo: { title: string; prompt: string };
  handIns: number;
};
const COURSES: CourseDef[] = [
  {
    code: 'CS3301', title: 'Data Structures', description: 'Lists, stacks, queues, trees, graphs, sorting and hashing — how data is organised and why it matters for speed.', dept: 'CSE', year: 2, teacher: 'CSE:asst1', assistant: 'CSE:asst2',
    units: [['Lists', ['Abstract data types', 'Array implementation of lists', 'Linked lists', 'Applications of lists']], ['Stacks and Queues', ['Stack ADT', 'Queue ADT', 'Circular queue', 'Priority queue']], ['Trees', ['Binary trees', 'Binary search trees', 'AVL trees', 'Heaps']], ['Graphs', ['Representation of graphs', 'Breadth-first search', 'Depth-first search', 'Shortest path (Dijkstra)']], ['Searching, Sorting and Hashing', ['Binary search', 'Quick sort', 'Merge sort', 'Hashing']]],
    note: { title: 'Linked lists — class notes', body: 'A linked list stores items in nodes; each node keeps its value and a pointer to the next node.\n\nInserting at the head takes constant time, but reaching the k-th item means walking from the head, so it takes O(k).' },
    link: { title: 'Linked list (reading)', url: 'https://en.wikipedia.org/wiki/Linked_list' },
    quiz: { single: { prompt: 'Which operation takes O(1) time on a singly linked list?', options: ['Insert at the head', 'Search for a value', 'Insert at the tail (no tail pointer)', 'Read the k-th item'], right: [0] }, tf: { prompt: 'A doubly linked list node keeps pointers to both the next and the previous node.', answer: true }, multiple: { prompt: 'Which of these are linear data structures?', options: ['Array', 'Linked list', 'Binary tree', 'Queue'], right: [0, 1, 3] } },
    youDo: { title: 'Assignment 1 — stack applications', prompt: 'Convert the infix expression (A + B) * C - D / E to postfix and show the stack after each step.' }, handIns: 2,
  },
  {
    code: 'EC3501', title: 'Wireless Communication', description: 'Cellular systems, radio propagation, modulation and multiple access for mobile networks.', dept: 'ECE', year: 3, teacher: 'ECE:prof', assistant: 'ECE:asst2',
    units: [['The Cellular Concept', ['Frequency reuse', 'Channel assignment', 'Handoff', 'Interference and system capacity']], ['Mobile Radio Propagation', ['Free-space propagation', 'Reflection, diffraction and scattering', 'Small-scale fading']], ['Modulation Techniques', ['QPSK', 'MSK and GMSK', 'OFDM']], ['Multiple Access Techniques', ['FDMA', 'TDMA', 'CDMA', 'MIMO basics']]],
    note: { title: 'Frequency reuse — class notes', body: 'A service area is split into cells; each cluster of N cells uses all the channels once.\n\nThe same channels are used again in cells far enough apart, so a small spectrum serves many users.' },
    quiz: { single: { prompt: 'Frequency reuse in cellular systems mainly increases…', options: ['System capacity', 'Transmit power', 'Cell size', 'Battery life'], right: [0] }, tf: { prompt: 'Handoff moves an ongoing call from one cell to another.', answer: true }, multiple: { prompt: 'Which of these are multiple access techniques?', options: ['FDMA', 'TDMA', 'QPSK', 'CDMA'], right: [0, 1, 3] } },
    youDo: { title: 'Assignment 1 — multiple access', prompt: 'Compare FDMA, TDMA and CDMA, with one real system that uses each.' }, handIns: 1,
  },
  {
    code: 'EE3501', title: 'Power System Analysis', description: 'Modelling power systems, load flow, fault analysis and stability.', dept: 'EEE', year: 3, teacher: 'EEE:prof',
    units: [['Power System Modelling', ['Single-line diagram', 'Per-unit system', 'Impedance and reactance diagrams']], ['Power Flow Analysis', ['Bus classification', 'Gauss–Seidel method', 'Newton–Raphson method']], ['Fault Analysis', ['Symmetrical faults', 'Symmetrical components', 'Unsymmetrical faults']], ['Stability Analysis', ['Swing equation', 'Equal area criterion']]],
    note: { title: 'Per-unit system — class notes', body: 'Every quantity is divided by a chosen base: per-unit value = actual value / base value.\n\nWith one base MVA for the whole system and base kV following the transformer ratios, transformers disappear from the per-unit diagram.' },
    quiz: { single: { prompt: 'In a load flow study, which quantities are given at the slack bus?', options: ['Voltage magnitude and angle', 'Real and reactive power', 'Real power and voltage magnitude', 'Reactive power and angle'], right: [0] }, tf: { prompt: 'Newton–Raphson load flow usually needs fewer iterations than Gauss–Seidel.', answer: true }, multiple: { prompt: 'Which of these faults are unsymmetrical?', options: ['Line-to-ground', 'Line-to-line', 'Three-phase', 'Double line-to-ground'], right: [0, 1, 3] } },
    youDo: { title: 'Assignment 1 — Newton–Raphson load flow', prompt: 'Explain the steps of the Newton–Raphson load flow method, with a flowchart.' }, handIns: 1,
  },
  {
    code: 'ME3591', title: 'Design of Machine Elements', description: 'Designing shafts, joints, springs and bearings safely and economically.', dept: 'MECH', year: 3, teacher: 'MECH:prof',
    units: [['Fundamentals of Design', ['Design process', 'Factor of safety', 'Stress concentration', 'Theories of failure']], ['Shafts and Couplings', ['Design of shafts', 'Keys', 'Rigid and flexible couplings']], ['Joints', ['Bolted joints', 'Welded joints', 'Riveted joints']], ['Springs and Bearings', ['Helical springs', 'Leaf springs', 'Rolling contact bearings']]],
    note: { title: 'Factor of safety — class notes', body: 'Factor of safety = failure stress / allowable (working) stress.\n\nUse the yield stress for ductile materials and the ultimate stress for brittle ones.' },
    quiz: { single: { prompt: 'Factor of safety is the ratio of…', options: ['Failure stress to working stress', 'Working stress to failure stress', 'Load to area', 'Strain to stress'], right: [0] }, tf: { prompt: 'A sudden change in cross-section causes stress concentration.', answer: true }, multiple: { prompt: 'Which of these are permanent joints?', options: ['Welded', 'Riveted', 'Bolted', 'Adhesive-bonded'], right: [0, 1, 3] } },
    youDo: { title: 'Assignment 1 — shaft design', prompt: 'Design a solid shaft to transmit 20 kW at 300 rpm, allowable shear stress 40 MPa. Show each step.' }, handIns: 0,
  },
  {
    code: 'GE3151', title: 'Problem Solving and Python Programming', description: 'Thinking in steps and writing them in Python — for every first-year student.', dept: null, year: 1, teacher: 'CSE:prof', assistant: 'CSE:asst2',
    units: [['Computational Thinking', ['Algorithms', 'Pseudocode and flowcharts', 'Simple strategies']], ['Data, Expressions and Statements', ['Values and types', 'Variables and expressions', 'Operators and precedence']], ['Control Flow and Functions', ['Conditionals', 'Loops', 'Functions and return values']], ['Lists, Tuples and Dictionaries', ['Lists', 'Tuples', 'Dictionaries']], ['Files and Modules', ['Reading and writing files', 'Modules and packages', 'Exceptions']]],
    note: { title: 'Variables and types — class notes', body: 'A variable is a name for a value; the value has the type, not the name.\n\nint, float, str and bool are the everyday types. type(x) tells you which one x holds right now.' },
    link: { title: 'The Python tutorial', url: 'https://docs.python.org/3/tutorial/' },
    quiz: { single: { prompt: 'What does print(type(3.0)) show?', options: ["<class 'float'>", "<class 'int'>", "<class 'str'>", "<class 'double'>"], right: [0] }, tf: { prompt: 'In Python, indentation marks the body of a loop or an if block.', answer: true }, multiple: { prompt: 'Which of these can be changed after they are made (mutable)?', options: ['list', 'dict', 'tuple', 'set'], right: [0, 1, 3] } },
    youDo: { title: 'Assignment 1 — loops', prompt: 'Write a program that prints the multiplication table of a number read from the user, and explain how the loop works.' }, handIns: 2,
  },
  {
    code: 'HS3701', title: 'Aptitude and Placement Readiness', description: 'Aptitude, reasoning, verbal ability and interview skills for the final-year campus drives.', dept: null, year: 4, teacher: 'ECE:asst1', assistant: 'MECH:asst2',
    units: [['Quantitative Aptitude', ['Percentages', 'Profit and loss', 'Time and work', 'Time, speed and distance']], ['Logical Reasoning', ['Number series', 'Coding and decoding', 'Blood relations', 'Seating arrangement']], ['Verbal Ability', ['Reading comprehension', 'Sentence correction', 'Synonyms and antonyms']], ['Interview Skills', ['Writing a resume', 'Group discussion', 'HR interview questions']]],
    note: { title: 'Percentages — quick methods', body: 'x% of y is the same as y% of x — 16% of 25 is 25% of 16, which is 4.\n\nA rise of a% then a fall of a% leaves you a²/100 % below where you started.' },
    quiz: { single: { prompt: 'A shirt marked ₹800 is sold at 25% off. What is the selling price?', options: ['₹600', '₹640', '₹575', '₹625'], right: [0] }, tf: { prompt: 'If A finishes a work in 10 days and B in 15 days, together they finish it in 6 days.', answer: true }, multiple: { prompt: 'Which of these belong in a fresher’s resume?', options: ['Academic projects', 'Internships', 'Salary history', 'Technical skills'], right: [0, 1, 3] } },
    youDo: { title: 'Assignment 1 — your resume', prompt: 'Write a one-page resume for a campus drive: education, projects, skills and one internship or course.' }, handIns: 1,
  },
];

const step = (m: string) => console.log(`• ${m}`);
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const chunk = <T>(xs: T[], size = 500) => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));
/** A portrait from randomuser.me — the same one for the same person every run. */
const photoOf = (gender: Gender, n: number) => `https://randomuser.me/api/portraits/${gender === 'MALE' ? 'men' : 'women'}/${n % 100}.jpg`;
type Ctx = Parameters<typeof hall.book>[0];

async function ctxOf(collegeId: string, userId: string, agent: string): Promise<Ctx> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  return { userId: u.id, user: u, collegeId, isPlatformAdmin: false, access: await loadAccess(collegeId, u), ip: '127.0.0.1', userAgent: agent } as Ctx;
}

// ───────────────────────────── 1. Draft → activated ─────────────────────────────

async function activateCollege(def: Def, platform: AuditActor) {
  let college = await prisma.college.findUnique({ where: { code: def.code } });
  if (!college) {
    const details = collegeSection.parse({ name: def.name, shortName: def.shortName, code: def.code, slug: def.slug, type: def.type ?? 'Engineering', institution: def.institution ?? 'AUTONOMOUS', affiliation: def.institution === 'UNIVERSITY' ? '' : 'Anna University', city: def.city, state: 'Tamil Nadu', students: def.licensed, emailDomain: def.domain });
    let draft = def.from ? await prisma.college.findUnique({ where: { code: def.from } }) : null;
    if (def.from) {
      if (!draft) throw new Error(`Neither ${def.code} nor the draft ${def.from} is there`);
      if (draft.stage !== 'DRAFT') throw new Error(`${draft.name} (${def.from}) isn’t a draft any more — left alone`);
      step(`${draft.name} (${def.from}) → ${def.name} (${def.code})`);
    } else {
      // A new college: the console's New college (onboarding.createDraft), then the same steps.
      const made = await createDraft(details, platform);
      draft = await prisma.college.findUniqueOrThrow({ where: { id: made.id } });
      step(`New draft: ${def.name} (${def.code})`);
    }
    const today = clock.now().toISOString().slice(0, 10);
    const [first] = def.admin;
    await updateDraft(draft!.id, {
      college: details,
      admin: adminSection.parse({ name: `${first} ${INI[first.length % INI.length]}.`, title: 'College Administrator', email: `admin@${def.domain}`, password: 'Kalvi@2026', backup: null }),
      modules: modulesSection.parse(registry.modules().map((m) => ({ key: m.key, on: MODULES.includes(m.key), pricingModel: m.pricing.model, unitPrice: m.pricing.unitPrice, disabled: [] }))),
      commercials: commercialsSection.parse({ cycle: def.cycle, trialDays: 0, startsOn: today, termMonths: 12, discountPct: def.discountPct, poNumber: def.poNumber }),
      planKey: null,
    });
    college = await prisma.college.findUniqueOrThrow({ where: { id: draft!.id } });
  }
  if (college.stage === 'DRAFT') {
    step(`Activating ${def.code}`);
    const { runId } = await activate(college.id, def.code, platform);
    for (let i = 0; ; i++) {
      const run = await prisma.provisioningRun.findUniqueOrThrow({ where: { id: runId } });
      if (run.status === 'DONE') break;
      if (run.status === 'FAILED') throw new Error(`Activation failed: ${run.error}`);
      if (i > 240) throw new Error('Activation is taking too long');
      await sleep(500);
    }
    college = await prisma.college.findUniqueOrThrow({ where: { id: college.id } });
  }
  return college;
}

// ───────────────────────────── 2. The college's own setup ─────────────────────────────

async function setUp(def: Def, ci: number, collegeId: string, hash: string) {
  const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId } });
  const keeper = await prisma.user.findFirstOrThrow({ where: { collegeId, email: `admin@${def.domain}` } });
  const enabled = await enabledModules(collegeId);
  const on = (k: string) => enabled.includes(k);
  const now = clock.now();

  // The College Admin signs in with 123 like every dev account.
  await prisma.user.update({ where: { id: keeper.id }, data: { mustChangePassword: false, gender: def.admin[1], image: photoOf(def.admin[1], 60 + ci), employeeId: `${def.code}-000` } });
  const acct = await prisma.account.findFirst({ where: { userId: keeper.id, providerId: 'credential' } });
  if (acct) await prisma.account.update({ where: { id: acct.id }, data: { password: hash } });
  else await prisma.account.create({ data: { id: randomUUID(), userId: keeper.id, accountId: keeper.id, providerId: 'credential', password: hash } });
  await prisma.moduleAccess.createMany({ data: [...enabled, 'core'].map((k) => ({ collegeId, userId: keeper.id, moduleKey: k, enabled: true, source: 'role_default' })), skipDuplicates: true });
  const admin = await ctxOf(collegeId, keeper.id, 'seed-tn-colleges');
  const actor: AuditActor = { collegeId, actorId: keeper.id, actorName: keeper.name, source: 'web' };

  // ── Roles: every system role, then the college's own (as RVS has them) ──
  step('Roles');
  await provisionSystemRoles(forTenant(collegeId) as never, collegeId);
  const roleId = async (key: string) => (await prisma.role.findFirstOrThrow({ where: { collegeId, key } })).id;
  await prisma.fieldOption.createMany({
    data: [
      { collegeId, kind: 'role_category', code: 'administrative', label: 'Administrative', sortOrder: 0, createdById: keeper.id },
      { collegeId, kind: 'role_category', code: 'institution', label: 'Institution', sortOrder: 1, createdById: keeper.id },
    ],
    skipDuplicates: true,
  });
  type Grants = Record<string, Record<string, string[]>>;
  const role = (category: string, name: string, description: string, grants: Grants, scope = 'OWN', extra: { copyFromRoleId?: string } = {}) =>
    createRole(collegeId, { name, description, scope, categories: [category], ...(extra.copyFromRoleId ? { copyFromRoleId: extra.copyFromRoleId } : { grants }) } as never, actor);
  for (const [key, cats] of Object.entries({ college_admin: ['administrative'], principal: ['administrative'], hod: ['institution'], faculty: ['institution'], staff: ['institution'] })) {
    const r = await prisma.role.findFirst({ where: { collegeId, key } });
    if (!r) continue;
    await prisma.role.update({ where: { id: r.id }, data: { categories: cats } });
    await fields.rememberOption(collegeId, 'role_name', r.name, actor, cats);
  }
  await role('administrative', 'Vice Principal', 'Stands in for the Principal', {}, 'COLLEGE', { copyFromRoleId: await roleId('principal') });
  await role('administrative', 'Administrative Officer', 'College office: people and the structure', { core: { people: ['view', 'create', 'edit'], structure: ['view'], calendar: ['view'] } }, 'COLLEGE');
  await role('institution', 'Professor', 'Senior teaching staff', {}, 'DEPARTMENT', { copyFromRoleId: await roleId('faculty') });
  await role('institution', 'Assistant Professor', 'Teaching staff', {}, 'DEPARTMENT', { copyFromRoleId: await roleId('faculty') });
  await role('institution', 'Lab Technician', 'Runs the department labs', {});
  await role('institution', 'Office Staff', 'The college office — looks people up', { core: { people: ['view'] } }, 'COLLEGE');
  if (on('placement')) {
    await role('placement', 'Placement Admin', 'Everything in Placement — and adds people to it', { placement: expandLevel('placement', 'FULL') }, 'COLLEGE');
    await role('placement', 'Placement Incharge', 'Runs the placement cell day to day: drives, PC confirmation, rounds and offers', {
      placement: { companies: ['view', 'create', 'edit'], drives: ['view', 'create', 'edit', 'approve', 'export'], participation: ['view', 'edit', 'approve', 'export'], registration: ['view', 'edit', 'approve'], reasons: ['view'], applications: ['view', 'create', 'edit', 'approve', 'export'], offers: ['view', 'create', 'edit', 'approve', 'export'], reports: ['view', 'export'], people: ['view'], reviewers: ['view'] },
    }, 'COLLEGE');
    const pcGrants = roleTemplates().get('placement_coordinator')?.grants.placement ?? { participation: ['view'], registration: ['view'] };
    if (!(await prisma.role.findFirst({ where: { collegeId, key: 'placement_coordinator' } }))) await role('placement', 'Placement Coordinator', 'Placement for their department', { placement: pcGrants }, 'DEPARTMENT');
    await role('placement', 'Training Coordinator', 'Training and drive follow-up for the final years', { placement: { drives: ['view'], participation: ['view'], applications: ['view', 'edit'], reports: ['view'] } }, 'COLLEGE');
  }
  const hallBooker = { book: ['view', 'create'], calendar: ['view'], mybookings: ['view', 'edit', 'delete'], schedule: ['view'], reports: ['view', 'export'] };
  if (on('hall')) {
    await role('hall', 'Hall Admin', 'Everything in Hall booking — and adds people to it', { hall: expandLevel('hall', 'FULL') }, 'COLLEGE');
    await role('hall', 'Hall Incharge', 'Runs the halls: their rules, bookings and approvals', { hall: { ...hallBooker, approvals: ['view', 'approve'], duties: ['view', 'edit'], people: ['view'], manage: ['view', 'create', 'edit'] } }, 'COLLEGE');
    for (const [n, d] of [
      ['Housekeeping', 'Cleans and sets up halls before and after bookings'],
      ['Electrician', 'Power, lights, AC and projectors in the halls'],
      ['AV Technician', 'Mics, sound, recording and video calls for events'],
      ['Security Guard', 'Opens, locks and watches the halls during events'],
    ] as const)
      await role('hall', n, d, {});
    await role('hall', 'Hall Coordinator', 'Books halls for their department’s events', { hall: hallBooker }, 'DEPARTMENT');
  }
  if (on('lms')) {
    await role('lms', 'LMS Admin', 'Everything in the LMS — and adds people to it', { lms: expandLevel('lms', 'FULL') }, 'COLLEGE');
    await role('lms', 'Course Coordinator', 'Sets up courses and approves content for their department', { lms: { courses: ['view', 'create', 'edit'], content: ['view', 'approve'], assess: ['view', 'approve', 'export'] } }, 'DEPARTMENT');
  }

  // ── Structure: B.E., four departments, four batches, sections A and B ──
  step('Academic structure');
  const localDay = new Intl.DateTimeFormat('en-CA', { timeZone: college.timezone }).format(now);
  const month = Number(localDay.slice(5, 7));
  const ayStart = month >= 6 ? Number(localDay.slice(0, 4)) : Number(localDay.slice(0, 4)) - 1;
  const YEARS = [ayStart - 3, ayStart - 2, ayStart - 1, ayStart];
  const dg = def.degree ?? { code: 'BE', name: 'Bachelor of Engineering', shortName: 'B.E.' };
  const degree = await prisma.degree.create({ data: { collegeId, code: dg.code, name: dg.name, shortName: dg.shortName, durationYears: 4, level: 'UG', sortOrder: 0 } });
  await prisma.semester.createMany({ data: Array.from({ length: 8 }, (_, i) => ({ collegeId, degreeId: degree.id, number: i + 1, term: i % 2 === 0 ? 'ODD' : 'EVEN' })) });
  const batch = new Map<number, string>();
  for (const y of YEARS) {
    const b = deriveBatch(y, 4);
    const row = await prisma.batch.create({ data: { collegeId, degreeId: degree.id, admissionYear: b.admissionYear, endYear: b.endYear, label: b.label, status: batchPosition(y, 4, ayStart, month).status } });
    batch.set(y, row.id);
  }
  const semOf = (y: number) => Math.min(8, Math.max(1, batchPosition(y, 4, ayStart, month).semester));
  const dept = new Map<string, { id: string; roll: string }>();
  const section = new Map<string, string>();
  for (const [ti, [code, name, roll]] of DEPTS.entries()) {
    const d = await prisma.department.create({ data: { collegeId, degreeId: degree.id, code, name, sortOrder: ti } });
    dept.set(code, { id: d.id, roll });
    for (const y of YEARS) {
      await prisma.departmentBatch.create({ data: { collegeId, departmentId: d.id, batchId: batch.get(y)! } });
      for (const s of ['A', 'B']) {
        const row = await prisma.section.create({ data: { collegeId, departmentId: d.id, batchId: batch.get(y)!, semester: semOf(y), name: s, capacity: def.perBatch / 2 + 5 } });
        section.set(`${code}:${y}:${s}`, row.id);
      }
    }
  }

  // ── People ──
  step('Staff and students');
  const roles = new Map((await prisma.role.findMany({ where: { collegeId }, select: { id: true, key: true, name: true } })).flatMap((r) => [[r.key, r.id], [r.name, r.id]] as const));
  type Person = { slot?: string; name: string; gender: Gender; email: string; kind: 'FACULTY' | 'STAFF' | 'STUDENT'; designation?: string; employeeId?: string; rollNumber?: string; dept?: string; year?: number; section?: string; roleKeys: string[]; modules: string[]; hallThings?: string[]; photo: string };
  const people: Person[] = [];
  let n = 0;
  let mi = ci * 9; // where this college starts in the name lists, so colleges don't share staff names
  let fi = ci * 7;
  const staff = (p: { slot: string; gender: Gender; kind: 'FACULTY' | 'STAFF'; designation: string; dept?: string; roleKeys: string[]; modules: string[]; hallThings?: string[]; dr?: boolean }) => {
    n++;
    const first = p.gender === 'MALE' ? STAFF_M[mi++ % STAFF_M.length]! : STAFF_F[fi++ % STAFF_F.length]!;
    const title = p.dr ? 'Dr.' : p.gender === 'MALE' ? 'Mr.' : 'Ms.';
    people.push({ ...p, name: `${title} ${first} ${INI[(n + ci * 3) % INI.length]}.`, email: `${first.toLowerCase()}.${String(n).padStart(2, '0')}@${def.domain}`, employeeId: `${def.code}-${String(n).padStart(3, '0')}`, photo: photoOf(p.gender, n * 3 + ci * 17 + 7) });
  };
  const CORE = ['core'];
  const ALL = ['core', ...enabled];
  const teach = ['core', ...(on('lms') ? ['lms'] : [])];
  staff({ slot: 'principal', gender: 'MALE', kind: 'FACULTY', designation: 'Principal', roleKeys: ['principal'], modules: ALL, dr: true });
  staff({ slot: 'vp', gender: 'FEMALE', kind: 'FACULTY', designation: 'Vice Principal', roleKeys: ['Vice Principal'], modules: ALL, dr: true });
  staff({ slot: 'ao', gender: 'MALE', kind: 'STAFF', designation: 'Administrative Officer', roleKeys: ['Administrative Officer'], modules: CORE });
  staff({ slot: 'office', gender: 'FEMALE', kind: 'STAFF', designation: 'Office Assistant', roleKeys: ['Office Staff'], modules: CORE });
  if (on('hall')) staff({ slot: 'hallAdmin', gender: 'MALE', kind: 'STAFF', designation: 'Hall Admin', roleKeys: ['Hall Admin'], modules: ['hall'] });
  if (on('placement')) staff({ slot: 'placementAdmin', gender: 'FEMALE', kind: 'STAFF', designation: 'Placement Admin', roleKeys: ['Placement Admin'], modules: ['placement'] });
  if (on('lms')) staff({ slot: 'lmsAdmin', gender: 'FEMALE', kind: 'STAFF', designation: 'LMS Admin', roleKeys: ['LMS Admin'], modules: ['lms'] });
  if (on('placement')) {
    staff({ slot: 'po', gender: 'MALE', kind: 'STAFF', designation: 'Placement Officer', roleKeys: ['placement_officer'], modules: ['placement'] });
    staff({ slot: 'pi', gender: 'FEMALE', kind: 'STAFF', designation: 'Placement Incharge', roleKeys: ['Placement Incharge'], modules: ['placement'] });
    staff({ slot: 'tc', gender: 'MALE', kind: 'STAFF', designation: 'Training Coordinator', roleKeys: ['Training Coordinator'], modules: ['placement'] });
  }
  if (on('hall')) {
    staff({ slot: 'hi', gender: 'MALE', kind: 'STAFF', designation: 'Hall Incharge', roleKeys: ['Hall Incharge'], modules: ['hall'], hallThings: ['INCHARGE'] });
    staff({ slot: 'hk', gender: 'FEMALE', kind: 'STAFF', designation: 'Housekeeping', roleKeys: ['Housekeeping'], modules: ['hall'], hallThings: ['CLEANING', 'CHAIRS', 'WATER', 'STAGE'] });
    staff({ slot: 'el', gender: 'MALE', kind: 'STAFF', designation: 'Electrician', roleKeys: ['Electrician'], modules: ['hall'], hallThings: ['AC', 'LIGHTS', 'PROJECTOR'] });
    staff({ slot: 'av', gender: 'MALE', kind: 'STAFF', designation: 'AV Technician', roleKeys: ['AV Technician'], modules: ['hall'], hallThings: ['MIC', 'SOUND', 'RECORDING', 'PROJECTOR'] });
    staff({ slot: 'sg', gender: 'MALE', kind: 'STAFF', designation: 'Security Guard', roleKeys: ['Security Guard'], modules: ['hall'], hallThings: ['SECURITY'] });
  }
  // Each department: HOD, a professor (also Course Coordinator), two assistant professors — the first is the department's
  // Placement Coordinator and Hall Coordinator — and a lab technician.
  for (const [di, [code]] of DEPTS.entries()) {
    const g = (k: number): Gender => ((di + k + ci) % 3 === 0 ? 'FEMALE' : 'MALE');
    staff({ slot: `${code}:hod`, gender: g(0), kind: 'FACULTY', designation: 'Professor & Head', dept: code, roleKeys: ['hod'], modules: ALL, dr: true });
    staff({ slot: `${code}:prof`, gender: g(1), kind: 'FACULTY', designation: 'Professor', dept: code, roleKeys: ['Professor', ...(on('lms') ? ['Course Coordinator'] : [])], modules: teach, dr: true });
    staff({ slot: `${code}:asst1`, gender: g(2), kind: 'FACULTY', designation: 'Assistant Professor', dept: code, roleKeys: ['Assistant Professor', ...(on('placement') ? ['placement_coordinator'] : []), ...(on('hall') ? ['Hall Coordinator'] : [])], modules: [...teach, ...(on('placement') ? ['placement'] : []), ...(on('hall') ? ['hall'] : [])] });
    staff({ slot: `${code}:asst2`, gender: g(1) === 'MALE' ? 'FEMALE' : 'MALE', kind: 'FACULTY', designation: 'Assistant Professor', dept: code, roleKeys: ['Assistant Professor'], modules: teach });
    staff({ slot: `${code}:tech`, gender: 'MALE', kind: 'STAFF', designation: 'Lab Technician', dept: code, roleKeys: ['Lab Technician'], modules: CORE });
  }
  // Students: perBatch a department a batch, half in section A and half in B.
  let photoN = ci * 31;
  for (const [code] of DEPTS)
    for (const y of YEARS)
      for (let k = 1; k <= def.perBatch; k++) {
        const female = (k * 3 + y + code.length + ci) % 5 < 2;
        const list = female ? STUDENT_F : STUDENT_M;
        const first = list[(k * 7 + y + code.length * 3 + ci * 5) % list.length]!;
        const roll = `${String(y).slice(2)}B${dept.get(code)!.roll}${String(k).padStart(3, '0')}`;
        photoN++;
        people.push({ name: `${first} ${INI[(k + y + ci) % INI.length]}.`, gender: female ? 'FEMALE' : 'MALE', email: `${roll.toLowerCase()}@${def.domain}`, kind: 'STUDENT', rollNumber: roll, dept: code, year: y, section: k <= def.perBatch / 2 ? 'A' : 'B', roleKeys: ['student'], modules: [], photo: photoOf(female ? 'FEMALE' : 'MALE', photoN * 7) });
      }
  const missing = [...new Set(people.flatMap((p) => p.roleKeys))].filter((k) => !roles.has(k));
  if (missing.length) throw new Error(`Roles not found: ${missing.join(', ')}`);
  const baseRole = { FACULTY: roles.get('faculty')!, STAFF: roles.get('staff')!, STUDENT: roles.get('student')! };
  const userRows: Prisma.UserCreateManyInput[] = [];
  const roleRows: Prisma.UserRoleCreateManyInput[] = [];
  const accessRows: Prisma.ModuleAccessCreateManyInput[] = [];
  const accountRows: Prisma.AccountCreateManyInput[] = [];
  const idOf = new Map<string, string>();
  for (const [i, p] of people.entries()) {
    const id = randomUUID().replace(/-/g, '').slice(0, 25);
    idOf.set(p.email, id);
    const d = p.dept ? dept.get(p.dept)! : null;
    const student = p.kind === 'STUDENT';
    userRows.push({
      id, collegeId, name: p.name, email: p.email, emailVerified: true, kind: p.kind, status: 'ACTIVE', gender: p.gender, image: p.photo,
      initial: p.name.split(' ').pop()!.replace('.', ''), mobile: `9${String(700000000 + ci * 9_000_000 + i * 7919).slice(0, 9)}`,
      designation: p.designation ?? null, employeeId: p.employeeId ?? null, rollNumber: p.rollNumber ?? null, hallThings: p.hallThings ?? [],
      degreeId: d ? degree.id : null, departmentId: d?.id ?? null,
      batchId: student && d ? batch.get(p.year!)! : null, sectionId: student && d ? section.get(`${p.dept}:${p.year}:${p.section}`)! : null,
      admissionYear: student ? p.year! : null, activatedAt: now, invitedAt: now,
    });
    const own = p.roleKeys.map((k) => roles.get(k)!);
    for (const r of new Set([...own, baseRole[p.kind]])) roleRows.push({ collegeId, userId: id, roleId: r, departmentId: d?.id ?? null });
    const mods = student ? new Set(ALL) : new Set(p.modules);
    for (const k of new Set(['core', ...enabled])) accessRows.push({ collegeId, userId: id, moduleKey: k, enabled: mods.has(k), source: 'role_default' });
    accountRows.push({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: hash });
  }
  for (const c of chunk(userRows)) await prisma.user.createMany({ data: c });
  for (const c of chunk(roleRows)) await prisma.userRole.createMany({ data: c });
  for (const c of chunk(accessRows)) await prisma.moduleAccess.createMany({ data: c });
  for (const c of chunk(accountRows)) await prisma.account.createMany({ data: c });
  const bySlot = (slot: string) => idOf.get(people.find((p) => p.slot === slot)!.email)!;
  for (const [code] of DEPTS) await prisma.department.update({ where: { id: dept.get(code)!.id }, data: { hodId: bySlot(`${code}:hod`) } });
  const staffCount = people.filter((p) => p.kind !== 'STUDENT').length;
  const studentCount = people.length - staffCount;
  console.log(`  ${staffCount} staff, ${studentCount} students`);

  // ── Placement reviewers: each department's coordinator verifies (DPC), the Placement Incharge confirms (PC) ──
  const dpcByDept = new Map<string, string>();
  if (on('placement')) {
    for (const [code] of DEPTS) {
      const d = dept.get(code)!.id;
      dpcByDept.set(d, bySlot(`${code}:asst1`));
      await prisma.placementReviewer.create({ data: { collegeId, userId: bySlot(`${code}:asst1`), stage: 'DPC', scopes: [{ departmentId: d }], updatedById: keeper.id } });
    }
    await prisma.placementReviewer.create({ data: { collegeId, userId: bySlot('pi'), stage: 'PC', scopes: [...dept.values()].map((d) => ({ departmentId: d.id })), updatedById: keeper.id } });
  }

  // ── Halls: facilities, five halls with their teams ──
  const hallIds = new Map<string, string>();
  const principal = bySlot('principal');
  if (on('hall')) {
    step('Halls');
    await prisma.fieldOption.createMany({
      data: [
        ...[['SEMINAR', 'Seminar hall'], ['AUDITORIUM', 'Auditorium'], ['LAB', 'Lab'], ['CONFERENCE', 'Conference room'], ['CLASSROOM', 'Classroom']].map(([code, label], i) => ({ collegeId, kind: 'hall_type', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
        ...[['projector', 'Projector'], ['smartboard', 'Smart board'], ['mic', 'Mic'], ['sound', 'Sound system'], ['ac', 'AC'], ['wifi', 'Wi-Fi'], ['stage', 'Stage'], ['podium', 'Podium'], ['recording', 'Recording'], ['video', 'Video call']].map(([code, label], i) => ({ collegeId, kind: 'hall_facility', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
        ...[['chairs', 'Extra chairs'], ['stage', 'Stage setup'], ['water', 'Drinking water']].map(([code, label], i) => ({ collegeId, kind: 'hall_ready', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
        ...[['projector', 'Projector'], ['mic', 'Mic'], ['sound', 'Sound system'], ['lights', 'Stage lights'], ['recording', 'Recording'], ['ac', 'AC']].map(([code, label], i) => ({ collegeId, kind: 'hall_equipment', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
      ],
      skipDuplicates: true,
    });
    const TOTALS: Record<string, number> = { projector: 8, smartboard: 4, mic: 14, sound: 4, ac: 24, wifi: 30, stage: 1, podium: 6, recording: 2, video: 2 };
    for (const f of (await fields.list(collegeId, 'hall_facility')).items) if (f.code && TOTALS[f.code] !== undefined) await fields.update(collegeId, f.id, { quantity: TOTALS[f.code] }, actor);
    const principalRole = roles.get('principal')!;
    const [hi, hk, el, av, sg] = ['hi', 'hk', 'el', 'av', 'sg'].map(bySlot);
    const HALLS = [
      { name: 'Main Auditorium', kind: 'AUDITORIUM', capacity: 500, building: 'Main Block', floor: 'Ground floor', description: 'Main auditorium with stage and full sound — college-wide events.', facilities: { stage: 1, mic: 6, sound: 2, projector: 2, ac: 10, podium: 1, recording: 1, wifi: 1 }, approval: 'APPROVAL', steps: [{ kind: 'INCHARGE', userIds: [] }, { kind: 'PEOPLE', userIds: [principal], roleId: principalRole }], team: [[hi, ['INCHARGE']], [hk, ['CLEANING', 'STAGE', 'CHAIRS']], [el, ['PROJECTOR', 'AC']], [av, ['MIC', 'SOUND', 'RECORDING']], [sg, ['SECURITY']]] },
      { name: 'Seminar Hall', kind: 'SEMINAR', capacity: 120, building: 'Academic Block', floor: '1st floor', description: 'Tiered seminar hall with a smart board.', facilities: { projector: 1, smartboard: 1, mic: 2, ac: 3, wifi: 1, podium: 1 }, approval: 'APPROVAL', steps: [{ kind: 'HOD', userIds: [] }], team: [[hi, ['INCHARGE']], [hk, ['CLEANING']], [el, ['PROJECTOR', 'AC']], [av, ['MIC']]] },
      { name: 'Conference Room', kind: 'CONFERENCE', capacity: 25, building: 'Admin Block', floor: '1st floor', description: 'Board-room table for 25 with video-call kit.', facilities: { video: 1, smartboard: 1, ac: 2, wifi: 1 }, approval: 'APPROVAL', steps: [{ kind: 'PEOPLE', userIds: [principal], roleId: principalRole }], team: [[hi, ['INCHARGE']], [hk, ['CLEANING']], [el, ['AC']]] },
      { name: 'Library Hall', kind: 'SEMINAR', capacity: 80, building: 'Library Block', floor: 'Ground floor', description: 'Talks and reading sessions next to the library. Booked instantly.', facilities: { projector: 1, mic: 1, ac: 2, wifi: 1 }, approval: 'INSTANT', steps: [], team: [[hi, ['INCHARGE']], [hk, ['CLEANING']], [sg, ['SECURITY']]] },
      { name: 'Computer Lab 1', kind: 'LAB', capacity: 70, building: 'Academic Block', floor: '2nd floor', description: '70 systems — placement online tests and workshops. Booked instantly.', facilities: { projector: 1, ac: 4, wifi: 1 }, approval: 'INSTANT', steps: [], team: [[hi, ['INCHARGE']], [el, ['AC']]] },
    ] as const;
    for (const h of HALLS) {
      const made = await hall.createHall(admin, hall.hallInput.parse({ name: h.name, kind: h.kind, capacity: h.capacity, building: h.building, floor: h.floor, description: h.description, facilities: Object.keys(h.facilities), facilityCounts: h.facilities, approval: h.approval, advanceDays: 60, active: true, approvalSteps: h.steps }));
      hallIds.set(h.name, made.id);
      await hall.setTeam(admin, made.id, hall.teamInput.parse({ members: h.team.flatMap(([userId, things]) => things.map((r) => ({ userId, role: r }))) }));
    }
  }

  // ── Academic calendar ──
  step('Academic calendar');
  const CALENDAR = [
    { type: 'EVENT', title: 'Technical Symposium 2026', fromDate: '2026-10-22', toDate: '2026-10-23', note: 'Inter-college symposium run by the departments' },
    { type: 'EVENT', title: 'Internal Assessment — CIA 1', fromDate: '2026-10-28', toDate: '2026-10-31', note: 'Seminar hall used as an exam hall' },
    { type: 'HOLIDAY', title: 'Deepavali', fromDate: '2026-11-08', toDate: '2026-11-09', note: null, blocks: true },
    { type: 'EVENT', title: 'Sports Day', fromDate: '2026-11-14', toDate: '2026-11-14', note: 'Athletics in the morning, prizes in the evening' },
    { type: 'EVENT', title: 'Internal Assessment — CIA 2', fromDate: '2026-11-25', toDate: '2026-11-28', note: null },
    { type: 'VACATION', title: 'Semester break', fromDate: '2026-12-21', toDate: '2027-01-03', note: 'Odd semester ends', blocks: true },
  ];
  for (const e of CALENDAR) await createCalendarEntry(collegeId, calendarInput.parse(e), actor);
  const blocked = new Set(CALENDAR.filter((e) => e.blocks).flatMap((e) => {
    const out: string[] = [];
    for (let t = Date.parse(`${e.fromDate}T00:00:00Z`); t <= Date.parse(`${e.toDate}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
    return out;
  }));

  // ── Hall bookings: three months held (written directly), the coming days through the booking rules ──
  if (on('hall') && hallIds.size) {
    step('Hall bookings');
    const slots = await slotsOf(collegeId);
    const addDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
    const bookers = DEPTS.flatMap(([code]) => [bySlot(`${code}:asst1`), bySlot(`${code}:hod`)]);
    const TITLES = ['Guest Lecture: AI in Industry', 'IEEE Student Branch Meetup', 'Department Association Inauguration', 'Workshop on PCB Design', 'Alumni Talk', 'Pre-placement Talk', 'Parents–Teachers Meeting', 'Project Review — Final Year', 'Paper Presentation Contest', 'NSS Orientation', 'Coding Contest', 'Industrial Visit Briefing', 'Faculty Development Programme', 'Cultural Club Rehearsal', 'Seminar on Renewable Energy', 'Robotics Club Demo', 'Mock Interview Session', 'Aptitude Training'];
    const rand = (k: number) => ((Math.sin(k * 9301 + 49297 + ci * 131) + 1) / 2) % 1;
    const hallList = [...hallIds.entries()];
    const capOf: Record<string, number> = { 'Main Auditorium': 500, 'Seminar Hall': 120, 'Conference Room': 25, 'Library Hall': 80, 'Computer Lab 1': 70 };
    const rows: Prisma.HallBookingCreateManyInput[] = [];
    let seq = 0;
    for (let back = 90; back >= 1; back--) {
      const date = addDays(localDay, -back);
      if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0 || blocked.has(date)) continue;
      const count = Math.floor(rand(back) * 3);
      for (let j = 0; j < count; j++) {
        seq++;
        const [hallName, hallId] = hallList[Math.floor(rand(seq * 3) * hallList.length)]!;
        const len = 1 + Math.floor(rand(seq * 5) * 3);
        const from = Math.floor(rand(seq * 7) * (slots.length - len + 1));
        const s0 = slots[from]!;
        const s1 = slots[from + len - 1]!;
        if (rows.some((r) => r.hallId === hallId && r.date instanceof Date && r.date.toISOString().slice(0, 10) === date && !(s1.endsAt <= r.startsAt || s0.startsAt >= r.endsAt))) continue;
        const roll = rand(seq * 11);
        const status = roll < 0.82 ? 'CONFIRMED' : roll < 0.93 ? 'CANCELLED' : 'REJECTED';
        const instant = hallName === 'Library Hall' || hallName === 'Computer Lab 1';
        const bookedBy = bookers[Math.floor(rand(seq * 13) * bookers.length)]!;
        const createdAt = new Date(Date.parse(`${date}T10:00:00+05:30`) - (2 + Math.floor(rand(seq * 17) * 10)) * 86_400_000);
        rows.push({
          collegeId, hallId, code: `HB-${String(seq).padStart(5, '0')}`, date: new Date(`${date}T00:00:00Z`), startsAt: s0.startsAt, endsAt: s1.endsAt, slotCount: len,
          title: TITLES[Math.floor(rand(seq * 19) * TITLES.length)]!, attendees: Math.max(10, Math.round(capOf[hallName]! * (0.35 + rand(seq * 23) * 0.55))), needs: [], bookedById: bookedBy,
          status, instant: instant && status !== 'REJECTED',
          decidedById: instant || status === 'CANCELLED' ? null : bySlot('hi'), decidedAt: instant ? null : new Date(createdAt.getTime() + 86_400_000),
          decisionNote: status === 'REJECTED' ? 'The hall is needed for internal assessments that day' : null,
          cancelledById: status === 'CANCELLED' ? bookedBy : null, cancelledAt: status === 'CANCELLED' ? new Date(createdAt.getTime() + 2 * 86_400_000) : null, cancelNote: status === 'CANCELLED' ? 'Event postponed' : null,
          createdAt,
        });
      }
    }
    await prisma.hallBooking.createMany({ data: rows });
    const days: string[] = [];
    for (let d = 1; days.length < 6; d++) {
      const iso = addDays(localDay, d);
      if (new Date(`${iso}T00:00:00Z`).getUTCDay() !== 0 && !blocked.has(iso)) days.push(iso);
    }
    const BOOK = [
      { hall: 'Library Hall', day: 0, startsAt: '14:00', endsAt: '16:00', title: 'Book Club & Reading Session', attendees: 50, by: bySlot('CSE:asst1'), approve: [] as string[] },
      { hall: 'Computer Lab 1', day: 1, startsAt: '09:00', endsAt: '11:00', title: 'Mock Online Test — Final Year', attendees: 65, by: bySlot('ECE:asst1'), approve: [] },
      { hall: 'Seminar Hall', day: 2, startsAt: '11:15', endsAt: '13:15', title: 'IEEE Student Branch Meetup', attendees: 90, by: bySlot('CSE:asst1'), approve: [bySlot('CSE:hod')] },
      { hall: 'Main Auditorium', day: 3, startsAt: '14:00', endsAt: '17:00', title: 'Placement Orientation — Final Year', attendees: 140, by: bySlot('MECH:hod'), approve: [bySlot('hi'), principal] },
      { hall: 'Conference Room', day: 4, startsAt: '10:00', endsAt: '11:00', title: 'Placement Drive Review', attendees: 12, by: bySlot('EEE:asst1'), approve: [] },
    ];
    let upcoming = 0;
    for (const b of BOOK) {
      const hId = hallIds.get(b.hall)!;
      try {
        await hall.book(await ctxOf(collegeId, b.by, 'seed-tn-colleges'), hall.bookingInput.parse({ hallId: hId, date: days[b.day]!, startsAt: b.startsAt, endsAt: b.endsAt, title: b.title, attendees: b.attendees, needs: [] }));
        upcoming++;
        const id = (await prisma.hallBooking.findFirstOrThrow({ where: { collegeId, hallId: hId, title: b.title, date: new Date(`${days[b.day]}T00:00:00Z`) }, select: { id: true } })).id;
        for (const who of b.approve) await hall.decide(await ctxOf(collegeId, who, 'seed-tn-colleges'), id, hall.decideInput.parse({ decision: 'APPROVE' }));
      } catch (e) {
        console.log(`  ! ${b.title}: ${(e as Error).message}`);
      }
    }
    console.log(`  ${rows.length} past bookings, ${upcoming} coming up`);
  }

  // ── LMS: six courses, made by the LMS Admin with the LMS's own services ──
  if (on('lms')) {
    step('LMS courses');
    const lms = (await ctxOf(collegeId, bySlot('lmsAdmin'), 'seed-tn-colleges')) as unknown as LmsCtx;
    for (const k of ['lms.courses.create', 'lms.enrol.create', 'lms.activities.create', 'lms.resources.create']) if (lms.access.perms.get(k) !== 'COLLEGE') throw new Error(`The LMS Admin needs ${k} for the whole college`);
    const ids = (k: number) => 'abcdefghij'.slice(0, k).split('');
    const dueIn = (d: number) => new Date(clock.nowMs() + d * 86_400_000).toISOString();
    for (const d of COURSES) {
      const year = ayStart - (d.year - 1);
      const departmentId = d.dept ? dept.get(d.dept)!.id : null;
      const { id } = await courses.createCourse(lms, courses.courseInput.parse({ code: d.code, title: d.title, description: d.description, degreeId: degree.id, departmentId, batchId: batch.get(year)!, semester: semOf(year), levelNames: ['Unit', 'Topic', 'Subtopic'], status: 'DRAFT' }));
      const unitIds: string[] = [];
      let firstTopic = '';
      for (const [unit, topics] of d.units) {
        const u = await courses.addNode(lms, id, { parentId: null, title: unit, summary: null });
        unitIds.push(u.id);
        for (const t of topics) {
          const node = await courses.addNode(lms, id, { parentId: u.id, title: t, summary: null });
          firstTopic ||= node.id;
        }
      }
      await content.addResource(lms, id, content.resourceInput.parse({ kind: 'NOTE', title: d.note.title, body: d.note.body, nodeId: firstTopic }));
      if (d.link) await content.addResource(lms, id, content.resourceInput.parse({ kind: 'LINK', title: d.link.title, url: d.link.url, nodeId: unitIds[0] }));
      const quiz = await content.addActivity(lms, id, content.activityInput.parse({ phase: 'YOU_DO', kind: 'ASSESSMENT', title: `Unit I quiz — ${d.units[0]![0]}`, instructions: 'Three questions. You have two tries; your best one counts.', nodeId: unitIds[0], dueAt: dueIn(7), attempts: 2, timeLimit: 15 }));
      const opts = (o: string[]) => o.map((text, i) => ({ id: ids(o.length)[i]!, text }));
      await content.addQuestion(lms, quiz.id, content.questionInput.parse({ type: 'SINGLE', prompt: d.quiz.single.prompt, options: opts(d.quiz.single.options), answer: ids(d.quiz.single.options.length)[d.quiz.single.right[0]!], marks: 2 }));
      await content.addQuestion(lms, quiz.id, content.questionInput.parse({ type: 'TRUE_FALSE', prompt: d.quiz.tf.prompt, answer: d.quiz.tf.answer ? 'T' : 'F', marks: 1 }));
      await content.addQuestion(lms, quiz.id, content.questionInput.parse({ type: 'MULTIPLE', prompt: d.quiz.multiple.prompt, options: opts(d.quiz.multiple.options), answer: d.quiz.multiple.right.map((r) => ids(d.quiz.multiple.options.length)[r]!), marks: 2 }));
      const assignment = await content.addActivity(lms, id, content.activityInput.parse({ phase: 'YOU_DO', kind: 'ASSIGNMENT', title: d.youDo.title, instructions: 'Answer in your own words. Late answers are taken, marked late.', nodeId: unitIds[1] ?? unitIds[0], dueAt: dueIn(14), answerText: true, answerFile: false }));
      await content.addQuestion(lms, assignment.id, content.questionInput.parse({ type: 'LONG', prompt: d.youDo.prompt, marks: 10 }));
      for (const a of [quiz.id, assignment.id]) await content.setActivityStatus(lms, a, 'PUBLISHED');
      await enrol.addPeople(lms, id, { userIds: [bySlot(d.teacher)], role: 'TEACHER' });
      if (d.assistant) await enrol.addPeople(lms, id, { userIds: [bySlot(d.assistant)], role: 'ASSISTANT' });
      const bulk = await enrol.addBulk(lms, id, enrol.bulkInput.parse({ people: 'STUDENTS', role: 'STUDENT', degreeId: d.dept ? null : degree.id, departmentId, batchId: batch.get(year)! }));
      await courses.setStatus(lms, id, 'PUBLISHED');
      // A few hand-ins: the quiz (all right, one wrong, two wrong) and — in some courses — the assignment, to mark.
      const students = await prisma.lmsEnrolment.findMany({ where: { courseId: id, role: 'STUDENT' }, select: { userId: true }, orderBy: { user: { name: 'asc' } }, take: 3 });
      const questions = await prisma.lmsQuestion.findMany({ where: { activityId: quiz.id }, orderBy: { sortOrder: 'asc' }, select: { id: true, type: true, answer: true, options: true } });
      const longQ = (await prisma.lmsQuestion.findFirstOrThrow({ where: { activityId: assignment.id }, select: { id: true } })).id;
      for (const [i, s] of students.entries()) {
        const sctx = (await ctxOf(collegeId, s.userId, 'seed-tn-colleges')) as unknown as LmsCtx;
        const answers: Record<string, string | string[]> = {};
        for (const [j, qq] of questions.entries()) {
          const wrong = j < i;
          const all = ((qq.options as Array<{ id: string }> | null) ?? []).map((o) => o.id);
          if (qq.type === 'MULTIPLE') answers[qq.id] = wrong ? all.slice(0, 1) : (qq.answer as string[]);
          else if (qq.type === 'TRUE_FALSE') answers[qq.id] = wrong ? (qq.answer === 'T' ? 'F' : 'T') : (qq.answer as string);
          else answers[qq.id] = wrong ? all.find((x) => x !== qq.answer)! : (qq.answer as string);
        }
        await work.submit(sctx, quiz.id, { answers, results: {}, text: null }, undefined);
        if (i < d.handIns) await work.submit(sctx, assignment.id, { answers: { [longQ]: `My answer to “${d.youDo.title}”: I worked through it step by step as shown in class, and checked the result at the end.` }, results: {}, text: null }, undefined);
      }
      console.log(`  ${d.code} · ${d.title} — ${bulk.added} students, ${students.length} quiz hand-ins${d.handIns ? `, ${Math.min(d.handIns, students.length)} assignments to mark` : ''}`);
    }
  }

  // ── Placement: companies and the running season, with its drives ──
  if (on('placement')) {
    step('Placement season');
    await seedPlacementHistory(collegeId, college.timezone, { officerId: bySlot('po'), pcId: bySlot('pi'), dpcByDept }, { collegeName: def.name, degree: dg.shortName });
  }
  return { staff: staffCount, students: studentCount, keeper };
}

/** A run stopped after the LMS courses: add what comes after them — the placement season (go live and the invoice follow). */
async function finish(def: Def, collegeId: string) {
  const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId } });
  const made = await prisma.lmsCourse.count({ where: { collegeId } });
  if (made < COURSES.length) throw new Error(`${def.code} stopped before its LMS courses were all made (${made} of ${COURSES.length}) — not adding data on top of a part-made college`);
  if (await prisma.placementSeason.count({ where: { collegeId } })) return;
  step('Placement season (the earlier run stopped before it)');
  const officer = await prisma.userRole.findFirstOrThrow({ where: { collegeId, role: { key: 'placement_officer' } }, select: { userId: true } });
  const pc = await prisma.placementReviewer.findFirstOrThrow({ where: { collegeId, stage: 'PC' }, select: { userId: true } });
  const dpcs = await prisma.placementReviewer.findMany({ where: { collegeId, stage: 'DPC' }, select: { userId: true, scopes: true } });
  const dpcByDept = new Map(dpcs.map((r) => [(r.scopes as Array<{ departmentId: string }>)[0]!.departmentId, r.userId]));
  await seedPlacementHistory(collegeId, college.timezone, { officerId: officer.userId, pcId: pc.userId, dpcByDept }, { collegeName: def.name, degree: (def.degree ?? { shortName: 'B.E.' }).shortName });
}

/**
 * A Live college made without activation (seed-renewal-sample.ts): what activation's provisioning makes — the College
 * Admin role, published terminology, each module's settings and the admin's account — then the modules' enable hooks.
 */
async function bootstrap(def: Def, collegeId: string, hash: string) {
  const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId } });
  const enabled = await enabledModules(collegeId);
  const now = clock.now();
  await provisionSystemRoles(forTenant(collegeId) as never, collegeId, [COLLEGE_ADMIN]);
  const terms = defaultTerms(college.terminologyPreset);
  await prisma.terminology.createMany({ data: Object.entries(terms).map(([key, v]) => ({ collegeId, key, singular: v.singular, plural: v.plural, publishedAt: now })), skipDuplicates: true });
  for (const k of enabled) {
    const man = registry.get(k);
    if (!man || man.core) continue;
    await prisma.moduleSetting.upsert({ where: { collegeId_moduleKey: { collegeId, moduleKey: k } }, create: { collegeId, moduleKey: k, settings: man.defaultSettings as Prisma.InputJsonValue }, update: {} });
  }
  const role = await prisma.role.findFirstOrThrow({ where: { collegeId, key: COLLEGE_ADMIN } });
  const [first] = def.admin;
  const u = await prisma.user.create({ data: { collegeId, name: `${first} ${INI[first.length % INI.length]}.`, email: `admin@${def.domain}`, kind: 'STAFF', designation: 'College Administrator', status: 'ACTIVE', emailVerified: true, activatedAt: now, createdAt: now } });
  await prisma.account.create({ data: { id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: hash } });
  await prisma.userRole.create({ data: { collegeId, userId: u.id, roleId: role.id } });
  for (const k of enabled) await registry.get(k)?.hooks?.onModuleEnabled?.({ collegeId, actorId: u.id, source: 'platform' });
  step(`College Admin admin@${def.domain}, roles, terminology and ${enabled.filter((k) => !registry.get(k)?.core).join(' + ')} settings`);
}

/** Kongu: set up like the four (once), and its invoice issued under the sample name voided and issued again. */
async function kongu(platform: AuditActor, hash: string) {
  const c = await prisma.college.findUnique({ where: { code: KONGU.code } });
  if (!c || c.name !== KONGU.name) return null;
  console.log(`\n━━ ${KONGU.name} ━━`);
  if (!(await prisma.user.count({ where: { collegeId: c.id } }))) {
    if (c.stage !== 'LIVE') throw new Error(`${KONGU.name} isn’t Live — left alone`);
    await bootstrap(KONGU, c.id, hash);
    await setUp(KONGU, 4, c.id, hash);
    const st = await computeSetup(c.id);
    const waiting = st.steps.slice(0, 7).filter((s) => !s.done);
    if (waiting.length) throw new Error(`Setup not complete: ${waiting.map((s) => `${s.title} (${s.left ?? 'not done'})`).join('; ')}`);
    step(`Setup ${st.done} of ${st.total} steps`);
    await markActive(c.id);
  }
  const old = await prisma.invoice.findMany({ where: { collegeId: c.id, status: 'ISSUED' }, select: { id: true, number: true, buyer: true } });
  for (const i of old) {
    if ((i.buyer as { name?: string } | null)?.name !== KONGU_OLD_NAME) continue;
    await voidInvoice(i.id, { reason: `College renamed from ${KONGU_OLD_NAME} — issued again under its new name` }, platform);
    step(`Voided ${i.number} (issued to ${KONGU_OLD_NAME})`);
  }
  const inv = await generateDueInvoices(platform, c.id);
  for (const i of inv.invoices) console.log(`  issued ${i.number} — ₹${i.total.toLocaleString('en-IN')}`);
  return c.id;
}

/** Kongu and Mepco → Affiliated (to Anna University), as the console's Edit does it — nothing else about them changes. */
async function setAffiliated(platform: AuditActor) {
  for (const code of AFFILIATED) {
    const c = await prisma.college.findUnique({ where: { code } });
    if (!c || (c.draft as { institution?: unknown } | null)?.institution === 'AFFILIATED') continue;
    const input = collegeSection.parse({ name: c.name, shortName: c.shortName, code: c.code, slug: c.slug, type: c.type, institution: 'AFFILIATED', affiliation: c.affiliation || 'Anna University', city: c.city ?? '', state: c.state ?? '', students: c.studentsLicensed, emailDomain: c.emailDomain ?? '' });
    await updateCollege(c.id, input, platform);
    step(`${c.name} (${code}) → Affiliated to ${input.affiliation}`);
  }
}

/**
 * Sample Renewal / Demo Onboarding → real names, as the console's Edit does it; then (dev data only — the console keeps
 * them fixed once a college is activated) a code and workspace address that match the new name (S7).
 */
async function renameOthers(platform: AuditActor) {
  for (const r of RENAMES) {
    const c = await prisma.college.findUnique({ where: { code: r.code } });
    if (!c || c.name !== r.from) continue;
    const users = await prisma.user.count({ where: { collegeId: c.id } });
    // A college with accounts keeps its email domain (its people's addresses are on it).
    const input = collegeSection.parse({ name: r.name, shortName: r.shortName, code: c.code, slug: c.slug, type: 'Engineering', institution: 'AUTONOMOUS', affiliation: 'Anna University', city: r.city, state: 'Tamil Nadu', students: c.studentsLicensed, emailDomain: users ? (c.emailDomain ?? '') : r.domain });
    await updateCollege(c.id, input, platform);
    if (!(await prisma.college.findFirst({ where: { OR: [{ code: r.newCode }, { slug: r.slug }], NOT: { id: c.id } } }))) await prisma.college.update({ where: { id: c.id }, data: { code: r.newCode, slug: r.slug } });
    step(`${r.from} (${c.code}) → ${r.name} (${r.newCode}), ${r.city} — stays ${c.stage === 'LIVE' ? 'Live' : c.stage.toLowerCase().replace('_', ' ')}`);
  }
}

/**
 * Everyone the seed acted as was, in the app, signed in and active: their "last active" is their latest action (S6) —
 * so the console doesn't say "never signed in" or "nobody signed in this week" beside the work they did.
 */
async function markActive(collegeId: string) {
  const acts = await prisma.auditLog.groupBy({ by: ['actorId'], where: { collegeId, actorId: { not: null } }, _max: { createdAt: true } });
  for (const a of acts) if (a.actorId && a._max.createdAt) await prisma.user.updateMany({ where: { id: a.actorId, collegeId, lastActiveAt: null }, data: { lastActiveAt: a._max.createdAt } });
}

/** Kalvi's billing details (the seller on every invoice): sample values when they were never set. */
async function ensureBilling(platform: AuditActor) {
  const b = await billing();
  if (b.gstin && b.address && b.state) return;
  step('Kalvi billing details: sample values saved (Invoices → Billing details)');
  await saveBillingProfile({ ...SAMPLE_BILLING, name: b.name || SAMPLE_BILLING.name, prefix: b.prefix || SAMPLE_BILLING.prefix }, platform);
}

/** One line for the closing report: stage, people, admin and invoices. */
async function summary(def: Def, collegeId: string) {
  const [college, students, everyone, issued] = await Promise.all([
    prisma.college.findUniqueOrThrow({ where: { id: collegeId }, select: { stage: true } }),
    prisma.user.count({ where: { collegeId, kind: 'STUDENT' } }),
    prisma.user.count({ where: { collegeId } }),
    prisma.invoice.findMany({ where: { collegeId }, select: { number: true, total: true, status: true }, orderBy: { number: 'asc' } }),
  ]);
  return `${def.name} (${def.code}) · ${college.stage} · ${everyone - students} staff, ${students} students · admin@${def.domain} · ${issued.map((i) => `${i.number} ₹${i.total.toLocaleString('en-IN')} ${i.status}`).join(', ') || 'no invoice'}`;
}

// ───────────────────────────── main ─────────────────────────────

async function main() {
  const started = Date.now();
  await loadModules();
  await syncPermissionCatalog();
  const devAdmin = await prisma.user.findFirst({ where: { isPlatformAdmin: true, name: 'Dev Admin' }, select: { id: true, name: true } });
  const platform: AuditActor = { collegeId: null, actorId: devAdmin?.id ?? null, actorName: devAdmin?.name ?? 'Kalvi', source: 'platform' };
  const hash = await hashPassword(PASSWORD);
  const only = process.env.ONLY?.trim().toUpperCase();
  const report: string[] = [];
  if (!only) {
    await renameOthers(platform);
    await setAffiliated(platform);
  }
  for (const [ci, def] of DEFS.entries()) {
    if (only && only !== def.code) continue;
    console.log(`\n━━ ${def.name} ━━`);
    let college = await activateCollege(def, platform);
    const users = await prisma.user.count({ where: { collegeId: college.id } });
    if (college.stage !== 'LIVE') {
      if (users > 1) await finish(def, college.id);
      else await setUp(def, def.nameSeed ?? ci, college.id, hash);
      step('Go live');
      const st = await computeSetup(college.id);
      const waiting = st.steps.slice(0, 7).filter((s) => !s.done);
      if (waiting.length) throw new Error(`Not ready to go live: ${waiting.map((s) => `${s.title} (${s.left ?? 'not done'})`).join('; ')}`);
      const keeper = await prisma.user.findFirstOrThrow({ where: { collegeId: college.id, email: `admin@${def.domain}` } });
      await goLive(college.id, { collegeId: college.id, actorId: keeper.id, actorName: keeper.name, source: 'web' });
      await markActive(college.id);
      college = await prisma.college.findUniqueOrThrow({ where: { id: college.id } });
    }

    // The first invoice — Kalvi's billing details (the seller) first, when they were never set.
    await ensureBilling(platform);
    step('First invoice');
    const inv = await generateDueInvoices(platform, college.id);
    for (const i of inv.invoices) console.log(`  issued ${i.number} — ₹${i.total.toLocaleString('en-IN')}`);
    report.push(await summary(def, college.id));
  }
  if (!only || only === KONGU.code) {
    await ensureBilling(platform);
    const id = await kongu(platform, hash);
    if (id) report.push(await summary(KONGU, id));
  }
  console.log(`\n✔ Done in ${Math.round((Date.now() - started) / 1000)} s — every new password is ${PASSWORD}`);
  for (const r of report) console.log(`  ${r}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
