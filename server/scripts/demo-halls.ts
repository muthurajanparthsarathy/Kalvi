/**
 * Demo data for Hall booking (Meridian College): 20 halls with their teams, rules and approval steps, and about three
 * weeks of bookings around today — finished ones, today's, coming ones, whole days booked out, requests waiting at
 * different approval steps, an ask to move, two paused halls and a closed day. Nothing is sent: no notices, no emails.
 *
 *   npx tsx --env-file=.env scripts/demo-halls.ts seed    → creates it all, keeps every id in scripts/demo-halls.ids.json
 *   npx tsx --env-file=.env scripts/demo-halls.ts clean   → deletes exactly those (and the hall notices about these halls)
 *
 * Five support staff are added for it (electrician, AC, security, housekeeping, estate manager) with *.kalvi.test
 * emails and no sign-in invite; the college's own support staff are left off these halls.
 */
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Prisma } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { enabledModules } from '../src/core/permissions/access.js';
import { addDays, localNow, timezoneOf } from '../src/modules/hall/common.js';
import { planFor, type PlanStep } from '../src/modules/hall/approval.js';

const COLLEGE = 'cmupegqzu002rvaks12ch4nxe'; // Meridian College of Engineering
const IDS_FILE = fileURLToPath(new URL('./demo-halls.ids.json', import.meta.url));
type Ids = { at: string; users: string[]; halls: string[]; bookings: string[]; closures: string[]; fieldOptions: string[]; hallNames: string[] };

// ───────────── A little randomness that comes out the same every run ─────────────
let seed = 20261015;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
const chance = (p: number) => rnd() < p;
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

// ───────────── People ─────────────
const STAFF = [
  { key: 'estate', name: 'Velu K.', initial: 'K', gender: 'MALE', designation: 'Estate Manager', employeeId: 'MCE-S101', email: 'velu.k@meridian.kalvi.test', mobile: '+91 94431 20101' },
  { key: 'electric', name: 'Murugan R.', initial: 'R', gender: 'MALE', designation: 'Electrician', employeeId: 'MCE-S102', email: 'murugan.r@meridian.kalvi.test', mobile: '+91 94431 20102' },
  { key: 'ac', name: 'Kannan S.', initial: 'S', gender: 'MALE', designation: 'AC Technician', employeeId: 'MCE-S103', email: 'kannan.s@meridian.kalvi.test', mobile: '+91 94431 20103' },
  { key: 'security', name: 'Raju P.', initial: 'P', gender: 'MALE', designation: 'Security Supervisor', employeeId: 'MCE-S104', email: 'raju.p@meridian.kalvi.test', mobile: '+91 94431 20104' },
  {
    key: 'house',
    name: 'Lakshmi V.',
    initial: 'V',
    gender: 'FEMALE',
    designation: 'Housekeeping Supervisor',
    employeeId: 'MCE-S105',
    email: 'lakshmi.v@meridian.kalvi.test',
    mobile: '+91 94431 20105',
  },
] as const;
type StaffKey = (typeof STAFF)[number]['key'];

/** Faculty and staff who book (by name), with a phone for the contact line. */
const BOOKERS = [
  'Ms. Kavya P.',
  'Dr. Meena Krishnan',
  'Karthik V.',
  'Anand M.',
  'Ms. Swetha R.',
  'Dr. Nirmala D.',
  'Mr. Hari K.',
  'Ms. Revathy S.',
  'Dr. R. Senthil',
  'Mr. Gopinath R.',
  'Ms. Sangeetha V.',
  'Dr. Lakshmi N.',
  'Mr. Vijay A.',
  'Ms. Priya Dharshini',
  'Dr. Vignesh S.',
  'Ms. Kalpana N.',
  'Dr. Revathi T.',
  'Mr. Dinesh Kumar',
  'Mr. Murali K.',
  'Dr. P. Ganesh',
  'Mr. Jagan R.',
  'Dr. K. Prakash',
  'Mr. Sathish B.',
  'Ms. Nazreen F.',
  'Dr. Farah M.',
  'Ms. Uma Maheswari',
  'Dr. Anitha J.',
  'Ms. Latha S.',
] as const;

// ───────────── The halls ─────────────
type Thing = string;
type HallSpec = {
  name: string;
  kind: 'AUDITORIUM' | 'SEMINAR' | 'LAB' | 'CONFERENCE' | 'CLASSROOM' | 'OTHER';
  capacity: number;
  building: string;
  floor: string;
  facilities: string[];
  dept?: string;
  bookableBy?: 'ALL' | 'DEPARTMENT';
  approval: 'INSTANT' | 'APPROVAL' | 'RULES';
  instantMaxSlots?: number;
  instantOwnDept?: boolean;
  advanceDays?: number;
  maxSlots?: number;
  /** INCHARGE / HOD / a person's name (chosen people) */
  steps?: string[];
  paused?: string;
  description: string;
  /** person (staff key or a faculty name) → what they look after */
  team: Array<[StaffKey | string, Thing[]]>;
  /** how busy: chance a slot starts a booking */
  busy: number;
  saturdays?: boolean;
};
const AV = ['PROJECTOR', 'MIC', 'SOUND', 'LIGHTS', 'RECORDING'];
const READY = ['CLEANING', 'CHAIRS', 'STAGE', 'WATER'];
const HALLS: HallSpec[] = [
  {
    name: 'Convention Centre',
    kind: 'AUDITORIUM',
    capacity: 800,
    building: 'Admin Block',
    floor: 'Ground floor',
    facilities: ['projector', 'mic', 'sound', 'ac', 'stage', 'podium', 'recording', 'video', 'wifi'],
    approval: 'APPROVAL',
    steps: ['INCHARGE', 'Dr. S. Raghavan'],
    description: 'The college’s main hall — 800 cushioned seats, a full stage with lights, a green room and live streaming.',
    team: [
      ['estate', ['INCHARGE']],
      ['electric', AV],
      ['ac', ['AC']],
      ['house', READY],
      ['security', ['SECURITY']],
    ],
    busy: 0.08,
    saturdays: true,
  },
  {
    name: 'Mini Auditorium',
    kind: 'AUDITORIUM',
    capacity: 250,
    building: 'Block A',
    floor: '1st floor',
    facilities: ['projector', 'mic', 'sound', 'ac', 'stage', 'podium', 'wifi'],
    approval: 'APPROVAL',
    steps: ['HOD', 'INCHARGE'],
    description: 'Tiered seating for 250 with a small stage — guest lectures, symposium sessions and association events.',
    team: [
      ['estate', ['INCHARGE']],
      ['electric', ['PROJECTOR', 'MIC', 'SOUND']],
      ['ac', ['AC']],
      ['house', ['CLEANING', 'WATER']],
      ['security', ['SECURITY']],
    ],
    busy: 0.16,
  },
  {
    name: 'Seminar Hall 1',
    kind: 'SEMINAR',
    capacity: 150,
    building: 'Block B',
    floor: '1st floor',
    facilities: ['projector', 'smartboard', 'mic', 'sound', 'ac', 'wifi'],
    approval: 'RULES',
    instantMaxSlots: 2,
    steps: ['INCHARGE'],
    description: 'Flat-floor seminar hall with a smart board — up to two slots book instantly, longer ones go to the in-charge.',
    team: [
      ['Ms. Swetha R.', ['INCHARGE']],
      ['electric', ['PROJECTOR', 'MIC', 'SOUND']],
      ['house', ['CLEANING', 'CHAIRS', 'WATER']],
    ],
    busy: 0.3,
  },
  {
    name: 'Seminar Hall 2',
    kind: 'SEMINAR',
    capacity: 120,
    building: 'Block B',
    floor: '2nd floor',
    facilities: ['projector', 'mic', 'sound', 'ac', 'wifi'],
    approval: 'INSTANT',
    description: 'Seminar hall for department events and guest talks.',
    team: [
      ['Mr. Vijay A.', ['INCHARGE']],
      ['electric', ['PROJECTOR', 'MIC']],
      ['house', ['CLEANING']],
    ],
    busy: 0.26,
  },
  {
    name: 'ECE Seminar Hall',
    kind: 'SEMINAR',
    capacity: 100,
    building: 'Block D',
    floor: '1st floor',
    dept: 'ECE',
    facilities: ['projector', 'mic', 'sound', 'wifi'],
    approval: 'RULES',
    instantOwnDept: true,
    steps: ['Dr. R. Senthil'],
    description: 'ECE’s own hall — instant for ECE staff, others need the HOD’s approval.',
    team: [
      ['Mr. Hari K.', ['INCHARGE', 'PROJECTOR', 'MIC', 'SOUND']],
      ['house', ['CLEANING']],
    ],
    busy: 0.22,
  },
  {
    name: 'MECH Seminar Hall',
    kind: 'SEMINAR',
    capacity: 90,
    building: 'Workshop Block',
    floor: 'Ground floor',
    dept: 'MECH',
    bookableBy: 'DEPARTMENT',
    facilities: ['projector', 'mic', 'wifi'],
    approval: 'INSTANT',
    description: 'Mechanical department only.',
    team: [
      ['Mr. Murali K.', ['INCHARGE', 'PROJECTOR', 'MIC']],
      ['house', ['CLEANING']],
    ],
    busy: 0.18,
  },
  {
    name: 'Board Room',
    kind: 'CONFERENCE',
    capacity: 20,
    building: 'Admin Block',
    floor: '1st floor',
    facilities: ['projector', 'ac', 'video', 'wifi'],
    approval: 'APPROVAL',
    steps: ['Dr. S. Raghavan'],
    description: 'Oval table for 20 with video calling — governing council, IQAC and interview panels. The Principal approves.',
    team: [
      ['estate', ['INCHARGE']],
      ['ac', ['AC']],
      ['house', ['CLEANING', 'WATER']],
    ],
    busy: 0.14,
  },
  {
    name: 'Conference Hall',
    kind: 'CONFERENCE',
    capacity: 40,
    building: 'Admin Block',
    floor: '2nd floor',
    facilities: ['projector', 'mic', 'ac', 'video', 'wifi'],
    approval: 'INSTANT',
    description: 'Meetings, reviews and online sessions for up to 40.',
    team: [
      ['estate', ['INCHARGE']],
      ['house', ['CLEANING', 'WATER']],
    ],
    busy: 0.24,
  },
  {
    name: 'MBA Board Room',
    kind: 'CONFERENCE',
    capacity: 30,
    building: 'MBA Block',
    floor: '1st floor',
    dept: 'MBA',
    facilities: ['projector', 'ac', 'wifi'],
    approval: 'APPROVAL',
    steps: ['Dr. Revathi T.'],
    description: 'Case discussions and recruiter meetings — the MBA HOD approves.',
    team: [
      ['Ms. Kalpana N.', ['INCHARGE']],
      ['house', ['CLEANING', 'WATER']],
    ],
    busy: 0.12,
  },
  {
    name: 'Computer Lab 1',
    kind: 'LAB',
    capacity: 70,
    building: 'Block C',
    floor: 'Ground floor',
    dept: 'CSE',
    facilities: ['projector', 'ac', 'wifi'],
    approval: 'RULES',
    instantMaxSlots: 3,
    steps: ['INCHARGE'],
    description: '70 systems (i7, 16 GB) — labs, online tests and coding contests.',
    team: [
      ['Ms. Swetha R.', ['INCHARGE']],
      ['ac', ['AC']],
      ['house', ['CLEANING']],
    ],
    busy: 0.42,
  },
  {
    name: 'Computer Lab 2',
    kind: 'LAB',
    capacity: 70,
    building: 'Block C',
    floor: 'Ground floor',
    dept: 'CSE',
    facilities: ['projector', 'ac', 'wifi'],
    approval: 'INSTANT',
    description: '70 systems — open to every department for tests and training.',
    team: [
      ['Mr. Jagan R.', ['INCHARGE']],
      ['ac', ['AC']],
      ['house', ['CLEANING']],
    ],
    busy: 0.36,
  },
  {
    name: 'AI & ML Lab',
    kind: 'LAB',
    capacity: 40,
    building: 'Block E',
    floor: '2nd floor',
    dept: 'AIDS',
    facilities: ['projector', 'ac', 'wifi'],
    approval: 'INSTANT',
    description: 'GPU workstations for AI & Data Science labs and projects.',
    team: [
      ['Mr. Sathish B.', ['INCHARGE', 'PROJECTOR']],
      ['ac', ['AC']],
    ],
    busy: 0.3,
  },
  {
    name: 'IoT Lab',
    kind: 'LAB',
    capacity: 36,
    building: 'Block D',
    floor: '2nd floor',
    dept: 'ECE',
    facilities: ['projector', 'wifi'],
    approval: 'INSTANT',
    paused: 'Equipment upgrade — back on 2 Nov',
    description: 'Sensor kits and Raspberry Pi benches.',
    team: [['Ms. Revathy S.', ['INCHARGE']]],
    busy: 0.2,
  },
  {
    name: 'Language Lab',
    kind: 'LAB',
    capacity: 45,
    building: 'Library Block',
    floor: '1st floor',
    facilities: ['projector', 'ac', 'wifi'],
    approval: 'INSTANT',
    description: 'Headsets and software for communication skills and soft-skills training.',
    team: [
      ['Ms. Nazreen F.', ['INCHARGE']],
      ['ac', ['AC']],
      ['house', ['CLEANING']],
    ],
    busy: 0.25,
  },
  {
    name: 'Drawing Hall',
    kind: 'CLASSROOM',
    capacity: 120,
    building: 'Block A',
    floor: '3rd floor',
    dept: 'CIVIL',
    facilities: ['projector'],
    approval: 'INSTANT',
    description: 'Drafting tables for engineering graphics and drawing exams.',
    team: [
      ['Ms. Uma Maheswari', ['INCHARGE']],
      ['house', ['CLEANING']],
    ],
    busy: 0.2,
  },
  {
    name: 'Smart Classroom 204',
    kind: 'CLASSROOM',
    capacity: 60,
    building: 'Block B',
    floor: '2nd floor',
    facilities: ['smartboard', 'projector', 'ac', 'wifi', 'recording'],
    approval: 'INSTANT',
    maxSlots: 3,
    description: 'Interactive board and lecture capture — up to 3 slots at a time.',
    team: [
      ['Mr. Gopinath R.', ['INCHARGE', 'RECORDING']],
      ['ac', ['AC']],
      ['house', ['CLEANING']],
    ],
    busy: 0.34,
  },
  {
    name: 'Exam Hall A',
    kind: 'CLASSROOM',
    capacity: 180,
    building: 'Block F',
    floor: 'Ground floor',
    facilities: ['mic'],
    approval: 'APPROVAL',
    steps: ['INCHARGE'],
    description: 'Spaced seating for 180 — internal assessments and university practicals.',
    team: [
      ['estate', ['INCHARGE']],
      ['house', ['CLEANING', 'CHAIRS', 'WATER']],
      ['security', ['SECURITY']],
    ],
    busy: 0.06,
  },
  {
    name: 'Library Reading Hall',
    kind: 'OTHER',
    capacity: 100,
    building: 'Library Block',
    floor: 'Ground floor',
    facilities: ['wifi', 'ac'],
    approval: 'RULES',
    instantMaxSlots: 1,
    steps: ['INCHARGE'],
    description: 'Quiet hall for book talks, reading circles and small seminars.',
    team: [
      ['Mr. Dinesh Kumar', ['INCHARGE']],
      ['ac', ['AC']],
      ['house', ['CLEANING']],
    ],
    busy: 0.12,
  },
  {
    name: 'Open Air Theatre',
    kind: 'OTHER',
    capacity: 600,
    building: 'Campus centre',
    floor: 'Open air',
    facilities: ['mic', 'sound', 'stage'],
    approval: 'APPROVAL',
    steps: ['HOD', 'INCHARGE', 'Dr. S. Raghavan'],
    advanceDays: 90,
    description: 'Open-air stage for cultural fests, NSS camps and evening programmes.',
    team: [
      ['estate', ['INCHARGE']],
      ['electric', ['SOUND', 'LIGHTS', 'MIC']],
      ['house', ['CLEANING', 'CHAIRS', 'STAGE', 'WATER']],
      ['security', ['SECURITY']],
    ],
    busy: 0.04,
    saturdays: true,
  },
  {
    name: 'Multipurpose Hall',
    kind: 'OTHER',
    capacity: 300,
    building: 'Sports Block',
    floor: 'Ground floor',
    facilities: ['mic', 'sound'],
    approval: 'APPROVAL',
    steps: ['INCHARGE'],
    paused: 'Floor polishing — back on 19 Oct',
    description: 'Indoor hall for yoga, sports day briefings and large exams.',
    team: [
      ['estate', ['INCHARGE']],
      ['house', ['CLEANING', 'CHAIRS']],
      ['security', ['SECURITY']],
    ],
    busy: 0.1,
  },
];

// ───────────── What people book them for ─────────────
const EVENTS: Record<string, string[]> = {
  AUDITORIUM: [
    'Guest lecture — Careers in semiconductor design',
    'Department association inauguration',
    'Alumni talk — Life at a product startup',
    'Orientation for first-year parents',
    'Symposium — paper presentations',
    'Women’s cell awareness programme',
    'Pre-placement talk — Infosys',
    'Pre-placement talk — Zoho',
    'IEEE student branch inauguration',
    'Cyber safety awareness — Coimbatore city police',
    'Rotaract club installation',
    'Faculty development programme — Outcome-based education',
  ],
  SEMINAR: [
    'Guest lecture — Cloud computing in practice',
    'Workshop — PCB design basics',
    'Seminar — EV battery technology',
    'Project review — final year, batch A',
    'Project review — final year, batch B',
    'Board of Studies meeting',
    'Webinar — Higher studies in Germany',
    'Technical quiz — prelims',
    'Workshop — Git and GitHub for beginners',
    'Industry talk — Testing at scale',
    'Paper presentation practice',
    'Hackathon briefing',
    'Research methodology session',
    'NPTEL local chapter meet',
  ],
  LAB: [
    'Data structures lab — II year A',
    'Python lab — I year B',
    'DBMS lab — II year B',
    'Online aptitude test — final year',
    'Coding contest — round 1',
    'Internal practical exam',
    'AWS certification training',
    'Machine learning lab — III year',
    'Networks lab — III year A',
    'Mock placement test — TCS NQT pattern',
    'Hands-on workshop — Arduino',
  ],
  CONFERENCE: [
    'IQAC meeting',
    'HODs meeting',
    'Interview panel — assistant professor',
    'NBA file review',
    'MoU signing — Bosch',
    'Placement committee meeting',
    'Exam cell meeting',
    'Parent meeting — attendance shortage',
    'Purchase committee meeting',
    'Recruiter meeting — Cognizant',
  ],
  CLASSROOM: [
    'Special class — Engineering mathematics',
    'Remedial class — Physics',
    'Aptitude training — batch 3',
    'Soft skills training',
    'Internal assessment — retest',
    'Lecture capture — Signals and systems',
  ],
  OTHER: ['Book talk — Tamil literature club', 'Yoga session — NSS', 'Reading circle', 'Sports day briefing', 'Cultural practice — dance team', 'Inter-department quiz'],
};
const NEEDS_BY_KIND: Record<string, string[]> = {
  AUDITORIUM: ['mic', 'sound', 'stage', 'lights', 'chairs', 'water', 'recording', 'projector', 'ac'],
  SEMINAR: ['projector', 'mic', 'sound', 'water', 'chairs'],
  LAB: ['ac', 'projector'],
  CONFERENCE: ['projector', 'water', 'ac'],
  CLASSROOM: ['projector', 'chairs', 'ac'],
  OTHER: ['mic', 'sound', 'chairs', 'water', 'stage'],
};

// ───────────── Seed ─────────────
async function seedIt() {
  if (existsSync(IDS_FILE)) throw new Error('Demo halls are already in — run "clean" first');
  const ids: Ids = { at: new Date().toISOString(), users: [], halls: [], bookings: [], closures: [], fieldOptions: [], hallNames: HALLS.map((h) => h.name) };
  const save = () => writeFileSync(IDS_FILE, JSON.stringify(ids, null, 2));
  save();

  const tz = await timezoneOf(COLLEGE);
  const now = localNow(tz);
  const slots = await prisma.hallSlot.findMany({ where: { collegeId: COLLEGE }, orderBy: { sortOrder: 'asc' } });
  if (slots.length < 5) throw new Error('The college has no hall slots');
  const depts = await prisma.department.findMany({ where: { collegeId: COLLEGE }, select: { id: true, code: true, name: true, hodId: true } });
  const deptOf = (code: string) => depts.find((d) => d.code === code && d.hodId) ?? depts.find((d) => d.code === code)!;
  const clash = await prisma.hall.findFirst({ where: { collegeId: COLLEGE, name: { in: HALLS.map((h) => h.name) } } });
  if (clash) throw new Error(`A hall named ${clash.name} is already there`);

  // Support staff for these halls (Hall support staff role, no sign-in invite).
  const role = await prisma.role.findFirst({ where: { collegeId: COLLEGE, key: 'hall_support' } });
  if (!role) throw new Error('No Hall support staff role — enable Hall booking first');
  const modules = await enabledModules(COLLEGE);
  const staff = new Map<string, string>();
  for (const s of STAFF) {
    if (await prisma.user.findFirst({ where: { OR: [{ email: s.email }, { collegeId: COLLEGE, employeeId: s.employeeId }] } })) throw new Error(`${s.name} (${s.email}) is already there`);
    const u = await prisma.user.create({
      data: {
        collegeId: COLLEGE,
        kind: 'STAFF',
        name: s.name,
        initial: s.initial,
        gender: s.gender,
        email: s.email,
        mobile: s.mobile,
        employeeId: s.employeeId,
        designation: s.designation,
        status: 'NOT_INVITED',
      },
    });
    await prisma.userRole.create({ data: { collegeId: COLLEGE, userId: u.id, roleId: role.id } });
    await prisma.moduleAccess.createMany({ data: modules.map((k) => ({ collegeId: COLLEGE, userId: u.id, moduleKey: k, enabled: true, source: 'role_default' })) });
    staff.set(s.key, u.id);
    ids.users.push(u.id);
  }
  save();

  const people = await prisma.user.findMany({
    where: { collegeId: COLLEGE, deletedAt: null, kind: { in: ['FACULTY', 'STAFF'] } },
    select: { id: true, name: true, mobile: true, departmentId: true, department: { select: { code: true } } },
  });
  const person = (name: string) => {
    const p = people.find((x) => x.name === name);
    if (!p) throw new Error(`Nobody called ${name}`);
    return p;
  };
  const who = (k: string) => staff.get(k) ?? person(k).id;
  const bookers = BOOKERS.map(person);
  const principal = person('Dr. S. Raghavan');
  const manager = person('Priya Raman');

  // Hall names join Settings → Dynamic fields → Hall names.
  for (const h of HALLS) {
    const hit = await prisma.fieldOption.findFirst({ where: { collegeId: COLLEGE, kind: 'hall_name', label: { equals: h.name, mode: 'insensitive' } } });
    if (hit) continue;
    const o = await prisma.fieldOption.create({ data: { collegeId: COLLEGE, kind: 'hall_name', label: h.name, sortOrder: 100 + ids.fieldOptions.length } });
    ids.fieldOptions.push(o.id);
  }
  save();

  // The halls, their teams and approval steps.
  type Made = { spec: HallSpec; id: string; departmentId: string | null; team: Array<{ role: string; user: { id: string } }> };
  const made: Made[] = [];
  for (const h of HALLS) {
    const dept = h.dept ? deptOf(h.dept) : null;
    const row = await prisma.hall.create({
      data: {
        collegeId: COLLEGE,
        name: h.name,
        kind: h.kind,
        building: h.building,
        floor: h.floor,
        capacity: h.capacity,
        facilities: h.facilities,
        description: h.description,
        departmentId: dept?.id ?? null,
        bookableBy: h.bookableBy ?? 'ALL',
        approval: h.approval,
        instantMaxSlots: h.instantMaxSlots ?? null,
        instantOwnDept: h.instantOwnDept ?? false,
        advanceDays: h.advanceDays ?? 60,
        maxSlots: h.maxSlots ?? null,
        active: !h.paused,
        pauseNote: h.paused ?? null,
        createdById: manager.id,
        createdAt: new Date(Date.now() - 40 * 86_400_000),
      },
    });
    ids.halls.push(row.id);
    const team = h.team.flatMap(([k, things]) => things.map((role) => ({ role, user: { id: who(k) } })));
    await prisma.hallTeamMember.createMany({ data: team.map((t) => ({ collegeId: COLLEGE, hallId: row.id, userId: t.user.id, role: t.role })) });
    if (h.steps?.length)
      await prisma.hallApprovalStep.createMany({
        data: h.steps.map((s, i) => ({
          collegeId: COLLEGE,
          hallId: row.id,
          level: i + 1,
          kind: s === 'INCHARGE' || s === 'HOD' ? s : 'PEOPLE',
          userIds: s === 'INCHARGE' || s === 'HOD' ? [] : [person(s).id],
        })),
      });
    made.push({ spec: h, id: row.id, departmentId: dept?.id ?? null, team });
  }
  save();

  // A closed day.
  const lib = made.find((m) => m.spec.name === 'Library Reading Hall')!;
  const closedOn = nextWeekday(now.date, 8);
  const closure = await prisma.hallClosure.create({
    data: { collegeId: COLLEGE, hallId: lib.id, fromDate: day(closedOn), toDate: day(closedOn), reason: 'Stock verification', createdById: manager.id },
  });
  ids.closures.push(closure.id);
  save();

  // ── Bookings ──
  const taken = new Map<string, boolean[]>(); // hall|date → slots taken
  const isTaken = (hallId: string, date: string) =>
    taken.get(`${hallId}|${date}`) ??
    (taken
      .set(
        `${hallId}|${date}`,
        slots.map(() => false),
      )
      .get(`${hallId}|${date}`) as boolean[]);
  const codes = new Set((await prisma.hallBooking.findMany({ where: { collegeId: COLLEGE }, select: { code: true } })).map((b) => b.code));
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const newCode = () => {
    for (;;) {
      const c = `HB-${Array.from({ length: 5 }, () => ALPHA[Math.floor(rnd() * ALPHA.length)]).join('')}`;
      if (!codes.has(c)) return (codes.add(c), c);
    }
  };
  const realTomorrow = new Set(['Ms. Kavya P.']); // has real bookings tomorrow — keep the reminder hers alone
  const tomorrow = addDays(now.date, 1);
  const startAt = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`);

  type Want = {
    m: Made;
    date: string;
    from: number;
    to: number;
    title?: string;
    by?: string;
    status?: 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REJECTED' | 'EXPIRED';
    /** a request waiting: which step it's at (0-based among steps not skipped) */
    atStep?: number;
    attendees?: number;
    needs?: string[];
    purpose?: string;
    note?: string;
  };

  async function book(w: Want) {
    const grid = isTaken(w.m.id, w.date);
    if (grid.slice(w.from, w.to + 1).some(Boolean)) return null;
    const booker = w.by
      ? person(w.by)
      : pick(bookers.filter((b) => !(w.date === tomorrow && realTomorrow.has(b.name)) && (w.m.spec.bookableBy !== 'DEPARTMENT' || b.departmentId === w.m.departmentId)));
    if (!booker) return null;
    const spec = w.m.spec;
    const count = w.to - w.from + 1;
    const past = w.date < now.date || (w.date === now.date && slots[w.from]!.startsAt <= now.time);
    const cap = spec.capacity;
    const attendees = w.attendees ?? Math.max(5, Math.round(cap * (0.35 + rnd() * 0.55)));
    const needs = w.needs ?? (chance(0.7) ? [...new Set(Array.from({ length: between(1, 3) }, () => pick(NEEDS_BY_KIND[spec.kind]!)))] : []).concat(chance(0.3) ? ['cleaning'] : []);
    const title = w.title ?? `${pick(EVENTS[spec.kind]!)}`;
    // How it's confirmed: the hall's rule for this booker, and its approval steps.
    const instantByRule =
      spec.approval === 'INSTANT' || (spec.approval === 'RULES' && ((!!spec.instantMaxSlots && count <= spec.instantMaxSlots) || (!!spec.instantOwnDept && booker.departmentId === w.m.departmentId)));
    const plan = instantByRule ? null : await planFor(COLLEGE, { id: w.m.id, team: w.m.team }, { id: booker.id, departmentId: booker.departmentId });
    const instant = instantByRule || !plan || plan.first === null;
    let status = w.status ?? 'CONFIRMED';
    if (instant && status === 'PENDING') status = 'CONFIRMED';
    const created = new Date(Math.min(Date.now() - 3600_000, startAt(w.date, slots[w.from]!.startsAt).getTime() - between(1, 9) * 86_400_000 - between(0, 8) * 3600_000));
    let steps: PlanStep[] | null = plan && !instant ? plan.steps.map((s) => ({ ...s })) : null;
    let approvalStep: number | null = null;
    let approverIds: string[] = [];
    const deciderIds: string[] = [];
    let decidedById: string | null = null;
    let decidedAt: Date | null = null;
    let decisionNote: string | null = null;
    if (steps) {
      const live = steps.map((s, i) => [s, i] as const).filter(([s]) => s.state === 'WAITING');
      const upto = status === 'PENDING' ? Math.min(w.atStep ?? 0, live.length - 1) : status === 'REJECTED' ? Math.min(w.atStep ?? 0, live.length - 1) : status === 'CONFIRMED' ? live.length : 0;
      let t = created.getTime();
      for (let k = 0; k < upto; k++) {
        const [s, i] = live[k]!;
        t += between(2, 20) * 3600_000;
        const byId = s.userIds[0]!;
        steps[i] = { ...s, state: 'APPROVED', by: s.names[0]!, byId, at: new Date(Math.min(t, Date.now() - 600_000)).toISOString(), note: null };
        deciderIds.push(byId);
        decidedById = byId;
        decidedAt = new Date(Math.min(t, Date.now() - 600_000));
      }
      if (status === 'PENDING') {
        const [s, i] = live[upto]!;
        approvalStep = i;
        approverIds = s.userIds;
        decidedById = null;
        decidedAt = null;
      } else if (status === 'REJECTED') {
        const [s, i] = live[upto]!;
        decisionNote = w.note ?? 'The hall is needed for the university practicals that day';
        steps[i] = { ...s, state: 'REJECTED', by: s.names[0]!, byId: s.userIds[0]!, at: new Date(created.getTime() + 20 * 3600_000).toISOString(), note: decisionNote };
        decidedById = s.userIds[0]!;
        decidedAt = new Date(created.getTime() + 20 * 3600_000);
        deciderIds.push(decidedById);
      }
    }
    const b = await prisma.hallBooking.create({
      data: {
        collegeId: COLLEGE,
        hallId: w.m.id,
        code: newCode(),
        date: day(w.date),
        startsAt: slots[w.from]!.startsAt,
        endsAt: slots[w.to]!.endsAt,
        slotCount: count,
        title,
        purpose:
          w.purpose ??
          (chance(0.45)
            ? pick(['For II and III year students', 'Open to all departments', 'External guests attending', 'Parents invited', 'Faculty only', 'Final-year students', 'Chief guest from industry'])
            : null),
        attendees: Math.min(attendees, cap),
        needs,
        notes: chance(0.2) ? pick(['Please keep the podium mic ready', 'Guests arrive 15 minutes early', 'Need the hall unlocked by 8:45 AM', 'Arrange a table for the registration desk']) : null,
        contactName: chance(0.5) ? booker.name : null,
        contactPhone: chance(0.5) ? (booker.mobile ?? `+91 98${between(100, 999)} ${between(10000, 99999)}`) : null,
        bookedById: booker.id,
        status,
        instant: instant && status === 'CONFIRMED',
        decidedById,
        decidedAt,
        decisionNote,
        cancelledById: status === 'CANCELLED' ? booker.id : null,
        cancelledAt: status === 'CANCELLED' ? new Date(created.getTime() + 30 * 3600_000) : null,
        cancelNote: status === 'CANCELLED' ? (w.note ?? 'The guest couldn’t make it — moved online') : null,
        remindedAt:
          status === 'CONFIRMED' && w.date <= tomorrow && (w.date < now.date || (w.date === tomorrow && now.time >= '17:00') || w.date === now.date) ? startAt(addDays(w.date, -1), '17:00') : null,
        approvalPlan: steps ? (steps as unknown as Prisma.InputJsonValue) : undefined,
        approvalStep,
        approverIds,
        deciderIds,
        createdAt: created,
      },
    });
    ids.bookings.push(b.id);
    if (status === 'CONFIRMED' || status === 'PENDING' || status === 'EXPIRED') for (let i = w.from; i <= w.to; i++) grid[i] = true;
    // Getting it ready: finished ones are ready (and cleaned up); today's next ones partly.
    if (status === 'CONFIRMED' && (past || w.date === now.date || (w.date === tomorrow && chance(0.3)))) {
      const things = new Set(['CLEANING', 'INCHARGE', ...needs.map((n) => n.toUpperCase())]);
      for (const t of w.m.team) {
        if (t.role === 'INCHARGE' || t.role === 'OTHER' || t.role === 'SECURITY' || !things.has(t.role)) continue;
        if (!past && chance(0.5)) continue;
        const readyAt = new Date(startAt(w.date, slots[w.from]!.startsAt).getTime() - between(30, 90) * 60_000);
        if (readyAt.getTime() > Date.now()) continue;
        await prisma.hallDuty.upsert({
          where: { bookingId_role: { bookingId: b.id, role: t.role } },
          create: {
            collegeId: COLLEGE,
            bookingId: b.id,
            role: t.role,
            readyAt,
            readyById: t.user.id,
            ...(past && ['CLEANING', 'AC'].includes(t.role) ? { doneAt: new Date(startAt(w.date, slots[w.to]!.endsAt).getTime() + 20 * 60_000), doneById: t.user.id } : {}),
          },
          update: {},
        });
      }
    }
    return b;
  }

  const days = Array.from({ length: 26 }, (_, i) => addDays(now.date, i - 11));
  const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const H = (name: string) => made.find((m) => m.spec.name === name)!;
  const all = slots.length - 1;
  const d = (n: number) => nextWeekday(now.date, n);

  // Whole days booked out — one event all day, or back-to-back bookings.
  await book({
    m: H('Convention Centre'),
    date: tomorrow,
    from: 0,
    to: all,
    title: 'TECHNOVA 2026 — national technical symposium',
    by: 'Dr. Vignesh S.',
    attendees: 720,
    needs: ['mic', 'sound', 'stage', 'lights', 'recording', 'projector', 'chairs', 'water', 'cleaning'],
    purpose: 'Paper presentations, project expo and the valedictory — 14 colleges',
  });
  await book({
    m: H('Convention Centre'),
    date: d(8),
    from: 0,
    to: all,
    title: 'Campus drive — TCS (pre-placement talk and aptitude briefing)',
    by: 'Karthik V.',
    attendees: 640,
    needs: ['mic', 'sound', 'projector', 'chairs', 'water'],
    purpose: 'Final-year students of all departments',
  });
  await book({ m: H('Convention Centre'), date: d(-3), from: 0, to: all, title: 'Graduation day rehearsal', by: 'Dr. Revathi T.', attendees: 600, needs: ['mic', 'sound', 'stage', 'chairs'] });
  await book({
    m: H('Mini Auditorium'),
    date: d(4),
    from: 0,
    to: all,
    title: 'IEEE workshop — Embedded systems (day 1)',
    by: 'Dr. R. Senthil',
    attendees: 220,
    needs: ['projector', 'mic', 'sound', 'water'],
  });
  await book({
    m: H('Mini Auditorium'),
    date: d(5),
    from: 0,
    to: all,
    title: 'IEEE workshop — Embedded systems (day 2)',
    by: 'Dr. R. Senthil',
    attendees: 220,
    needs: ['projector', 'mic', 'sound', 'water'],
  });
  for (const [from, to, title, by] of [
    [0, 1, 'Guest lecture — Cloud computing in practice', 'Ms. Swetha R.'],
    [2, 3, 'Board of Studies meeting', 'Dr. Meena Krishnan'],
    [4, 4, 'Webinar — Higher studies in Germany', 'Ms. Priya Dharshini'],
    [5, 6, 'Hackathon briefing', 'Mr. Gopinath R.'],
  ] as const)
    await book({ m: H('Seminar Hall 1'), date: d(2), from, to, title, by });
  for (const [from, to, title] of [
    [0, 1, 'Data structures lab — II year A'],
    [2, 3, 'Python lab — I year B'],
    [4, 6, 'Online aptitude test — final year'],
  ] as const)
    await book({ m: H('Computer Lab 1'), date: now.date, from, to, title, by: 'Ms. Swetha R.' });
  for (const n of [9, 10, 11])
    await book({ m: H('Exam Hall A'), date: d(n), from: 0, to: all, title: `Internal assessment III — day ${n - 8}`, by: 'Mr. Ramesh K.', attendees: 176, needs: ['chairs', 'water', 'cleaning'] });

  // Waiting for approval, at different steps.
  await book({
    m: H('Mini Auditorium'),
    date: d(3),
    from: 4,
    to: 6,
    title: 'CSE association — Codestorm finals',
    by: 'Ms. Kavya P.',
    status: 'PENDING',
    atStep: 0,
    needs: ['projector', 'mic', 'sound'],
    purpose: 'Prize distribution by the Principal',
  });
  await book({
    m: H('Mini Auditorium'),
    date: d(6),
    from: 0,
    to: 2,
    title: 'Guest lecture — Generative AI for engineers',
    by: 'Ms. Swetha R.',
    status: 'PENDING',
    atStep: 0,
    needs: ['projector', 'mic'],
  });
  await book({ m: H('Mini Auditorium'), date: d(7), from: 2, to: 3, title: 'ECE association — Circuit debugging contest', by: 'Mr. Hari K.', status: 'PENDING', atStep: 1, needs: ['projector'] });
  await book({
    m: H('Convention Centre'),
    date: d(6),
    from: 4,
    to: 6,
    title: 'Rotaract club installation',
    by: 'Ms. Sangeetha V.',
    status: 'PENDING',
    atStep: 0,
    needs: ['mic', 'sound', 'stage', 'chairs'],
  });
  await book({ m: H('Convention Centre'), date: d(12), from: 0, to: 3, title: 'Pre-placement talk — Zoho', by: 'Anand M.', status: 'PENDING', atStep: 1, needs: ['mic', 'sound', 'projector'] });
  await book({
    m: H('Open Air Theatre'),
    date: nextSaturday(now.date, 1),
    from: 4,
    to: all,
    title: 'Kalai Vizha — inter-department cultural fest',
    by: 'Dr. Lakshmi N.',
    status: 'PENDING',
    atStep: 1,
    attendees: 560,
    needs: ['mic', 'sound', 'lights', 'stage', 'chairs', 'water', 'cleaning'],
    purpose: 'Dance, music and drama — all departments',
  });
  await book({
    m: H('Board Room'),
    date: d(3),
    from: 2,
    to: 3,
    title: 'Interview panel — assistant professor (EEE)',
    by: 'Dr. Lakshmi N.',
    status: 'PENDING',
    atStep: 0,
    needs: ['water', 'projector'],
  });
  await book({ m: H('MBA Board Room'), date: d(2), from: 4, to: 5, title: 'Recruiter meeting — Cognizant', by: 'Ms. Kalpana N.', status: 'PENDING', atStep: 0, needs: ['projector', 'water'] });
  await book({ m: H('ECE Seminar Hall'), date: d(4), from: 0, to: 1, title: 'Workshop — PCB design basics', by: 'Mr. Gopinath R.', status: 'PENDING', atStep: 0, needs: ['projector', 'mic'] });
  await book({ m: H('Exam Hall A'), date: d(7), from: 4, to: 6, title: 'University practical — Engineering graphics', by: 'Ms. Uma Maheswari', status: 'PENDING', atStep: 0 });
  await book({
    m: H('Seminar Hall 1'),
    date: d(5),
    from: 0,
    to: 3,
    title: 'Faculty development programme — Outcome-based education',
    by: 'Dr. K. Prakash',
    status: 'PENDING',
    atStep: 0,
    needs: ['projector', 'mic', 'water'],
  });

  // How some went before: turned down, cancelled, lapsed.
  await book({
    m: H('Board Room'),
    date: d(-4),
    from: 4,
    to: 5,
    title: 'Purchase committee meeting',
    by: 'Ms. Latha S.',
    status: 'REJECTED',
    atStep: 0,
    note: 'The governing council meets here that afternoon — please use the Conference Hall',
  });
  await book({
    m: H('Mini Auditorium'),
    date: d(-2),
    from: 0,
    to: 1,
    title: 'Alumni talk — Life at a product startup',
    by: 'Mr. Vijay A.',
    status: 'CANCELLED',
    note: 'The speaker’s flight was cancelled — moved online',
  });
  await book({ m: H('Convention Centre'), date: d(-5), from: 4, to: 5, title: 'Orientation for first-year parents', by: 'Dr. Farah M.', status: 'EXPIRED', atStep: 0 });

  // Everything else: ordinary days.
  for (const date of days) {
    const wd = dow(date);
    if (wd === 0) continue;
    for (const m of made) {
      if (wd === 6 && !m.spec.saturdays && !chance(0.15)) continue;
      if (m.spec.paused && date >= now.date) continue;
      if (m.spec.name === 'Library Reading Hall' && date === closedOn) continue;
      for (let i = 0; i < slots.length; i++) {
        if (!chance(m.spec.busy * (wd === 6 ? 0.5 : 1))) continue;
        const len = m.spec.kind === 'LAB' || m.spec.kind === 'CLASSROOM' ? between(1, 2) : between(1, 3);
        const to = Math.min(i + len - 1, slots.length - 1, m.spec.maxSlots ? i + m.spec.maxSlots - 1 : 99);
        const future = date > now.date || (date === now.date && slots[i]!.startsAt > now.time);
        const status = !future && chance(0.06) ? 'CANCELLED' : future && chance(0.12) ? 'PENDING' : 'CONFIRMED';
        const b = await book({ m, date, from: i, to, status, atStep: between(0, 1) });
        if (b) i = to;
      }
    }
  }

  // An emergency ask to move: one of Seminar Hall 1's whole-day bookings is asked for.
  const target = await prisma.hallBooking.findFirst({
    where: { id: { in: ids.bookings }, hallId: H('Seminar Hall 1').id, date: day(d(2)), startsAt: slots[4]!.startsAt },
    include: { bookedBy: true },
  });
  if (target) {
    const asker = person('Dr. Lakshmi N.');
    const ask = await prisma.hallBooking.create({
      data: {
        collegeId: COLLEGE,
        hallId: target.hallId,
        code: newCode(),
        date: target.date,
        startsAt: target.startsAt,
        endsAt: target.endsAt,
        slotCount: target.slotCount,
        title: 'Emergency Board of Studies — EEE',
        purpose: 'The university nominee can come only at this time',
        attendees: 18,
        needs: ['projector', 'water'],
        bookedById: asker.id,
        status: 'ASKING',
        instant: true,
        askedBookingId: target.id,
        askReason: 'The university nominee is free only at 2 PM that day and every other hall with a projector is booked. Could you move the webinar to 4 PM? It’s free then in Seminar Hall 2.',
        createdAt: new Date(Date.now() - 2 * 3600_000),
      },
    });
    ids.bookings.push(ask.id);
  }
  save();

  const counts = await prisma.hallBooking.groupBy({ by: ['status'], where: { id: { in: ids.bookings } }, _count: { _all: true } });
  console.log(`Demo halls: ${ids.halls.length} halls, ${ids.users.length} support staff, ${ids.bookings.length} bookings`, Object.fromEntries(counts.map((c) => [c.status, c._count._all])));
  console.log(`Kept every id in ${IDS_FILE}`);
  void principal;
}

// ───────────── Clean ─────────────
async function cleanIt() {
  if (!existsSync(IDS_FILE)) throw new Error('Nothing to clean — no scripts/demo-halls.ids.json');
  const ids = JSON.parse(readFileSync(IDS_FILE, 'utf8')) as Ids;
  // Hall notices about these halls (team notices, reminders, requests) — every one names the hall.
  const names = ids.hallNames;
  const notices = await prisma.notification.findMany({
    where: { collegeId: COLLEGE, moduleKey: 'hall', OR: names.flatMap((n) => [{ title: { contains: `${n} ` } }, { body: { contains: `${n} ` } }]) },
    select: { id: true },
  });
  const byLink = await prisma.notification.findMany({ where: { collegeId: COLLEGE, OR: ids.bookings.map((id) => ({ href: { contains: id } })) }, select: { id: true } });
  const n = await prisma.notification.deleteMany({ where: { id: { in: [...new Set([...notices, ...byLink].map((x) => x.id))] } } });
  const audits = await prisma.auditLog.deleteMany({ where: { collegeId: COLLEGE, entityId: { in: [...ids.halls, ...ids.bookings, ...ids.users] } } });
  const b = await prisma.hallBooking.deleteMany({ where: { OR: [{ id: { in: ids.bookings } }, { hallId: { in: ids.halls } }] } });
  const c = await prisma.hallClosure.deleteMany({ where: { id: { in: ids.closures } } });
  const h = await prisma.hall.deleteMany({ where: { id: { in: ids.halls } } });
  const o = await prisma.fieldOption.deleteMany({ where: { id: { in: ids.fieldOptions } } });
  const t = await prisma.hallTeamMember.deleteMany({ where: { userId: { in: ids.users } } });
  const s = await prisma.hallApprovalStep.findMany({ where: { collegeId: COLLEGE }, select: { id: true, userIds: true } });
  for (const x of s.filter((x) => x.userIds.some((u) => ids.users.includes(u))))
    await prisma.hallApprovalStep.update({ where: { id: x.id }, data: { userIds: x.userIds.filter((u) => !ids.users.includes(u)) } });
  const u = await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
  unlinkSync(IDS_FILE);
  console.log(
    `Removed: ${h.count} halls, ${b.count} bookings, ${c.count} closed days, ${u.count} support staff (${t.count} team rows elsewhere), ${o.count} hall names, ${n.count} notices, ${audits.count} audit rows`,
  );
}

// ───────────── Dates ─────────────
function day(iso: string) {
  return new Date(`${iso}T00:00:00Z`);
}
/** The n-th weekday (Mon–Fri) from `from` (n < 0 = before). */
function nextWeekday(from: string, n: number) {
  let d = from;
  let k = 0;
  const step = n < 0 ? -1 : 1;
  while (k < Math.abs(n)) {
    d = addDays(d, step);
    const w = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (w !== 0 && w !== 6) k++;
  }
  return d;
}
function nextSaturday(from: string, which: number) {
  let d = from;
  let k = 0;
  while (k < which) {
    d = addDays(d, 1);
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 6) k++;
  }
  return d;
}

const cmd = process.argv[2];
(cmd === 'seed' ? seedIt() : cmd === 'clean' ? cleanIt() : Promise.reject(new Error('Use: seed | clean')))
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e instanceof Error ? e.message : e);
    await prisma.$disconnect();
    process.exit(1);
  });
