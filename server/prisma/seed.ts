/* eslint-disable no-console */
/**
 * Seed — reproduces the prototype's sample data.
 *  - Platform: Kalvi team + 47 colleges (named ones from the prototype + realistic fillers)
 *  - Meridian College of Engineering (MCE): full structure, ~125 people, placement season 2026–27
 *  - One Placement Hub drive (Acme Software) with 120 candidates, approvals and round results — seed-drive.ts
 * Wipes existing data first — so it refuses to run on a database that already has data unless SEED_WIPE=1
 * (to add only the Acme test drive to an existing database, use `npm run db:seed:drive`, which never deletes).
 * Refuses to run in production unless SEED_FORCE=1.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { PrismaClient, type ParticipationStatus, type NotInterestedReason, type ResponseSource, type Prisma, type PricingModel, type AccountStatus, type Gender } from '@prisma/client';
import { loadModules, registry } from '../src/core/modules/registry.js';
import { syncPermissionCatalog, provisionSystemRoles, roleTemplates, permissionIds, grantRows } from '../src/core/permissions/engine.js';
import { syncModuleCatalog } from '../src/core/modules/catalog.js';
import { forTenant } from '../src/db/prisma.js';
import { quote, prorate, estimateQuantity } from '../src/core/billing.js';
import { deriveBatch, batchPosition } from '../src/lib/batch.js';
import { hashToken, newToken } from '../src/lib/crypto.js';
import { env } from '../src/config/env.js';
import { seedAcmeDrive } from './seed-drive.js';

const prisma = new PrismaClient();

if (env.isProd && process.env.SEED_FORCE !== '1') {
  console.error('Refusing to seed in production (set SEED_FORCE=1 to override).');
  process.exit(1);
}

/** Demo-only password for seeded accounts that can sign in (never used in production). */
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'Kalvi@2026';

// ───────────────────────────── helpers ─────────────────────────────
const IST = '+05:30';
const d = (s: string) => new Date(s.length <= 10 ? `${s}T12:00:00${IST}` : `${s}${IST}`);
let seed = 20261001;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const NOW = d(env.DEMO_NOW ? env.DEMO_NOW.slice(0, 19) : '2026-10-01T12:30:00');
const daysAgo = (n: number, hour = 10) => new Date(NOW.getTime() - n * 86_400_000 + (hour - 12) * 3_600_000);

const PLATFORM_COLORS = ['#1F3B6E', '#5B2A86', '#0F5257', '#7A3E00', '#2E4A2E', '#7B2D26', '#264653', '#3D405B'];

// ───────────────────────────── wipe ─────────────────────────────
async function wipe() {
  console.log('• wiping existing data');
  await prisma.job.deleteMany();
  await prisma.emailMessage.deleteMany();
  await prisma.actionToken.deleteMany();
  await prisma.verification.deleteMany();
  // Clear self-references so cascades don't trip.
  await prisma.department.updateMany({ data: { hodId: null } });
  await prisma.section.updateMany({ data: { advisorId: null } });
  await prisma.college.deleteMany();
  await prisma.user.deleteMany();
}

// ───────────────────────────── platform ─────────────────────────────
type Mod = 'placement' | 'lms' | 'leave' | 'events' | 'hall' | 'hostel';
const LETTER: Record<string, Mod> = { P: 'placement', L: 'lms', V: 'leave', E: 'events', H: 'hall', O: 'hostel' };

type CollegeSeed = {
  code: string;
  slug?: string;
  name: string;
  shortName: string;
  city: string;
  type: string;
  stage: Prisma.CollegeCreateInput['stage'];
  stageDaysAgo: number;
  mods: string; // letters
  students: number;
  renewsOn?: string;
  startsOn?: string;
  liveSince?: string;
  admin?: { name: string; email: string; status: AccountStatus };
  setupDone: number;
  owner: string;
  discount?: number;
  po?: string | null;
  previousFactor?: number;
  enrolledPct?: number;
  priced?: boolean;
  trials?: Partial<Record<Mod, string>>;
};

const NAMED: CollegeSeed[] = [
  { code: 'MCE', slug: 'meridian', name: 'Meridian College of Engineering', shortName: 'Meridian College', city: 'Coimbatore', type: 'Engineering', stage: 'SETTING_UP', stageDaysAgo: 4, mods: 'PL', students: 4128, startsOn: '2026-10-01', renewsOn: '2027-09-30', setupDone: 5, owner: 'Divya S.', discount: 10, po: 'MCE/PO/2026/118' },
  { code: 'PSREC', name: 'PSR Engineering College', shortName: 'PSR Engineering', city: 'Sivakasi', type: 'Engineering', stage: 'LIVE', stageDaysAgo: 450, mods: 'PLVE', students: 5640, startsOn: '2025-10-20', renewsOn: '2026-10-19', liveSince: '2025-07-14', admin: { name: 'K. Murugan', email: 'murugan.k@psrec.ac.in', status: 'ACTIVE' }, setupDone: 8, owner: 'Divya S.', discount: 10, po: null, previousFactor: 0.93, enrolledPct: 0.91 },
  { code: 'ACAS', name: 'Annai College of Arts & Science', shortName: 'Annai College', city: 'Kumbakonam', type: 'Arts & Science', stage: 'LIVE', stageDaysAgo: 200, mods: 'PVO', students: 2880, startsOn: '2026-04-01', renewsOn: '2027-03-31', liveSince: '2026-03-12', admin: { name: 'S. Fathima', email: 'fathima.s@annaicollege.ac.in', status: 'ACTIVE' }, setupDone: 8, owner: 'Divya S.', discount: 10, po: 'ACAS/2026/14', enrolledPct: 0.96 },
  { code: 'SVASC', name: 'Sri Venkata Arts & Science College', shortName: 'Sri Venkata', city: 'Tirupur', type: 'Arts & Science', stage: 'SETTING_UP', stageDaysAgo: 9, mods: 'PE', students: 1960, startsOn: '2026-07-01', renewsOn: '2027-06-30', admin: { name: 'R. Kavitha', email: 'kavitha.r@svasc.ac.in', status: 'ACTIVE' }, setupDone: 4, owner: 'Karan J.', discount: 10, po: 'SVASC/PO/77' },
  { code: 'NPC', name: 'Nilgiri Polytechnic College', shortName: 'Nilgiri Polytechnic', city: 'Ooty', type: 'Polytechnic', stage: 'INVITE_EXPIRED', stageDaysAgo: 16, mods: 'PV', students: 1120, startsOn: '2026-09-15', renewsOn: '2027-09-14', admin: { name: 'J. Thomas', email: 'thomas.j@nilgiripoly.ac.in', status: 'INVITED' }, setupDone: 0, owner: 'Karan J.', discount: 10, po: null },
  { code: 'HIT', name: 'Hosur Institute of Technology', shortName: 'Hosur Institute', city: 'Hosur', type: 'Engineering', stage: 'LIVE', stageDaysAgo: 600, mods: 'PLVEHO', students: 6210, startsOn: '2026-01-01', renewsOn: '2026-12-31', liveSince: '2025-02-03', admin: { name: 'A. Prasad', email: 'prasad.a@hit.ac.in', status: 'ACTIVE' }, setupDone: 8, owner: 'Divya S.', discount: 10, po: 'HIT/2026/PO-221', previousFactor: 0.9, enrolledPct: 0.88, trials: { hostel: '2026-10-09' } },
  { code: 'HIP', name: 'Hosur Institute — Pharmacy', shortName: 'Hosur Pharmacy', city: 'Hosur', type: 'Pharmacy', stage: 'READY', stageDaysAgo: 1, mods: 'LO', students: 940, startsOn: '2026-09-20', renewsOn: '2027-09-19', admin: { name: 'M. Selvi', email: 'selvi.m@hip.ac.in', status: 'ACTIVE' }, setupDone: 7, owner: 'Divya S.', discount: 10, po: 'HIP/PO/12' },
  { code: 'KUSM', name: 'Kaveri University — Management', shortName: 'Kaveri Management', city: 'Salem', type: 'Management', stage: 'DRAFT', stageDaysAgo: 21, mods: 'PL', students: 860, setupDone: 0, owner: 'Karan J.', priced: false },
  { code: 'VIA', name: 'Vellore Institute of Arts', shortName: 'Vellore Arts', city: 'Vellore', type: 'Arts & Science', stage: 'LIVE', stageDaysAgo: 380, mods: 'PLV', students: 3020, startsOn: '2025-11-03', renewsOn: '2026-11-02', liveSince: '2025-09-01', admin: { name: 'P. George', email: 'george.p@via.ac.in', status: 'ACTIVE' }, setupDone: 8, owner: 'Karan J.', discount: 10, po: 'VIA/26/031', previousFactor: 0.95, enrolledPct: 0.9 },
  { code: 'KPC', name: 'Kongu Polytechnic College', shortName: 'Kongu Polytechnic', city: 'Erode', type: 'Polytechnic', stage: 'LIVE', stageDaysAgo: 320, mods: 'PV', students: 2350, startsOn: '2025-12-01', renewsOn: '2026-11-30', liveSince: '2025-11-20', admin: { name: 'N. Saravanan', email: 'saravanan.n@kongupoly.ac.in', status: 'ACTIVE' }, setupDone: 8, owner: 'Divya S.', discount: 10, po: 'KPC/PO/2025/9', previousFactor: 0.97, enrolledPct: 0.87 },
  { code: 'TCC', name: 'Thanjavur College of Commerce', shortName: 'Thanjavur Commerce', city: 'Thanjavur', type: 'Commerce', stage: 'INVITED', stageDaysAgo: 2, mods: 'L', students: 1400, startsOn: '2026-09-29', renewsOn: '2027-09-28', admin: { name: 'T. Ilango', email: 'ilango.t@tcc.ac.in', status: 'INVITED' }, setupDone: 0, owner: 'Karan J.', discount: 10, po: null },
];

const FILLER_PLACES = ['Madurai', 'Tiruchirappalli', 'Tirunelveli', 'Salem', 'Erode', 'Karur', 'Namakkal', 'Dindigul', 'Theni', 'Pollachi', 'Kanchipuram', 'Chengalpattu', 'Villupuram', 'Cuddalore', 'Nagercoil', 'Thoothukudi', 'Virudhunagar', 'Sivaganga', 'Pudukkottai', 'Ramanathapuram', 'Krishnagiri', 'Dharmapuri', 'Tiruppur', 'Udumalpet', 'Mettupalayam', 'Gobichettipalayam', 'Rajapalayam', 'Kovilpatti', 'Ariyalur', 'Perambalur', 'Mayiladuthurai', 'Nagapattinam', 'Ranipet', 'Arakkonam', 'Tiruvannamalai', 'Vaniyambadi'];
const FILLER_KIND = [
  ['College of Engineering', 'Engineering', 'Engineering'],
  ['Arts & Science College', 'Arts & Science', 'Arts & Science'],
  ['Institute of Technology', 'Engineering', 'Institute'],
  ['Polytechnic College', 'Polytechnic', 'Polytechnic'],
  ['College for Women', 'Arts & Science', 'Women’s College'],
  ['College of Pharmacy', 'Pharmacy', 'Pharmacy'],
] as const;
const ADMIN_NAMES = ['V. Ramesh', 'G. Lakshmi', 'S. Anand', 'M. Revathi', 'K. Senthil', 'R. Bhuvana', 'P. Mohan', 'T. Saranya', 'A. Rajesh', 'D. Kalaiselvi', 'N. Prakash', 'L. Meenakshi'];

function fillerColleges(): CollegeSeed[] {
  const out: CollegeSeed[] = [];
  const total = 36; // 33 live + 3 suspended → 47 colleges
  for (let i = 0; i < total; i++) {
    const place = FILLER_PLACES[i]!;
    const kind = FILLER_KIND[i % FILLER_KIND.length]!;
    const code = (place.replace(/[^A-Z]/g, '') + place.slice(1, 3).toUpperCase() + kind[2].slice(0, 2).toUpperCase() + i).slice(0, 7);
    const suspended = i >= 33;
    const students = int(900, 4200);
    const modsPool = ['PL', 'PLV', 'P', 'PV', 'LV', 'PLE', 'PLVH', 'PO', 'PLO', 'L', 'PE'];
    const startMonth = int(1, 12);
    const startYear = startMonth > 9 ? 2025 : 2026;
    const startsOn = `${startYear}-${String(startMonth).padStart(2, '0')}-01`;
    const renewYear = startYear + 1 <= 2026 && startMonth <= 12 ? 2027 : startYear + 1;
    const renewsOn = `${renewYear}-${String(startMonth).padStart(2, '0')}-${startMonth === 2 ? '28' : '28'}`;
    const adminName = ADMIN_NAMES[i % ADMIN_NAMES.length]!;
    out.push({
      code,
      name: `${place} ${kind[0]}`,
      shortName: place,
      city: place,
      type: kind[1],
      stage: suspended ? 'SUSPENDED' : 'LIVE',
      stageDaysAgo: int(60, 700),
      mods: pick(modsPool),
      students,
      startsOn,
      renewsOn,
      liveSince: i < 3 ? `2026-0${7 + i}-15` : `${int(2023, 2025)}-${String(int(1, 12)).padStart(2, '0')}-10`,
      admin: { name: adminName, email: `admin.${code.toLowerCase()}@college${i}.ac.in`, status: 'ACTIVE' },
      setupDone: 8,
      owner: pick(['Divya S.', 'Karan J.', 'Meera L.']),
      discount: pick([0, 5, 10, 10, 12]),
      po: rnd() > 0.2 ? `PO/${2026}/${int(10, 999)}` : null,
      previousFactor: i >= 3 && rnd() > 0.15 ? 0.86 + rnd() * 0.16 : undefined,
      enrolledPct: 0.72 + rnd() * 0.2,
    });
  }
  return out;
}

async function seedPlatformTeam() {
  const hash = await hashPassword(SEED_PASSWORD);
  const team = [
    { name: 'Arun Kumar', email: 'arun.kumar@kalvi.app', title: 'Platform owner' },
    { name: 'Divya S.', email: 'divya.s@kalvi.app', title: 'Customer success' },
    { name: 'Karan J.', email: 'karan.j@kalvi.app', title: 'Onboarding' },
  ];
  for (const t of team) {
    const u = await prisma.user.create({
      data: { name: t.name, email: t.email, emailVerified: true, isPlatformAdmin: true, platformTitle: t.title, status: 'ACTIVE', activatedAt: daysAgo(400), lastActiveAt: daysAgo(0) },
    });
    await prisma.account.create({ data: { id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: hash } });
  }
  return prisma.user.findUniqueOrThrow({ where: { email: 'arun.kumar@kalvi.app' } });
}

async function seedCollege(c: CollegeSeed, colorIdx: number) {
  const college = await prisma.college.create({
    data: {
      code: c.code,
      slug: c.slug ?? c.code.toLowerCase(),
      name: c.name,
      shortName: c.shortName,
      city: c.city,
      state: 'Tamil Nadu',
      type: c.type,
      brandColor: c.code === 'MCE' ? '#1F3B6E' : PLATFORM_COLORS[colorIdx % PLATFORM_COLORS.length]!,
      emailDomain: c.code === 'MCE' ? 'meridian.edu.in' : c.admin ? c.admin.email.split('@')[1]! : null,
      affiliation: c.type === 'Engineering' ? 'Anna University' : null,
      stage: c.stage,
      stageChangedAt: daysAgo(c.stageDaysAgo),
      studentsLicensed: c.students,
      accountOwner: c.owner,
      activatedAt: c.stage === 'DRAFT' ? null : daysAgo(Math.max(c.stageDaysAgo, 1) + 3),
      liveAt: c.liveSince ? d(c.liveSince) : null,
      setupDone: c.setupDone,
      enrolledStudents: Math.round(c.students * (c.enrolledPct ?? 0)),
      activeUsers7d: c.stage === 'LIVE' ? Math.round(c.students * (c.enrolledPct ?? 0.85) * (0.82 + rnd() * 0.06) * 1.07) : 0,
      createdAt: daysAgo(c.stageDaysAgo + 10),
    },
  });

  const db = forTenant(college.id);
  const modules = c.mods.split('').map((l) => LETTER[l]!).filter(Boolean);

  if (c.stage === 'DRAFT') {
    // Drafts live in the composer until activation — no roles, no subscription yet.
    await prisma.college.update({
      where: { id: college.id },
      data: {
        affiliation: 'Periyar University',
        draft: {
          admin: { name: '', title: '', email: '', backup: null },
          modules: registry.modules().map((m) => ({ key: m.key, on: modules.includes(m.key as Mod), pricingModel: m.pricing.model, unitPrice: m.pricing.unitPrice })),
          commercials: { cycle: 'ANNUAL', trialDays: 30, startsOn: '2026-11-01', termMonths: 12, discountPct: 10, poNumber: '' },
          savedAt: daysAgo(21).toISOString(),
        },
      },
    });
    return { college, sub: null };
  }

  await provisionSystemRoles(db, college.id);

  // Subscription + items
  const lines = modules.map((k) => {
    const m = registry.must(k);
    return { moduleKey: k, pricingModel: m.pricing.model as PricingModel, unitPrice: m.pricing.unitPrice, quantity: estimateQuantity(m.pricing.model, c.students) };
  });
  const discountPct = c.discount ?? 10;
  const q = quote({ platformFee: 50000, lines, discountPct, gstPct: 18, cycle: 'ANNUAL' });
  const priced = c.priced !== false;
  const status: 'EXPIRED' | 'ACTIVE' | 'TRIAL' = c.stage === 'SUSPENDED' ? 'EXPIRED' : c.stage === 'LIVE' ? 'ACTIVE' : 'TRIAL';
  const startsOn = c.startsOn ? d(c.startsOn) : NOW;
  const sub = await prisma.subscription.create({
    data: {
      collegeId: college.id,
      status,
      billingCycle: 'ANNUAL',
      studentCount: c.students,
      platformFee: 50000,
      discountPct,
      gstPct: 18,
      startsOn,
      renewsOn: c.renewsOn ? d(c.renewsOn) : new Date(startsOn.getTime() + 364 * 86_400_000),
      trialEndsOn: status === 'TRIAL' ? new Date(startsOn.getTime() + 30 * 86_400_000) : null,
      poNumber: c.po ?? null,
      previousAcv: c.previousFactor ? Math.round(q.total * c.previousFactor) : null,
      notes: priced ? null : 'Pricing not approved',
      createdAt: daysAgo(c.stageDaysAgo + 10),
    },
  });
  await prisma.subscriptionItem.createMany({
    data: lines.map((l) => ({
      collegeId: college.id,
      subscriptionId: sub.id,
      moduleKey: l.moduleKey,
      status: status === 'TRIAL' || c.trials?.[l.moduleKey as Mod] ? 'TRIAL' : status === 'ACTIVE' ? 'ACTIVE' : 'CANCELLED',
      pricingModel: l.pricingModel,
      unitPrice: priced ? l.unitPrice : 0,
      quantity: l.quantity,
      trialEndsOn: c.trials?.[l.moduleKey as Mod] ? d(c.trials[l.moduleKey as Mod]!) : status === 'TRIAL' ? new Date(startsOn.getTime() + 30 * 86_400_000) : null,
      enabledAt: startsOn,
    })),
  });

  if (c.admin) {
    const adminRole = await prisma.role.findFirstOrThrow({ where: { collegeId: college.id, key: 'college_admin' } });
    const admin = await prisma.user.create({
      data: {
        collegeId: college.id,
        name: c.admin.name,
        email: c.admin.email,
        kind: 'STAFF',
        designation: 'College Admin',
        status: c.admin.status,
        emailVerified: c.admin.status === 'ACTIVE',
        invitedAt: daysAgo(c.stageDaysAgo + 2),
        activatedAt: c.admin.status === 'ACTIVE' ? daysAgo(c.stageDaysAgo) : null,
        lastActiveAt: c.admin.status === 'ACTIVE' ? daysAgo(int(0, 3)) : null,
      },
    });
    await prisma.userRole.create({ data: { collegeId: college.id, userId: admin.id, roleId: adminRole.id } });
    if (c.admin.status === 'INVITED') {
      // Expired (NPC) or live (TCC) admin invite — token value is unknown; resend from the console.
      await prisma.actionToken.create({
        data: { collegeId: college.id, userId: admin.id, purpose: 'COLLEGE_ADMIN_INVITE', tokenHash: hashToken(newToken()), expiresAt: c.stage === 'INVITE_EXPIRED' ? daysAgo(2) : daysAgo(-12), createdAt: daysAgo(c.stageDaysAgo) },
      });
    }
  }
  return { college, sub };
}

// ───────────────────────────── Meridian ─────────────────────────────
type DeptDef = { code: string; name: string; sections: number; strength: number; hod: string; hodGender: Gender };
const STRUCTURE: Array<{ code: string; name: string; short: string; years: number; level: string; depts: DeptDef[] }> = [
  {
    code: 'BE', name: 'Bachelor of Engineering', short: 'B.E.', years: 4, level: 'UG',
    depts: [
      { code: 'CSE', name: 'Computer Science & Engineering', sections: 3, strength: 80, hod: 'Dr. Meena Krishnan', hodGender: 'FEMALE' },
      { code: 'ECE', name: 'Electronics & Communication', sections: 2, strength: 78, hod: 'Dr. R. Senthil', hodGender: 'MALE' },
      { code: 'EEE', name: 'Electrical & Electronics', sections: 1, strength: 72, hod: 'Dr. Lakshmi N.', hodGender: 'FEMALE' },
      { code: 'MECH', name: 'Mechanical Engineering', sections: 2, strength: 76, hod: 'Dr. P. Ganesh', hodGender: 'MALE' },
      { code: 'CIVIL', name: 'Civil Engineering', sections: 1, strength: 60, hod: 'Dr. Anitha J.', hodGender: 'FEMALE' },
    ],
  },
  {
    code: 'BTECH', name: 'Bachelor of Technology', short: 'B.Tech', years: 4, level: 'UG',
    depts: [
      { code: 'IT', name: 'Information Technology', sections: 2, strength: 80, hod: 'Dr. Vignesh S.', hodGender: 'MALE' },
      { code: 'AIDS', name: 'AI & Data Science', sections: 2, strength: 80, hod: 'Dr. Farah M.', hodGender: 'FEMALE' },
    ],
  },
  { code: 'IMT', name: 'Integrated M.Tech', short: 'Integrated M.Tech', years: 5, level: 'Integrated', depts: [{ code: 'SWS', name: 'Software Systems', sections: 1, strength: 60, hod: 'Dr. K. Prakash', hodGender: 'MALE' }] },
  { code: 'MBA', name: 'Master of Business Administration', short: 'MBA', years: 2, level: 'PG', depts: [{ code: 'MBA', name: 'Management Studies', sections: 1, strength: 60, hod: 'Dr. Revathi T.', hodGender: 'FEMALE' }] },
];
const ROLL_CODE: Record<string, string> = { CSE: 'CS', ECE: 'EC', EEE: 'EE', MECH: 'ME', CIVIL: 'CV', IT: 'IT', AIDS: 'AD', SWS: 'SW', MBA: 'MB' };

const COURSE_POOL: Record<string, string[][]> = {
  CSE: [
    ['Engineering Mathematics I', 'Engineering Physics', 'Problem Solving in C', 'Communicative English', 'Engineering Graphics', 'Physics Lab'],
    ['Engineering Mathematics II', 'Engineering Chemistry', 'Python Programming', 'Basic Electrical Engineering', 'Environmental Science', 'Python Lab'],
    ['Discrete Mathematics', 'Data Structures', 'Digital Principles', 'Object Oriented Programming', 'Computer Organization', 'Data Structures Lab'],
    ['Probability & Statistics', 'Design & Analysis of Algorithms', 'Database Management Systems', 'Operating Systems', 'Theory of Computation', 'DBMS Lab'],
    ['Compiler Design', 'Computer Networks', 'Software Engineering', 'Microprocessors', 'Web Technologies', 'Networks Lab', 'Professional Elective I'],
    ['Distributed Computing', 'Artificial Intelligence', 'Cryptography & Network Security', 'Mobile Computing', 'Open Elective I', 'AI Lab'],
    ['Cloud Computing', 'Machine Learning', 'Big Data Analytics', 'Professional Elective II', 'Project Phase I', 'ML Lab'],
    ['Professional Elective III', 'Open Elective II', 'Project Phase II'],
  ],
};
const GENERIC = ['Core Theory I', 'Core Theory II', 'Core Theory III', 'Elective', 'Laboratory'];

const F_NAMES = ['Aishwarya', 'Bhavana', 'Divya', 'Gayathri', 'Janani', 'Kaviya', 'Keerthana', 'Madhumitha', 'Monisha', 'Nithya', 'Pavithra', 'Ramya', 'Sandhiya', 'Sowmya', 'Vaishnavi', 'Yamini', 'Sneha', 'Pooja', 'Harshini', 'Abinaya', 'Dharshini', 'Shalini', 'Akshaya', 'Brindha'];
const M_NAMES = ['Ajay', 'Bharath', 'Dinesh', 'Ezhil', 'Gowtham', 'Hariharan', 'Jayasurya', 'Karthikeyan', 'Lokesh', 'Manoj', 'Naveen', 'Pradeep', 'Raghul', 'Santhosh', 'Sridhar', 'Tamilselvan', 'Vignesh', 'Yuvaraj', 'Arjun', 'Balaji', 'Dhanush', 'Kishore', 'Mukesh', 'Praveen'];
const INITIALS = 'ABCDEGHJKLMNPRSTV'.split('');

type StudentSeed = {
  roll: string;
  name: string;
  gender: Gender;
  dept: string;
  sec: string;
  admission: number;
  account: AccountStatus;
  email?: string;
  last?: string;
  part?: PartSeed;
};
type Step = { type: string; at: string; to?: ParticipationStatus; reason?: NotInterestedReason; note?: string; source?: ResponseSource; actor?: string };
type PartSeed = { status: ParticipationStatus; reason?: NotInterestedReason; note?: string; source?: ResponseSource; respondedAt?: string; steps: Step[]; invitation?: 'DELIVERED' | 'OPENED' | 'BOUNCED' | 'ANSWERED'; reminders?: number };

const INVITED_AT = '2026-09-01T12:00:00';
const inv = (extra: Step[] = []): Step[] => [{ type: 'invited', at: INVITED_AT, source: 'SYSTEM' }, ...extra];

const NAMED_STUDENTS: StudentSeed[] = [
  { roll: '23CS001', name: 'Aarthi S.', gender: 'FEMALE', dept: 'CSE', sec: 'A', admission: 2023, account: 'ACTIVE', last: '2h', part: { status: 'APPROVED', source: 'EMAIL_LINK', respondedAt: '2026-09-02T09:10:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-02T09:10:00', to: 'INTERESTED', source: 'EMAIL_LINK' }, { type: 'status_changed', at: '2026-09-06T17:20:00', to: 'REGISTERED', source: 'WEB_PORTAL' }, { type: 'status_changed', at: '2026-09-15T11:00:00', to: 'VERIFIED', source: 'WEB_PORTAL', actor: 'Dr. Meena Krishnan' }, { type: 'status_changed', at: '2026-09-24T15:30:00', to: 'APPROVED', source: 'WEB_PORTAL', actor: 'Karthik V.' }]) } },
  { roll: '23CS002', name: 'Abishek R.', gender: 'MALE', dept: 'CSE', sec: 'A', admission: 2023, account: 'ACTIVE', last: '5h', part: { status: 'REGISTERED', source: 'STUDENT_APP', respondedAt: '2026-09-03T08:40:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-03T08:40:00', to: 'INTERESTED', source: 'STUDENT_APP' }, { type: 'status_changed', at: '2026-09-10T19:05:00', to: 'REGISTERED', source: 'STUDENT_APP' }]) } },
  { roll: '23CS014', name: 'Deepika M.', gender: 'FEMALE', dept: 'CSE', sec: 'A', admission: 2023, account: 'INVITED', email: 'deepika.m23@meridian.edu.in', part: { status: 'NOT_DECIDED', invitation: 'DELIVERED', reminders: 2, steps: inv([{ type: 'reminded', at: '2026-09-04T12:00:00', note: 'Email and app', source: 'SYSTEM' }, { type: 'reminded', at: '2026-09-08T12:00:00', note: 'Email and app', source: 'SYSTEM' }]) } },
  { roll: '23CS027', name: 'Gokul K.', gender: 'MALE', dept: 'CSE', sec: 'B', admission: 2023, account: 'ACTIVE', last: '1d', part: { status: 'NOT_INTERESTED', reason: 'GOVT_EXAM', source: 'STUDENT_APP', respondedAt: '2026-09-04T18:30:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-04T18:30:00', to: 'NOT_INTERESTED', reason: 'GOVT_EXAM', source: 'STUDENT_APP' }]) } },
  { roll: '23CS031', name: 'Harini P.', gender: 'FEMALE', dept: 'CSE', sec: 'B', admission: 2023, account: 'ACTIVE', last: 'Now', part: { status: 'VERIFIED', source: 'EMAIL_LINK', respondedAt: '2026-09-02T10:15:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-02T10:15:00', to: 'INTERESTED', source: 'EMAIL_LINK' }, { type: 'status_changed', at: '2026-09-09T16:00:00', to: 'REGISTERED', source: 'WEB_PORTAL' }, { type: 'status_changed', at: '2026-09-18T11:30:00', to: 'VERIFIED', source: 'WEB_PORTAL', actor: 'Dr. Meena Krishnan' }]) } },
  { roll: '23CS048', name: 'Jeevan T.', gender: 'MALE', dept: 'CSE', sec: 'B', admission: 2023, account: 'BOUNCED', email: 'jeevan.t048@meridian-mail.invalid', part: { status: 'NOT_DECIDED', invitation: 'BOUNCED', steps: inv([{ type: 'bounced', at: '2026-09-01T12:01:00', note: 'Mailbox does not exist', source: 'SYSTEM' }, { type: 'reminded', at: '2026-09-03T12:00:00', note: 'In-app reminder', source: 'SYSTEM' }]) } },
  { roll: '23CS052', name: 'Kavin Raj', gender: 'MALE', dept: 'CSE', sec: 'C', admission: 2023, account: 'ACTIVE', last: '3h', part: { status: 'INTERESTED', source: 'STUDENT_APP', respondedAt: '2026-09-02T20:10:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-02T20:10:00', to: 'INTERESTED', source: 'STUDENT_APP' }]) } },
  { roll: '23CS066', name: 'Lakshana V.', gender: 'FEMALE', dept: 'CSE', sec: 'C', admission: 2023, account: 'ACTIVE', last: '1d', part: { status: 'APPROVED', source: 'EMAIL_LINK', respondedAt: '2026-09-01T15:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-01T15:00:00', to: 'INTERESTED', source: 'EMAIL_LINK' }, { type: 'status_changed', at: '2026-09-05T12:00:00', to: 'REGISTERED', source: 'WEB_PORTAL' }, { type: 'status_changed', at: '2026-09-12T10:00:00', to: 'VERIFIED', source: 'WEB_PORTAL', actor: 'Dr. Meena Krishnan' }, { type: 'status_changed', at: '2026-09-20T14:00:00', to: 'APPROVED', source: 'WEB_PORTAL', actor: 'Karthik V.' }]) } },
  { roll: '23CS071', name: 'Mohammed Faizal', gender: 'MALE', dept: 'CSE', sec: 'C', admission: 2023, account: 'NOT_INVITED', part: { status: 'NOT_DECIDED', invitation: 'OPENED', reminders: 2, steps: inv([{ type: 'opened', at: '2026-09-02T08:30:00', note: 'No response yet', source: 'EMAIL_LINK' }, { type: 'reminded', at: '2026-09-04T12:00:00', source: 'SYSTEM' }, { type: 'reminded', at: '2026-09-08T12:00:00', source: 'SYSTEM' }]) } },
  { roll: '23CS079', name: 'Nandhini G.', gender: 'FEMALE', dept: 'CSE', sec: 'C', admission: 2023, account: 'ACTIVE', last: '20m', part: { status: 'REGISTERED', source: 'EMAIL_LINK', respondedAt: '2026-09-02T11:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-02T11:00:00', to: 'INTERESTED', source: 'EMAIL_LINK' }, { type: 'status_changed', at: '2026-09-14T18:00:00', to: 'REGISTERED', source: 'STUDENT_APP' }]) } },
  { roll: '23AD033', name: 'Arun K.', gender: 'MALE', dept: 'AIDS', sec: 'B', admission: 2023, account: 'ACTIVE', last: '4h', part: { status: 'REGISTERED', source: 'STUDENT_APP', respondedAt: '2026-09-22T19:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-05T09:00:00', to: 'NOT_INTERESTED', reason: 'HIGHER_STUDIES', source: 'EMAIL_LINK' }, { type: 'status_changed', at: '2026-09-22T19:00:00', to: 'INTERESTED', source: 'STUDENT_APP', note: 'Changed preference in app' }, { type: 'status_changed', at: '2026-09-23T13:00:00', to: 'REGISTERED', source: 'STUDENT_APP', note: 'Resume and marks submitted' }]) } },
  { roll: '23IT061', name: 'Nivetha L.', gender: 'FEMALE', dept: 'IT', sec: 'B', admission: 2023, account: 'ACTIVE', last: '2d', part: { status: 'NOT_INTERESTED', reason: 'ALREADY_EMPLOYED', source: 'STAFF_ON_BEHALF', respondedAt: '2026-09-10T11:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-10T11:00:00', to: 'NOT_INTERESTED', reason: 'ALREADY_EMPLOYED', source: 'STAFF_ON_BEHALF', actor: 'Karthik V.', note: 'Internship converted to a full-time offer' }]) } },
  { roll: '23ME018', name: 'Anjali S.', gender: 'FEMALE', dept: 'MECH', sec: 'A', admission: 2023, account: 'ACTIVE', last: '6h', part: { status: 'NOT_INTERESTED', reason: 'ENTREPRENEURSHIP', source: 'EMAIL_LINK', respondedAt: '2026-09-06T10:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-06T10:00:00', to: 'NOT_INTERESTED', reason: 'ENTREPRENEURSHIP', source: 'EMAIL_LINK' }]) } },
  { roll: '23EE009', name: 'Vishnu R.', gender: 'MALE', dept: 'EEE', sec: 'A', admission: 2023, account: 'ACTIVE', last: '1d', part: { status: 'NOT_INTERESTED', reason: 'GOING_ABROAD', source: 'WEB_PORTAL', respondedAt: '2026-09-08T16:20:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-08T16:20:00', to: 'NOT_INTERESTED', reason: 'GOING_ABROAD', source: 'WEB_PORTAL' }]) } },
  { roll: '23CV021', name: 'Priyanka D.', gender: 'FEMALE', dept: 'CIVIL', sec: 'A', admission: 2023, account: 'BOUNCED', email: 'priyanka.d021@meridian-mail.invalid', part: { status: 'NOT_DECIDED', invitation: 'BOUNCED', steps: [{ type: 'invited', at: INVITED_AT, source: 'SYSTEM', note: 'Email bounced' }, { type: 'bounced', at: '2026-09-01T12:01:00', source: 'SYSTEM' }, { type: 'reminded', at: '2026-09-03T12:00:00', note: 'Reminder in app · not opened', source: 'SYSTEM' }] } },
  { roll: '23IT044', name: 'Rohit V.', gender: 'MALE', dept: 'IT', sec: 'A', admission: 2023, account: 'ACTIVE', last: '3h', part: { status: 'APPROVED', source: 'EMAIL_LINK', respondedAt: '2026-09-02T09:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-02T09:00:00', to: 'INTERESTED', source: 'EMAIL_LINK' }, { type: 'status_changed', at: '2026-09-05T12:00:00', to: 'REGISTERED', source: 'WEB_PORTAL' }, { type: 'status_changed', at: '2026-09-12T12:00:00', to: 'VERIFIED', source: 'WEB_PORTAL', actor: 'Dr. Vignesh S.' }, { type: 'status_changed', at: '2026-09-24T12:00:00', to: 'APPROVED', source: 'WEB_PORTAL', actor: 'Karthik V.' }]) } },
  { roll: '23ME045', name: 'Sanjay T.', gender: 'MALE', dept: 'MECH', sec: 'B', admission: 2023, account: 'ACTIVE', last: '1d', part: { status: 'NOT_INTERESTED', reason: 'PERSONAL', source: 'STUDENT_APP', respondedAt: '2026-09-12T21:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-12T21:00:00', to: 'NOT_INTERESTED', reason: 'PERSONAL', source: 'STUDENT_APP' }]) } },
  { roll: '23EC077', name: 'Rahul S.', gender: 'MALE', dept: 'ECE', sec: 'A', admission: 2023, account: 'ACTIVE', last: '5h', part: { status: 'NOT_INTERESTED', reason: 'OTHER', note: 'Preparing for defence services entry', source: 'EMAIL_LINK', respondedAt: '2026-09-09T10:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-09T10:00:00', to: 'NOT_INTERESTED', reason: 'OTHER', note: 'Preparing for defence services entry', source: 'EMAIL_LINK' }]) } },
  { roll: '23EC102', name: 'Swathi N.', gender: 'FEMALE', dept: 'ECE', sec: 'B', admission: 2023, account: 'ACTIVE', last: '2h', part: { status: 'VERIFIED', source: 'EMAIL_LINK', respondedAt: '2026-09-03T10:00:00', invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: '2026-09-03T10:00:00', to: 'INTERESTED', source: 'EMAIL_LINK' }, { type: 'status_changed', at: '2026-09-10T12:00:00', to: 'REGISTERED', source: 'WEB_PORTAL' }, { type: 'status_changed', at: '2026-09-22T12:00:00', to: 'VERIFIED', source: 'WEB_PORTAL', actor: 'Dr. R. Senthil' }]) } },
];

const REASONS: NotInterestedReason[] = ['HIGHER_STUDIES', 'GOVT_EXAM', 'GOING_ABROAD', 'HIGHER_STUDIES', 'ENTREPRENEURSHIP', 'PERSONAL', 'ALREADY_EMPLOYED', 'HIGHER_STUDIES', 'GOVT_EXAM'];
const SOURCES: ResponseSource[] = ['EMAIL_LINK', 'EMAIL_LINK', 'STUDENT_APP', 'WEB_PORTAL', 'EMAIL_LINK', 'STUDENT_APP'];

function generatedPart(i: number, hod: string): PartSeed {
  const slot = i % 25;
  const src = SOURCES[i % SOURCES.length]!;
  const day = 1 + (i % 9);
  const at = (dd: number, h = 11) => `2026-09-${String(dd).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00`;
  const interested: Step = { type: 'status_changed', at: at(day + 1, 10), to: 'INTERESTED', source: src };
  if (slot < 12)
    return { status: 'APPROVED', source: src, respondedAt: at(day + 1, 10), invitation: 'ANSWERED', steps: inv([interested, { type: 'status_changed', at: at(day + 5), to: 'REGISTERED', source: 'WEB_PORTAL' }, { type: 'status_changed', at: at(day + 12), to: 'VERIFIED', source: 'WEB_PORTAL', actor: hod }, { type: 'status_changed', at: at(Math.min(day + 18, 29)), to: 'APPROVED', source: 'WEB_PORTAL', actor: 'Karthik V.' }]) };
  if (slot < 14)
    return { status: 'VERIFIED', source: src, respondedAt: at(day + 1, 10), invitation: 'ANSWERED', steps: inv([interested, { type: 'status_changed', at: at(day + 6), to: 'REGISTERED', source: 'WEB_PORTAL' }, { type: 'status_changed', at: at(day + 14), to: 'VERIFIED', source: 'WEB_PORTAL', actor: hod }]) };
  if (slot < 16) return { status: 'REGISTERED', source: src, respondedAt: at(day + 1, 10), invitation: 'ANSWERED', steps: inv([interested, { type: 'status_changed', at: at(day + 8), to: 'REGISTERED', source: 'STUDENT_APP' }]) };
  if (slot < 18) return { status: 'INTERESTED', source: src, respondedAt: at(day + 1, 10), invitation: 'ANSWERED', steps: inv([interested]) };
  if (slot < 22) {
    const reason = REASONS[i % REASONS.length]!;
    return { status: 'NOT_INTERESTED', reason, source: src, respondedAt: at(day + 2, 18), invitation: 'ANSWERED', steps: inv([{ type: 'status_changed', at: at(day + 2, 18), to: 'NOT_INTERESTED', reason, source: src }]) };
  }
  return { status: 'NOT_DECIDED', invitation: slot === 22 ? 'OPENED' : 'DELIVERED', reminders: 2, steps: inv([{ type: 'reminded', at: '2026-09-04T12:00:00', source: 'SYSTEM' }, { type: 'reminded', at: '2026-09-08T12:00:00', source: 'SYSTEM' }]) };
}

function generatedStudents(): StudentSeed[] {
  const plan: Array<[string, number, number]> = [
    ['CSE', 2023, 14], ['ECE', 2023, 8], ['EEE', 2023, 5], ['MECH', 2023, 7], ['CIVIL', 2023, 4], ['IT', 2023, 8], ['AIDS', 2023, 8],
    ['CSE', 2024, 4], ['CSE', 2025, 3], ['CSE', 2026, 3], ['ECE', 2024, 2], ['IT', 2025, 2], ['AIDS', 2026, 2], ['SWS', 2022, 3], ['MBA', 2025, 3],
  ];
  const used = new Set(NAMED_STUDENTS.map((s) => s.roll));
  const out: StudentSeed[] = [];
  let g = 0;
  for (const [dept, year, n] of plan) {
    const def = STRUCTURE.flatMap((x) => x.depts).find((x) => x.code === dept)!;
    for (let k = 0; k < n; k++) {
      const female = rnd() > 0.5;
      const first = female ? pick(F_NAMES) : pick(M_NAMES);
      const name = `${first} ${pick(INITIALS)}.`;
      let seq = 0;
      let roll = '';
      do {
        seq = int(3, 118);
        roll = `${String(year).slice(2)}${ROLL_CODE[dept]}${String(seq).padStart(3, '0')}`;
      } while (used.has(roll));
      used.add(roll);
      const sec = String.fromCharCode(65 + (k % def.sections));
      const account: AccountStatus = g % 13 === 5 ? 'INVITED' : g % 17 === 3 ? 'NOT_INVITED' : g % 29 === 7 ? 'BOUNCED' : 'ACTIVE';
      out.push({ roll, name, gender: female ? 'FEMALE' : 'MALE', dept, sec, admission: year, account, last: account === 'ACTIVE' ? pick(['10m', '1h', '3h', '6h', '1d', '2d', '4d']) : undefined });
      g++;
    }
  }
  return out;
}

function lastToDate(last?: string): Date | null {
  if (!last) return null;
  if (last === 'Now') return NOW;
  const n = parseInt(last, 10);
  if (last.endsWith('m')) return new Date(NOW.getTime() - n * 60_000);
  if (last.endsWith('h')) return new Date(NOW.getTime() - n * 3_600_000);
  return new Date(NOW.getTime() - n * 86_400_000);
}

async function seedMeridian(collegeId: string) {
  const db = forTenant(collegeId);
  console.log('• Meridian: structure');
  const deptIds = new Map<string, { id: string; degreeId: string; years: number; sections: number }>();
  const batchIds = new Map<string, string>(); // `${degreeCode}:${year}`
  const sectionIds = new Map<string, string>(); // `${dept}:${year}:${letter}`

  for (const [di, deg] of STRUCTURE.entries()) {
    const degree = await db.degree.create({ data: { collegeId, code: deg.code, name: deg.name, shortName: deg.short, durationYears: deg.years, level: deg.level, sortOrder: di } });
    await db.semester.createMany({ data: Array.from({ length: deg.years * 2 }, (_, i) => ({ collegeId, degreeId: degree.id, number: i + 1, term: i % 2 === 0 ? 'ODD' : 'EVEN' })) });
    for (let y = 2026 - deg.years + 1; y <= 2026; y++) {
      const b = deriveBatch(y, deg.years);
      const pos = batchPosition(y, deg.years, 2026, 10);
      const batch = await db.batch.create({ data: { collegeId, degreeId: degree.id, admissionYear: b.admissionYear, endYear: b.endYear, label: b.label, status: pos.status, createdAt: d(`${y}-06-15`) } });
      batchIds.set(`${deg.code}:${y}`, batch.id);
    }
    for (const [ti, dep] of deg.depts.entries()) {
      const dept = await db.department.create({ data: { collegeId, degreeId: degree.id, code: dep.code, name: dep.name, sortOrder: ti } });
      deptIds.set(dep.code, { id: dept.id, degreeId: degree.id, years: deg.years, sections: dep.sections });
      for (let y = 2026 - deg.years + 1; y <= 2026; y++) {
        await db.departmentBatch.create({ data: { collegeId, departmentId: dept.id, batchId: batchIds.get(`${deg.code}:${y}`)! } });
        for (let s = 0; s < dep.sections; s++) {
          const letter = String.fromCharCode(65 + s);
          const sec = await db.section.create({ data: { collegeId, departmentId: dept.id, batchId: batchIds.get(`${deg.code}:${y}`)!, semester: batchPosition(y, deg.years, 2026, 10).semester || 1, name: letter, capacity: dep.strength } });
          sectionIds.set(`${dep.code}:${y}:${letter}`, sec.id);
        }
      }
      // Courses
      const pool = COURSE_POOL[dep.code];
      const courses: Prisma.CourseCreateManyInput[] = [];
      for (let sem = 1; sem <= deg.years * 2; sem++) {
        const names = pool?.[sem - 1] ?? GENERIC.slice(0, sem === deg.years * 2 ? 3 : 5).map((n) => `${dep.code} ${n}`);
        names.forEach((n, i) =>
          courses.push({ collegeId, departmentId: dept.id, semesterNumber: sem, code: `${ROLL_CODE[dep.code]}${sem}${String(i + 1).padStart(2, '0')}`, name: n, credits: /Lab|Project/.test(n) ? 2 : 3, kind: /Lab/.test(n) ? 'LAB' : 'THEORY', regulation: '2021' }),
        );
      }
      await db.course.createMany({ data: courses });
    }
  }

  console.log('• Meridian: people');
  const roles = new Map((await db.role.findMany({ select: { id: true, key: true } })).map((r) => [r.key, r.id]));
  // Custom role: Placement Coordinator (from the Placement Officer template)
  const pcTemplate = roleTemplates().get('placement_coordinator')!;
  const pc = await db.role.create({ data: { collegeId, key: 'placement_coordinator', name: pcTemplate.name, description: pcTemplate.description, group: 'Placement', isSystem: false, templateKey: 'placement_officer', scope: 'DEPARTMENT', moduleKey: 'placement' } });
  const ids = await permissionIds();
  const { perms, levels } = grantRows(ids, pcTemplate.grants, null);
  await db.rolePermission.createMany({ data: perms.map((p) => ({ collegeId, roleId: pc.id, permissionId: p.permissionId, custom: false })) });
  await db.roleModuleLevel.createMany({ data: levels.map((l) => ({ collegeId, roleId: pc.id, moduleKey: l.moduleKey, level: l.level, custom: l.custom })) });
  roles.set('placement_coordinator', pc.id);

  // "1 customisation by Priya Raman" — Placement Officer can't approve offers.
  const poRole = roles.get('placement_officer')!;
  const offerApprove = ids.get('placement.offers.approve')!;
  await db.rolePermission.deleteMany({ where: { roleId: poRole, permissionId: offerApprove } });
  await db.roleModuleLevel.updateMany({ where: { roleId: poRole, moduleKey: 'placement' }, data: { custom: true } });
  // (audit row for this customisation is written once Priya exists — see below)

  const hash = await hashPassword(SEED_PASSWORD);
  const userIdByName = new Map<string, string>();
  const allUserIds: string[] = [];

  async function addStaff(p: { name: string; email: string; gender: Gender; kind: 'FACULTY' | 'STAFF'; designation: string; dept?: string; roles: string[]; employeeId: string; login?: boolean; last?: string }) {
    const dep = p.dept ? deptIds.get(p.dept) : undefined;
    const u = await db.user.create({
      data: {
        collegeId,
        name: p.name,
        email: p.email,
        emailVerified: true,
        kind: p.kind,
        status: 'ACTIVE',
        designation: p.designation,
        employeeId: p.employeeId,
        gender: p.gender,
        mobile: `+91 9${int(1000, 9999)} ${int(10000, 99999)}`,
        departmentId: dep?.id ?? null,
        degreeId: dep?.degreeId ?? null,
        invitedAt: daysAgo(6),
        activatedAt: daysAgo(5),
        lastActiveAt: lastToDate(p.last ?? pick(['1h', '3h', '1d'])),
        createdAt: daysAgo(6),
      },
    });
    await db.userRole.createMany({ data: p.roles.map((r) => ({ collegeId, userId: u.id, roleId: roles.get(r)!, departmentId: dep?.id ?? null })) });
    if (p.login) await prisma.account.create({ data: { id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: hash } });
    userIdByName.set(p.name, u.id);
    allUserIds.push(u.id);
    return u;
  }

  let emp = 100;
  const E = () => `MCE-F${++emp}`;
  await addStaff({ name: 'Priya Raman', email: 'priya.raman@meridian.edu.in', gender: 'FEMALE', kind: 'STAFF', designation: 'College Admin', roles: ['college_admin'], employeeId: 'MCE-A001', login: true, last: '10m' });
  await addStaff({ name: 'Suresh Babu', email: 'suresh.babu@meridian.edu.in', gender: 'MALE', kind: 'STAFF', designation: 'IT Administrator', roles: ['college_admin'], employeeId: 'MCE-A002', login: true });
  await addStaff({ name: 'Dr. S. Raghavan', email: 'principal@meridian.edu.in', gender: 'MALE', kind: 'FACULTY', designation: 'Principal', roles: ['principal'], employeeId: 'MCE-P001', login: true });
  await addStaff({ name: 'Karthik V.', email: 'karthik.v@meridian.edu.in', gender: 'MALE', kind: 'STAFF', designation: 'Placement Officer', roles: ['placement_officer'], employeeId: 'MCE-T001', login: true, last: '20m' });
  await addStaff({ name: 'Anand M.', email: 'anand.m@meridian.edu.in', gender: 'MALE', kind: 'STAFF', designation: 'Placement Officer', roles: ['placement_officer'], employeeId: 'MCE-T002' });
  for (const deg of STRUCTURE) {
    for (const dep of deg.depts) {
      const first = dep.hod.replace(/^Dr\.\s+/, '').replace(/^[A-Z]\.\s+/, '').split(' ')[0]!.toLowerCase();
      const u = await addStaff({ name: dep.hod, email: dep.code === 'CSE' ? 'meena.krishnan@meridian.edu.in' : `${first}.${dep.code.toLowerCase()}@meridian.edu.in`, gender: dep.hodGender, kind: 'FACULTY', designation: 'Professor & Head', dept: dep.code, roles: ['hod'], employeeId: E(), login: dep.code === 'CSE' });
      await db.department.update({ where: { id: deptIds.get(dep.code)!.id }, data: { hodId: u.id } });
    }
  }
  const FACULTY: Array<{ name: string; gender: Gender; dept: string; email?: string; pc?: boolean; login?: boolean }> = [
    { name: 'Ms. Kavya P.', gender: 'FEMALE', dept: 'CSE', email: 'kavya.p@meridian.edu.in', login: true },
    { name: 'Mr. Arvind M.', gender: 'MALE', dept: 'CSE', pc: true },
    { name: 'Dr. Nirmala D.', gender: 'FEMALE', dept: 'CSE' },
    { name: 'Ms. Swetha R.', gender: 'FEMALE', dept: 'CSE' },
    { name: 'Mr. Hari K.', gender: 'MALE', dept: 'ECE', pc: true },
    { name: 'Ms. Revathy S.', gender: 'FEMALE', dept: 'ECE' },
    { name: 'Mr. Gopinath R.', gender: 'MALE', dept: 'EEE', pc: true },
    { name: 'Ms. Sangeetha V.', gender: 'FEMALE', dept: 'EEE' },
    { name: 'Mr. Murali K.', gender: 'MALE', dept: 'MECH', pc: true },
    { name: 'Mr. Dinesh Kumar', gender: 'MALE', dept: 'MECH' },
    { name: 'Ms. Uma Maheswari', gender: 'FEMALE', dept: 'CIVIL', pc: true },
    { name: 'Mr. Vijay A.', gender: 'MALE', dept: 'IT', pc: true },
    { name: 'Ms. Priya Dharshini', gender: 'FEMALE', dept: 'IT' },
    { name: 'Ms. Nazreen F.', gender: 'FEMALE', dept: 'AIDS', pc: true },
    { name: 'Mr. Sathish B.', gender: 'MALE', dept: 'AIDS' },
    { name: 'Mr. Jagan R.', gender: 'MALE', dept: 'SWS', pc: true },
    { name: 'Ms. Kalpana N.', gender: 'FEMALE', dept: 'MBA', pc: true },
  ];
  for (const f of FACULTY) {
    const slug = f.name.replace(/^(Mr|Ms|Dr)\.\s+/, '').toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.');
    await addStaff({ name: f.name, email: f.email ?? `${slug}@meridian.edu.in`, gender: f.gender, kind: 'FACULTY', designation: 'Assistant Professor', dept: f.dept, roles: f.pc ? ['faculty', 'placement_coordinator'] : ['faculty'], employeeId: E(), login: f.login });
  }
  await addStaff({ name: 'Mr. Ramesh K.', email: 'ramesh.k@meridian.edu.in', gender: 'MALE', kind: 'STAFF', designation: 'Office Superintendent', roles: ['staff'], employeeId: 'MCE-S001' });
  await addStaff({ name: 'Ms. Latha S.', email: 'latha.s@meridian.edu.in', gender: 'FEMALE', kind: 'STAFF', designation: 'Accounts Officer', roles: ['staff'], employeeId: 'MCE-S002' });

  // Class advisors
  const adv: Array<[string, number, string, string]> = [
    ['CSE', 2023, 'A', 'Ms. Kavya P.'], ['CSE', 2023, 'B', 'Mr. Arvind M.'], ['CSE', 2023, 'C', 'Dr. Nirmala D.'],
    ['CSE', 2024, 'A', 'Ms. Swetha R.'], ['ECE', 2023, 'A', 'Mr. Hari K.'], ['ECE', 2023, 'B', 'Ms. Revathy S.'],
    ['IT', 2023, 'A', 'Mr. Vijay A.'], ['AIDS', 2023, 'A', 'Ms. Nazreen F.'], ['MECH', 2023, 'A', 'Mr. Murali K.'],
  ];
  for (const [dep, y, l, n] of adv) await db.section.update({ where: { id: sectionIds.get(`${dep}:${y}:${l}`)! }, data: { advisorId: userIdByName.get(n)! } });

  // Students
  const students = [...NAMED_STUDENTS, ...generatedStudents()];
  const studentRole = roles.get('student')!;
  const created: Array<{ id: string; s: StudentSeed }> = [];
  const usedEmails = new Set<string>();
  for (const s of students) {
    const dep = deptIds.get(s.dept)!;
    const deg = STRUCTURE.find((x) => x.depts.some((y) => y.code === s.dept))!;
    const first = s.name.split(' ')[0]!.toLowerCase();
    let email = s.email ?? `${first}.${s.roll.slice(-3)}@meridian.edu.in`;
    if (usedEmails.has(email)) email = `${first}.${s.roll.toLowerCase()}@meridian.edu.in`;
    usedEmails.add(email);
    const u = await db.user.create({
      data: {
        collegeId,
        name: s.name,
        initial: s.name.split(' ')[1]?.replace('.', '') ?? null,
        email,
        emailVerified: s.account === 'ACTIVE',
        kind: 'STUDENT',
        status: s.account,
        rollNumber: s.roll,
        gender: s.gender,
        mobile: `+91 9${int(1000, 9999)} ${int(10000, 99999)}`,
        degreeId: dep.degreeId,
        departmentId: dep.id,
        sectionId: sectionIds.get(`${s.dept}:${s.admission}:${s.sec}`) ?? null,
        batchId: batchIds.get(`${deg.code}:${s.admission}`)!,
        admissionYear: s.admission,
        invitedAt: s.account === 'NOT_INVITED' ? null : daysAgo(5),
        activatedAt: s.account === 'ACTIVE' ? daysAgo(int(1, 4)) : null,
        lastActiveAt: lastToDate(s.last),
        createdAt: daysAgo(5, 12),
      },
    });
    created.push({ id: u.id, s });
    allUserIds.push(u.id);
  }
  await db.userRole.createMany({ data: created.map((c) => ({ collegeId, userId: c.id, roleId: studentRole })) });
  // Demo login for the student persona.
  const deepika = created.find((c) => c.s.roll === '23CS014')!;
  await prisma.account.create({ data: { id: randomUUID(), userId: deepika.id, accountId: deepika.id, providerId: 'credential', password: hash } });

  // Module access (Placement + LMS enabled for everyone; separate from participation)
  await db.moduleAccess.createMany({ data: allUserIds.flatMap((userId) => ['placement', 'lms'].map((moduleKey) => ({ collegeId, userId, moduleKey, enabled: true, source: 'role_default' }))) });

  // Shared saved views (People directory)
  const cse = deptIds.get('CSE')!.id;
  await db.savedView.createMany({
    data: [
      { collegeId, userId: null, resource: 'people', name: 'Final year · CSE', filters: { kind: 'STUDENT', departmentId: cse, batchLabel: '2023–2027' }, sortOrder: 0 },
      { collegeId, userId: null, resource: 'people', name: 'Not decided on Placement', filters: { kind: 'STUDENT', participation: 'placement:NOT_DECIDED' }, sortOrder: 1 },
      { collegeId, userId: null, resource: 'people', name: 'Invites pending', filters: { status: 'INVITED' }, sortOrder: 2 },
    ],
  });

  // Terminology — Meridian calls staff "Faculty" (published)
  await db.terminology.create({ data: { collegeId, key: 'label.staff', singular: 'Faculty', plural: 'Faculty', publishedAt: daysAgo(3) } });
  await db.moduleSetting.create({ data: { collegeId, moduleKey: 'placement', settings: { ...registry.must('placement').defaultSettings } as Prisma.InputJsonValue } });

  console.log('• Meridian: placement season 2026–27');
  const eligible = [batchIds.get('BE:2023')!, batchIds.get('BTECH:2023')!];
  const season = await db.placementSeason.create({
    data: { collegeId, name: '2026–27', eligibleBatchIds: eligible, windowOpensAt: d('2026-09-01T09:00:00'), windowClosesAt: d('2026-10-15T23:59:00'), reminderDays: [3, 7], reminderBeforeClose: 2, status: 'ACTIVE', createdAt: d('2026-08-28T10:00:00') },
  });
  const actorId = (n?: string) => (n ? userIdByName.get(n) ?? null : null);
  const hodOf = (dept: string) => STRUCTURE.flatMap((x) => x.depts).find((x) => x.code === dept)!.hod;
  const printLinks: string[] = [];
  let gi = 0;
  for (const c of created) {
    const deg = STRUCTURE.find((x) => x.depts.some((y) => y.code === c.s.dept))!;
    if (!eligible.includes(batchIds.get(`${deg.code}:${c.s.admission}`)!)) continue;
    const part = c.s.part ?? generatedPart(gi++, hodOf(c.s.dept));
    const lastStatusStep = [...part.steps].reverse().find((s) => s.to);
    const p = await db.placementParticipation.create({
      data: {
        collegeId,
        seasonId: season.id,
        userId: c.id,
        status: part.status,
        reasonCode: part.status === 'NOT_INTERESTED' ? part.reason ?? null : null,
        reasonNote: part.status === 'NOT_INTERESTED' ? part.note ?? null : null,
        respondedAt: part.respondedAt ? d(part.respondedAt) : null,
        responseSource: part.source ?? null,
        actorId: actorId(lastStatusStep?.actor),
        registeredAt: part.steps.find((s) => s.to === 'REGISTERED') ? d(part.steps.find((s) => s.to === 'REGISTERED')!.at) : null,
        verifiedAt: part.steps.find((s) => s.to === 'VERIFIED') ? d(part.steps.find((s) => s.to === 'VERIFIED')!.at) : null,
        verifiedById: actorId(part.steps.find((s) => s.to === 'VERIFIED')?.actor),
        approvedAt: part.steps.find((s) => s.to === 'APPROVED') ? d(part.steps.find((s) => s.to === 'APPROVED')!.at) : null,
        approvedById: actorId(part.steps.find((s) => s.to === 'APPROVED')?.actor),
        createdAt: d(INVITED_AT),
      },
    });
    let prev: ParticipationStatus = 'NOT_DECIDED';
    await db.participationEvent.createMany({
      data: part.steps.map((s) => {
        const ev = { collegeId, participationId: p.id, type: s.type, fromStatus: s.to ? prev : null, toStatus: s.to ?? null, reasonCode: s.reason ?? null, note: s.note ?? null, source: s.source ?? null, actorId: actorId(s.actor), actorName: s.actor ?? null, createdAt: d(s.at) };
        if (s.to) prev = s.to;
        return ev;
      }),
    });
    const token = newToken();
    const state = part.invitation ?? 'DELIVERED';
    await db.participationInvitation.create({
      data: {
        collegeId,
        participationId: p.id,
        tokenHash: hashToken(token),
        state,
        sentAt: d(INVITED_AT),
        deliveredAt: state === 'BOUNCED' ? null : d('2026-09-01T12:01:00'),
        openedAt: state === 'OPENED' || state === 'ANSWERED' ? d('2026-09-02T08:30:00') : null,
        bouncedAt: state === 'BOUNCED' ? d('2026-09-01T12:01:00') : null,
        answeredAt: state === 'ANSWERED' && part.respondedAt ? d(part.respondedAt) : null,
        remindersSent: part.reminders ?? 0,
        lastRemindedAt: part.reminders ? d('2026-09-08T12:00:00') : null,
        expiresAt: season.windowClosesAt,
        createdAt: d(INVITED_AT),
      },
    });
    if (['REGISTERED', 'VERIFIED', 'APPROVED'].includes(part.status)) {
      await db.placementRegistration.create({
        data: { collegeId, participationId: p.id, cgpa: (6.8 + rnd() * 2.8).toFixed(2), activeBacklogs: rnd() > 0.9 ? 1 : 0, tenthPct: (78 + rnd() * 20).toFixed(1), twelfthPct: (72 + rnd() * 25).toFixed(1), preferredRoles: [pick(['Software engineer', 'Data analyst', 'Design engineer', 'Site engineer', 'Embedded engineer'])], confirmedAt: d(part.steps.find((s) => s.to === 'REGISTERED')!.at) },
      });
    }
    if (c.s.roll === '23CS014' || c.s.roll === '23CS071') {
      const base = `${env.appUrl}/p/${token}`;
      printLinks.push(`  ${c.s.name} (${c.s.roll})\n    Willing:     ${base}?choice=willing\n    Not willing: ${base}?choice=not`);
    }
  }

  // Drives (for Home / agenda)
  await db.placementDrive.createMany({
    data: [
      { collegeId, company: 'Infosys', role: 'Systems Engineer', driveDate: d('2026-10-06T09:30:00'), venue: 'Seminar Hall 1', status: 'OPEN', appliedCount: 312, departmentCodes: ['CSE', 'IT', 'AIDS'] },
      { collegeId, company: 'Zoho', role: 'Member Technical Staff', driveDate: d('2026-10-09T10:00:00'), venue: 'CSE Lab 4', status: 'OPEN', appliedCount: 188, departmentCodes: ['CSE', 'IT', 'AIDS', 'ECE'] },
      { collegeId, company: 'L&T Technology', role: 'Graduate Engineer Trainee', driveDate: d('2026-10-14T09:00:00'), venue: 'Main Auditorium', status: 'DRAFT', appliedCount: 0, opensAt: d('2026-10-03T10:00:00'), departmentCodes: ['MECH', 'CIVIL', 'EEE', 'ECE'] },
    ],
  });

  // A Placement Hub drive with a full workspace: candidates, approvals, round results (seed-drive.ts).
  console.log('• Meridian: Acme Software drive');
  const acme = await seedAcmeDrive(prisma, collegeId);
  console.log(`  ${acme.students} candidates · ${acme.eligible} eligible · ${acme.accepted} accepted · ${acme.approved} approved · ${acme.finalSelected} final selected`);

  // Recent activity (audit)
  const priya = userIdByName.get('Priya Raman')!;
  await prisma.auditLog.create({
    data: { collegeId, actorId: priya, actorName: 'Priya Raman', action: 'update', entityType: 'role', entityId: poRole, summary: 'changed Placement Officer', before: { grants: { placement: { offers: ['view', 'create', 'edit', 'delete', 'approve', 'export'] } } }, after: { grants: { placement: { offers: ['view', 'create', 'edit', 'delete', 'export'] } } }, source: 'web', createdAt: daysAgo(2, 15) },
  });
  const karthik = userIdByName.get('Karthik V.')!;
  const meena = userIdByName.get('Dr. Meena Krishnan')!;
  await prisma.auditLog.createMany({
    data: [
      { collegeId, actorId: meena, actorName: 'Dr. Meena Krishnan', action: 'participation.bulk_verify', entityType: 'placement_participation', summary: 'verified 22 students', source: 'web', createdAt: d('2026-10-01T09:02:00') },
      { collegeId, actorId: karthik, actorName: 'Karthik V.', action: 'create', entityType: 'placement_drive', summary: 'created the Infosys drive', source: 'web', createdAt: d('2026-10-01T11:20:00') },
      { collegeId, actorId: karthik, actorName: 'Karthik V.', action: 'participation.registered', entityType: 'placement_participation', summary: '18 students registered', source: 'system', createdAt: d('2026-10-01T10:41:00') },
      { collegeId, actorId: priya, actorName: 'Priya Raman', action: 'import', entityType: 'people', summary: 'imported 401 students', source: 'import', createdAt: d('2026-10-01T12:14:00') },
      { collegeId, actorId: userIdByName.get('Ms. Kavya P.')!, actorName: 'Ms. Kavya P.', action: 'lms.publish', entityType: 'lms_content', summary: 'published Unit 3 notes', source: 'web', createdAt: d('2026-10-01T10:05:00') },
    ],
  });

  return { priya, printLinks, studentCount: created.length, staffCount: allUserIds.length - created.length };
}

// ───────────────────────────── main ─────────────────────────────
async function main() {
  console.log('Seeding Kalvi…');
  // Never erase a database that already has data unless that is asked for explicitly.
  const colleges = await prisma.college.count();
  if (colleges > 0 && process.env.SEED_WIPE !== '1') {
    console.error(`
✖ Stopped — nothing was changed. This database already has data (${colleges} colleges), and db:seed would erase all of it.`);
    console.error('  • To add only the Acme test drive and keep everything: npm run db:seed:drive');
    console.error('  • To erase everything and reseed from scratch: set SEED_WIPE=1, then run npm run db:seed');
    process.exit(1);
  }
  await loadModules();
  await syncPermissionCatalog();
  await syncModuleCatalog();
  await wipe();

  const arun = await seedPlatformTeam();
  const all = [...NAMED, ...fillerColleges()];
  let meridianId = '';
  let meridianSubId = '';
  console.log(`• ${all.length} colleges`);
  for (const [i, c] of all.entries()) {
    const { college, sub } = await seedCollege(c, i);
    if (c.code === 'MCE') {
      meridianId = college.id;
      meridianSubId = sub!.id;
    }
    if ((i + 1) % 10 === 0) console.log(`  … ${i + 1}/${all.length}`);
  }

  const m = await seedMeridian(meridianId);

  // Meridian requested Leave management — awaiting approval (prorated)
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: meridianSubId } });
  const people = estimateQuantity('PER_PERSON', 4128);
  const annual = 30 * people;
  await prisma.subscriptionItem.create({
    data: {
      collegeId: meridianId,
      subscriptionId: sub.id,
      moduleKey: 'leave',
      status: 'REQUESTED',
      pricingModel: 'PER_PERSON',
      unitPrice: 30,
      quantity: people,
      proratedAmount: prorate({ annualAmount: annual, gstPct: Number(sub.gstPct), from: NOW, renewsOn: sub.renewsOn }).amount,
      requestedById: m.priya,
      requestedAt: daysAgo(1, 16),
    },
  });
  await prisma.college.update({ where: { id: meridianId }, data: { enrolledStudents: 3212, activeUsers7d: 2794 } });

  // Platform activity
  const annai = await prisma.college.findUniqueOrThrow({ where: { code: 'ACAS' } });
  const divya = await prisma.user.findUniqueOrThrow({ where: { email: 'divya.s@kalvi.app' } });
  await prisma.auditLog.createMany({
    data: [
      { collegeId: meridianId, actorId: arun.id, actorName: 'Arun Kumar', action: 'college.activated', entityType: 'college', entityId: meridianId, summary: 'activated Meridian College of Engineering', source: 'platform', createdAt: d('2026-10-01T11:52:00') },
      { collegeId: annai.id, actorId: divya.id, actorName: 'Divya S.', action: 'module.enabled', entityType: 'subscription_item', summary: 'enabled Leave at Annai College', source: 'platform', createdAt: d('2026-10-01T10:30:00') },
    ],
  });

  // Every active seeded account can sign in with the demo password (dev only).
  const demoHash = await hashPassword(SEED_PASSWORD);
  const noPw = await prisma.user.findMany({ where: { status: 'ACTIVE', accounts: { none: { providerId: 'credential' } } }, select: { id: true } });
  await prisma.account.createMany({ data: noPw.map((u) => ({ id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: demoHash })) });

  console.log('\n✔ Seed complete');
  console.log(`  Colleges: ${all.length} · Meridian people: ${m.studentCount} students + ${m.staffCount} staff`);
  console.log(`  Demo password for persona accounts (dev only): set via SEED_PASSWORD (default documented in README)`);
  // Everyone's section starts their history (section_students).
  await prisma.$executeRaw`INSERT INTO "section_students" ("id", "college_id", "user_id", "section_id", "semester") SELECT 'ss' || u."id", u."college_id", u."id", u."section_id", s."semester" FROM "users" u JOIN "sections" s ON s."id" = u."section_id" ON CONFLICT DO NOTHING`;
  if (!env.isProd && m.printLinks.length) {
    console.log('\n  Participation invitation links (dev — tokens are only stored hashed):');
    console.log(m.printLinks.join('\n'));
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
