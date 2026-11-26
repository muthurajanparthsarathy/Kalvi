/**
 * Dev only: wipe RVS College (RC) and rebuild it with six years of clean data. Every new account's password is 123.
 *   CONFIRM=RC npm run demo:reset-rvs -w server
 *
 * Keeps: the college, its subscription & modules, module settings, terminology — and the College Admin
 * (roobankr5@gmail.com). The Super Admin has no college, so it's never touched.
 * Deletes: everything else in RVS. A JSON backup of every deleted row is written first (BACKUP_DIR or ./backups).
 *
 * Rebuilds:
 *  - B.E. only, five departments (CSE, ECE, EEE, MECH, CIVIL), batches 2020–2024 … 2026–2030, sections A and B;
 *    50 students per department per batch (1,750), each with a portrait (randomuser.me, by gender).
 *  - Staff with photos: Principal, Vice Principal, office; per department an HOD, professors, assistant professors and a
 *    lab technician; each module's own admin who sees only that module (Hall Admin → Hall booking, Placement Admin →
 *    Placement, LMS Admin → LMS); Hall booking roles (Hall Incharge, Hall Coordinator, Housekeeping, Electrician, AV
 *    Technician, Security Guard); Placement roles (Placement Officer, Placement Incharge, Placement Coordinator per
 *    department as DPC reviewer, Training Coordinator).
 *  - Halls with facilities, teams and approval steps; six months of past bookings and a week of upcoming ones.
 *  - The academic calendar; placement seasons 2023–24 … 2026–27 (rvs-placement-history.ts).
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashPassword } from 'better-auth/crypto';
import { Prisma } from '@prisma/client';
import { prisma, forTenant } from '../src/db/prisma.js';
import { loadModules, registry } from '../src/core/modules/registry.js';
import { enabledModules, loadAccess } from '../src/core/permissions/access.js';
import { expandLevel, provisionSystemRoles, roleTemplates, syncPermissionCatalog } from '../src/core/permissions/engine.js';
import { deriveBatch, batchPosition } from '../src/lib/batch.js';
import * as fields from '../src/college/fields.js';
import { createRole } from '../src/college/roles.js';
import { calendarInput, createCalendarEntry } from '../src/college/calendar.js';
import * as hall from '../src/modules/hall/service.js';
import { slotsOf } from '../src/modules/hall/common.js';
import { seedPlacementHistory } from './rvs-placement-history.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to reset a college in production.');
  process.exit(1);
}
if (process.env.CONFIRM !== 'RC') {
  console.error('This deletes all of RVS College’s data. Run it with CONFIRM=RC to go ahead.');
  process.exit(1);
}
const PASSWORD = '123';
const ADMIN_EMAIL = 'roobankr5@gmail.com';
const DOMAIN = 'rvscollege.test';
const KEEP = new Set(['College', 'Subscription', 'SubscriptionItem', 'ModuleSetting', 'Terminology', 'ProvisioningRun']);
const FIRST_YEAR = 2020;
const LAST_YEAR = 2026;
const PER_BATCH = 50;
const step = (m: string) => console.log(`• ${m}`);
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
type Ctx = Parameters<typeof hall.book>[0];
async function attempt<T>(what: string, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    console.log(`  ! ${what}: ${(e as Error).message}`);
    return null;
  }
}
/** A portrait from randomuser.me — the same one for the same person every run. */
const photoOf = (gender: 'MALE' | 'FEMALE', n: number) => `https://randomuser.me/api/portraits/${gender === 'MALE' ? 'men' : 'women'}/${n % 100}.jpg`;

async function main() {
  const started = Date.now();
  await loadModules();
  await syncPermissionCatalog();
  const college = await prisma.college.findUniqueOrThrow({ where: { code: 'RC' } });
  const collegeId = college.id;
  const keeper = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL, collegeId } });
  const models = Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === 'collegeId') && !KEEP.has(m.name));
  const db = prisma as unknown as Record<string, { findMany: (a: unknown) => Promise<unknown[]>; deleteMany: (a: unknown) => Promise<{ count: number }> }>;

  // ── 1. Backup ──
  step('Backing up RVS College');
  const backup: Record<string, unknown[]> = {};
  for (const m of models) {
    const rows = await db[lc(m.name)]!.findMany({ where: { collegeId } });
    if (rows.length) backup[m.name] = rows;
  }
  const dir = process.env.BACKUP_DIR || join(process.cwd(), 'backups');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `rvs-full-reset-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(backup));
  console.log(`  saved ${Object.values(backup).reduce((n, r) => n + r.length, 0)} rows to ${file}`);

  // ── 2. Wipe (keep the College Admin) — retry passes until foreign keys allow every table ──
  step('Deleting RVS data');
  let left = models.map((m) => m.name);
  for (let pass = 0; pass < 10 && left.length; pass++) {
    const next: string[] = [];
    for (const name of left) {
      const where = name === 'User' ? { collegeId, id: { not: keeper.id } } : { collegeId };
      try {
        await db[lc(name)]!.deleteMany({ where });
      } catch {
        next.push(name);
      }
    }
    left = next;
  }
  if (left.length) throw new Error(`Could not clear: ${left.join(', ')}`);

  // ── 3. Roles, the College Admin, module set-up ──
  step('Roles');
  await provisionSystemRoles(forTenant(collegeId) as never, collegeId);
  const enabled = await enabledModules(collegeId);
  const roleId = async (key: string) => (await prisma.role.findFirstOrThrow({ where: { collegeId, key } })).id;
  const hash = await hashPassword(PASSWORD);
  const now = new Date();
  await prisma.userRole.create({ data: { collegeId, userId: keeper.id, roleId: await roleId('college_admin') } });
  await prisma.user.update({ where: { id: keeper.id }, data: { status: 'ACTIVE', emailVerified: true, departmentId: null, degreeId: null, sectionId: null, batchId: null, designation: 'College Administrator', image: photoOf('MALE', 64) } });
  const keeperAcct = await prisma.account.findFirst({ where: { userId: keeper.id, providerId: 'credential' } });
  if (keeperAcct) await prisma.account.update({ where: { id: keeperAcct.id }, data: { password: hash } });
  else await prisma.account.create({ data: { id: randomUUID(), userId: keeper.id, accountId: keeper.id, providerId: 'credential', password: hash } });
  await prisma.moduleAccess.createMany({ data: [...enabled, 'core'].map((k) => ({ collegeId, userId: keeper.id, moduleKey: k, enabled: true, source: 'role_default' })), skipDuplicates: true });
  // Module defaults (hall slots and facilities, placement settings …) — before any season or student exists.
  for (const k of enabled) await attempt(`${k} set-up`, async () => registry.get(k)?.hooks?.onModuleEnabled?.({ collegeId, actorId: keeper.id, source: 'platform' }));
  const ctxOf = async (userId: string): Promise<Ctx> => {
    const u = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
    });
    return { userId: u.id, user: u, collegeId, isPlatformAdmin: false, access: await loadAccess(collegeId, u), ip: '127.0.0.1', userAgent: 'reset-rvs' } as Ctx;
  };
  const admin = await ctxOf(keeper.id);
  const actor = { collegeId, actorId: keeper.id, actorName: keeper.name, source: 'web' as const };

  // The college's own role categories (the modules' — Placement, Hall booking, LMS — are built in).
  await prisma.fieldOption.createMany({
    data: [
      { collegeId, kind: 'role_category', code: 'administrative', label: 'Administrative', sortOrder: 0, createdById: keeper.id },
      { collegeId, kind: 'role_category', code: 'institution', label: 'Institution', sortOrder: 1, createdById: keeper.id },
    ],
  });
  type Grants = Record<string, Record<string, string[]>>;
  const role = (category: string | string[], name: string, description: string, grants: Grants, scope = 'OWN', extra: { copyFromRoleId?: string } = {}) =>
    createRole(collegeId, { name, description, scope, categories: Array.isArray(category) ? category : [category], ...(extra.copyFromRoleId ? { copyFromRoleId: extra.copyFromRoleId } : { grants }) } as never, actor);
  const on = (k: string) => enabled.includes(k);
  for (const [key, cats] of Object.entries({ college_admin: ['administrative'], principal: ['administrative'], hod: ['institution'], faculty: ['institution'], staff: ['institution'] })) {
    const r = await prisma.role.findFirst({ where: { collegeId, key } });
    if (!r) continue;
    await prisma.role.update({ where: { id: r.id }, data: { categories: cats } });
    await fields.rememberOption(collegeId, 'role_name', r.name, actor, cats);
  }
  // Administrative
  await role('administrative', 'Vice Principal', 'Stands in for the Principal', {}, 'COLLEGE', { copyFromRoleId: await roleId('principal') });
  await role('administrative', 'Administrative Officer', 'College office: people and the structure', { core: { people: ['view', 'create', 'edit'], structure: ['view'], calendar: ['view'] } }, 'COLLEGE');
  // Institution
  await role('institution', 'Professor', 'Senior teaching staff', {}, 'DEPARTMENT', { copyFromRoleId: await roleId('faculty') });
  await role('institution', 'Assistant Professor', 'Teaching staff', {}, 'DEPARTMENT', { copyFromRoleId: await roleId('faculty') });
  await role('institution', 'Lab Technician', 'Runs the department labs', {});
  await role('institution', 'Office Staff', 'The college office — looks people up', { core: { people: ['view'] } }, 'COLLEGE');
  // Placement
  const pcGrants = roleTemplates().get('placement_coordinator')?.grants.placement ?? { participation: ['view'], registration: ['view'] };
  if (on('placement')) {
    await role('placement', 'Placement Admin', 'Everything in Placement — and adds people to it', { placement: expandLevel('placement', 'FULL') }, 'COLLEGE');
    await role('placement', 'Placement Incharge', 'Runs the placement cell day to day: drives, PC confirmation, rounds and offers', {
      placement: { companies: ['view', 'create', 'edit'], drives: ['view', 'create', 'edit', 'approve', 'export'], participation: ['view', 'edit', 'approve', 'export'], registration: ['view', 'edit', 'approve'], reasons: ['view'], applications: ['view', 'create', 'edit', 'approve', 'export'], offers: ['view', 'create', 'edit', 'approve', 'export'], reports: ['view', 'export'], people: ['view'], reviewers: ['view'] },
    }, 'COLLEGE');
    if (!(await prisma.role.findFirst({ where: { collegeId, key: 'placement_coordinator' } }))) await role('placement', 'Placement Coordinator', 'Placement for their department', { placement: pcGrants }, 'DEPARTMENT');
    await role('placement', 'Training Coordinator', 'Training and drive follow-up for the final years', { placement: { drives: ['view'], participation: ['view'], applications: ['view', 'edit'], reports: ['view'] } }, 'COLLEGE');
  }
  // Hall booking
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
  // LMS
  if (on('lms')) {
    await role('lms', 'LMS Admin', 'Everything in the LMS — and adds people to it', { lms: expandLevel('lms', 'FULL') }, 'COLLEGE');
    await role('lms', 'Course Coordinator', 'Sets up courses and approves content for their department', { lms: { courses: ['view', 'create', 'edit'], content: ['view', 'approve'], assess: ['view', 'approve', 'export'] } }, 'DEPARTMENT');
  }

  // ── 4. Structure: B.E., five departments, 2020 … 2026, sections A and B ──
  step('Academic structure');
  const ay = Number(new Intl.DateTimeFormat('en-CA', { timeZone: college.timezone }).format(now).slice(0, 4));
  const month = now.getMonth() + 1;
  const ayStart = month >= 6 ? ay : ay - 1;
  const DEPTS = [
    ['CSE', 'Computer Science & Engineering', 'CS'],
    ['ECE', 'Electronics & Communication Engineering', 'EC'],
    ['EEE', 'Electrical & Electronics Engineering', 'EE'],
    ['MECH', 'Mechanical Engineering', 'ME'],
    ['CIVIL', 'Civil Engineering', 'CE'],
  ] as const;
  const YEARS = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
  const degree = await prisma.degree.create({ data: { collegeId, code: 'BE', name: 'Bachelor of Engineering', shortName: 'B.E.', durationYears: 4, level: 'UG', sortOrder: 0 } });
  await prisma.semester.createMany({ data: Array.from({ length: 8 }, (_, i) => ({ collegeId, degreeId: degree.id, number: i + 1, term: i % 2 === 0 ? 'ODD' : 'EVEN' })) });
  const batch = new Map<number, string>();
  for (const y of YEARS) {
    const b = deriveBatch(y, 4);
    const row = await prisma.batch.create({ data: { collegeId, degreeId: degree.id, admissionYear: b.admissionYear, endYear: b.endYear, label: b.label, status: batchPosition(y, 4, ayStart, month).status } });
    batch.set(y, row.id);
  }
  const dept = new Map<string, { id: string; roll: string }>();
  const section = new Map<string, string>(); // `${dept}:${year}:${A|B}`
  for (const [ti, [code, name, roll]] of DEPTS.entries()) {
    const d = await prisma.department.create({ data: { collegeId, degreeId: degree.id, code, name, sortOrder: ti } });
    dept.set(code, { id: d.id, roll });
    for (const y of YEARS) {
      await prisma.departmentBatch.create({ data: { collegeId, departmentId: d.id, batchId: batch.get(y)! } });
      const sem = Math.min(8, Math.max(1, batchPosition(y, 4, ayStart, month).semester));
      for (const s of ['A', 'B']) {
        const row = await prisma.section.create({ data: { collegeId, departmentId: d.id, batchId: batch.get(y)!, semester: sem, name: s, capacity: PER_BATCH / 2 + 5 } });
        section.set(`${code}:${y}:${s}`, row.id);
      }
    }
  }

  // ── 5. People ──
  step('Staff and students');
  const roles = new Map((await prisma.role.findMany({ where: { collegeId }, select: { id: true, key: true, name: true } })).flatMap((r) => [[r.key, r.id], [r.name, r.id]] as const));
  const F = ['Aishwarya', 'Bhavana', 'Divya', 'Gayathri', 'Janani', 'Kaviya', 'Keerthana', 'Madhumitha', 'Monisha', 'Nithya', 'Pavithra', 'Ramya', 'Sandhiya', 'Sowmya', 'Vaishnavi', 'Yamini', 'Sneha', 'Pooja', 'Harshini', 'Abinaya', 'Anusha', 'Deepika', 'Dharani', 'Hema', 'Indhu', 'Jeevitha', 'Kalaivani', 'Lavanya', 'Mahalakshmi', 'Nandhini', 'Preethi', 'Revathi', 'Shalini', 'Swetha', 'Thenmozhi', 'Varshini'];
  const M = ['Ajay', 'Bharath', 'Dinesh', 'Ezhil', 'Gowtham', 'Hariharan', 'Jayasurya', 'Karthikeyan', 'Lokesh', 'Manoj', 'Naveen', 'Pradeep', 'Raghul', 'Santhosh', 'Sridhar', 'Tamilselvan', 'Vignesh', 'Yuvaraj', 'Arjun', 'Balaji', 'Akash', 'Dhanush', 'Gokul', 'Kishore', 'Madhavan', 'Nithish', 'Prasanth', 'Ragavendra', 'Sabari', 'Surya', 'Thirumalai', 'Vasanth', 'Vishal', 'Aravind', 'Kavin', 'Saravanan'];
  const INI = 'ABCDEGHJKLMNPRSTV'.split('');
  type Gender = 'MALE' | 'FEMALE';
  type Person = { name: string; gender: Gender; email: string; kind: 'FACULTY' | 'STAFF' | 'STUDENT'; designation?: string; employeeId?: string; rollNumber?: string; dept?: string; year?: number; section?: string; roleKeys: string[]; modules: string[]; hallThings?: string[]; photo: string };
  const people: Person[] = [];
  let n = 0;
  const staff = (p: { first: string; gender: Gender; kind: 'FACULTY' | 'STAFF'; designation: string; dept?: string; roleKeys: string[]; modules: string[]; hallThings?: string[]; title?: string }) => {
    n++;
    const title = p.title ?? (p.gender === 'MALE' ? 'Mr.' : 'Ms.');
    people.push({ ...p, name: `${title} ${p.first} ${INI[n % INI.length]}.`, email: `${p.first.toLowerCase()}.${String(n).padStart(2, '0')}@${DOMAIN}`, employeeId: `RVS-${String(n).padStart(3, '0')}`, photo: photoOf(p.gender, n * 3 + 7) });
  };
  const CORE = ['core'];
  const ALL = ['core', ...enabled];
  // Administrative (sees everything) and the office.
  staff({ first: 'Raghavan', gender: 'MALE', kind: 'FACULTY', designation: 'Principal', roleKeys: ['principal'], modules: ALL, title: 'Dr.' });
  staff({ first: 'Saraswathi', gender: 'FEMALE', kind: 'FACULTY', designation: 'Vice Principal', roleKeys: ['Vice Principal'], modules: ALL, title: 'Dr.' });
  staff({ first: 'Ramesh', gender: 'MALE', kind: 'STAFF', designation: 'Administrative Officer', roleKeys: ['Administrative Officer'], modules: CORE });
  staff({ first: 'Kalpana', gender: 'FEMALE', kind: 'STAFF', designation: 'Office Assistant', roleKeys: ['Office Staff'], modules: CORE });
  staff({ first: 'Joseph', gender: 'MALE', kind: 'STAFF', designation: 'Office Assistant', roleKeys: ['Office Staff'], modules: CORE });
  // Each module's own admin — only that module.
  if (on('hall')) staff({ first: 'Mohan', gender: 'MALE', kind: 'STAFF', designation: 'Hall Admin', roleKeys: ['Hall Admin'], modules: ['hall'] });
  if (on('placement')) staff({ first: 'Anitha', gender: 'FEMALE', kind: 'STAFF', designation: 'Placement Admin', roleKeys: ['Placement Admin'], modules: ['placement'] });
  if (on('lms')) staff({ first: 'Latha', gender: 'FEMALE', kind: 'STAFF', designation: 'LMS Admin', roleKeys: ['LMS Admin'], modules: ['lms'] });
  // Placement cell.
  if (on('placement')) {
    staff({ first: 'Karthik', gender: 'MALE', kind: 'STAFF', designation: 'Placement Officer', roleKeys: ['placement_officer'], modules: ['placement'] });
    staff({ first: 'Sangeetha', gender: 'FEMALE', kind: 'STAFF', designation: 'Placement Incharge', roleKeys: ['Placement Incharge'], modules: ['placement'] });
    staff({ first: 'Hari', gender: 'MALE', kind: 'STAFF', designation: 'Training Coordinator', roleKeys: ['Training Coordinator'], modules: ['placement'] });
  }
  // Hall team.
  if (on('hall')) {
    staff({ first: 'Senthil', gender: 'MALE', kind: 'STAFF', designation: 'Hall Incharge', roleKeys: ['Hall Incharge'], modules: ['hall'], hallThings: ['INCHARGE'] });
    staff({ first: 'Revathi', gender: 'FEMALE', kind: 'STAFF', designation: 'Hall Incharge', roleKeys: ['Hall Incharge'], modules: ['hall'], hallThings: ['INCHARGE'] });
    for (const [first, g] of [['Lakshmi', 'FEMALE'], ['Selvi', 'FEMALE']] as const) staff({ first, gender: g, kind: 'STAFF', designation: 'Housekeeping', roleKeys: ['Housekeeping'], modules: ['hall'], hallThings: ['CLEANING', 'CHAIRS', 'WATER', 'STAGE'] });
    for (const first of ['Murugan', 'Kannan']) staff({ first, gender: 'MALE', kind: 'STAFF', designation: 'Electrician', roleKeys: ['Electrician'], modules: ['hall'], hallThings: ['AC', 'LIGHTS', 'PROJECTOR'] });
    staff({ first: 'Prakash', gender: 'MALE', kind: 'STAFF', designation: 'AV Technician', roleKeys: ['AV Technician'], modules: ['hall'], hallThings: ['MIC', 'SOUND', 'RECORDING', 'PROJECTOR'] });
    for (const first of ['Ganesan', 'Velu']) staff({ first, gender: 'MALE', kind: 'STAFF', designation: 'Security Guard', roleKeys: ['Security Guard'], modules: ['hall'], hallThings: ['SECURITY'] });
  }
  // Each department: HOD, two professors (one the Course Coordinator), three assistant professors (the Placement
  // Coordinator, the Hall Coordinator, and one teaching only) and a lab technician.
  type Who = [string, Gender];
  const FACULTY: Record<string, [Who, Who, Who, Who, Who, Who, Who]> = {
    CSE: [['Meena', 'FEMALE'], ['Sundar', 'MALE'], ['Priya', 'FEMALE'], ['Arvind', 'MALE'], ['Deepa', 'FEMALE'], ['Yamini', 'FEMALE'], ['Ravi', 'MALE']],
    ECE: [['Senthilkumar', 'MALE'], ['Uma', 'FEMALE'], ['Suresh', 'MALE'], ['Gopinath', 'MALE'], ['Vijay', 'MALE'], ['Naveen', 'MALE'], ['Bala', 'MALE']],
    EEE: [['Lakshmipriya', 'FEMALE'], ['Kavitha', 'FEMALE'], ['Muthu', 'MALE'], ['Jagan', 'MALE'], ['Pradeep', 'MALE'], ['Sowmya', 'FEMALE'], ['Kumar', 'MALE']],
    MECH: [['Ganesh', 'MALE'], ['Arun', 'MALE'], ['Murali', 'MALE'], ['Dinesh', 'MALE'], ['Ezhil', 'MALE'], ['Ramya', 'FEMALE'], ['Selvam', 'MALE']],
    CIVIL: [['Rajendran', 'MALE'], ['Nirmala', 'FEMALE'], ['Shanthi', 'FEMALE'], ['Gowtham', 'MALE'], ['Lokesh', 'MALE'], ['Bhuvana', 'FEMALE'], ['Mani', 'MALE']],
  };
  const teach = ['core', ...(on('lms') ? ['lms'] : [])];
  for (const [code] of DEPTS) {
    const [hod, prof1, prof2, pcoord, hcoord, asst, tech] = FACULTY[code]!;
    staff({ first: hod[0], gender: hod[1], kind: 'FACULTY', designation: 'Professor & Head', dept: code, roleKeys: ['hod'], modules: ALL, title: 'Dr.' });
    staff({ first: prof1[0], gender: prof1[1], kind: 'FACULTY', designation: 'Professor', dept: code, roleKeys: ['Professor', ...(on('lms') ? ['Course Coordinator'] : [])], modules: teach, title: 'Dr.' });
    staff({ first: prof2[0], gender: prof2[1], kind: 'FACULTY', designation: 'Professor', dept: code, roleKeys: ['Professor'], modules: teach, title: 'Dr.' });
    // CSE's and ECE's Placement Coordinators also book halls for their department: in both Placement and Hall booking.
    const both = on('hall') && (code === 'CSE' || code === 'ECE');
    staff({ first: pcoord[0], gender: pcoord[1], kind: 'FACULTY', designation: 'Assistant Professor', dept: code, roleKeys: ['Assistant Professor', 'placement_coordinator', ...(both ? ['Hall Coordinator'] : [])], modules: [...teach, 'placement', ...(both ? ['hall'] : [])] });
    staff({ first: hcoord[0], gender: hcoord[1], kind: 'FACULTY', designation: 'Assistant Professor', dept: code, roleKeys: ['Assistant Professor', 'Hall Coordinator'], modules: [...teach, 'hall'] });
    staff({ first: asst[0], gender: asst[1], kind: 'FACULTY', designation: 'Assistant Professor', dept: code, roleKeys: ['Assistant Professor'], modules: teach });
    staff({ first: tech[0], gender: tech[1], kind: 'STAFF', designation: 'Lab Technician', dept: code, roleKeys: ['Lab Technician'], modules: CORE });
  }
  // Students: 50 a department a batch, sections A and B.
  let photoN = 0;
  for (const [code] of DEPTS)
    for (const y of YEARS)
      for (let k = 1; k <= PER_BATCH; k++) {
        const female = (k * 3 + y + code.length) % 5 < 2;
        const list = female ? F : M;
        const first = list[(k * 7 + y + code.length * 3) % list.length]!;
        const roll = `${String(y).slice(2)}B${dept.get(code)!.roll}${String(k).padStart(3, '0')}`;
        photoN++;
        people.push({ name: `${first} ${INI[(k + y) % INI.length]}.`, gender: female ? 'FEMALE' : 'MALE', email: `${roll.toLowerCase()}@${DOMAIN}`, kind: 'STUDENT', rollNumber: roll, dept: code, year: y, section: k <= PER_BATCH / 2 ? 'A' : 'B', roleKeys: ['student'], modules: [], photo: photoOf(female ? 'FEMALE' : 'MALE', photoN * 7) });
      }

  const missing = [...new Set(people.flatMap((p) => p.roleKeys))].filter((k) => !roles.has(k));
  if (missing.length) console.log(`  ! roles not found (skipped): ${missing.join(', ')}`);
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
      initial: p.name.split(' ').pop()!.replace('.', ''), mobile: `9${String(800000000 + i * 7919).slice(0, 9)}`,
      designation: p.designation ?? null, employeeId: p.employeeId ?? null, rollNumber: p.rollNumber ?? null, hallThings: p.hallThings ?? [],
      degreeId: d ? degree.id : null, departmentId: d?.id ?? null,
      batchId: student && d ? batch.get(p.year!)! : null, sectionId: student && d ? section.get(`${p.dept}:${p.year}:${p.section}`)! : null,
      admissionYear: student ? p.year! : null, activatedAt: now, invitedAt: now,
    });
    const own = p.roleKeys.map((k) => roles.get(k)).filter((x): x is string => !!x);
    for (const r of new Set([...own, baseRole[p.kind]])) roleRows.push({ collegeId, userId: id, roleId: r, departmentId: d?.id ?? null });
    // Students use every module; staff only their own (Institution included or not).
    const mods = student ? new Set(ALL) : new Set(p.modules);
    for (const k of new Set(['core', ...enabled])) accessRows.push({ collegeId, userId: id, moduleKey: k, enabled: mods.has(k), source: 'role_default' });
    accountRows.push({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: hash });
  }
  const chunk = <T>(xs: T[], size = 500) => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));
  for (const c of chunk(userRows)) await prisma.user.createMany({ data: c });
  for (const c of chunk(roleRows)) await prisma.userRole.createMany({ data: c });
  for (const c of chunk(accessRows)) await prisma.moduleAccess.createMany({ data: c });
  for (const c of chunk(accountRows)) await prisma.account.createMany({ data: c });
  for (const p of people.filter((x) => x.roleKeys.includes('hod'))) await prisma.department.update({ where: { id: dept.get(p.dept!)!.id }, data: { hodId: idOf.get(p.email)! } });
  const by = (designation: string, i = 0) => idOf.get(people.filter((p) => p.designation === designation)[i]!.email)!;
  const withRole = (key: string) => people.filter((p) => p.roleKeys.includes(key));
  console.log(`  ${people.filter((p) => p.kind !== 'STUDENT').length} staff, ${people.filter((p) => p.kind === 'STUDENT').length} students`);

  // ── 6. Placement reviewers: each department's coordinator verifies (DPC), the Placement Incharge confirms (PC) ──
  const dpcByDept = new Map<string, string>();
  if (on('placement')) {
    step('Placement reviewers');
    for (const p of withRole('placement_coordinator')) {
      const d = dept.get(p.dept!)!.id;
      dpcByDept.set(d, idOf.get(p.email)!);
      await prisma.placementReviewer.create({ data: { collegeId, userId: idOf.get(p.email)!, stage: 'DPC', scopes: [{ departmentId: d }], updatedById: keeper.id } });
    }
    await prisma.placementReviewer.create({ data: { collegeId, userId: by('Placement Incharge'), stage: 'PC', scopes: [...dept.values()].map((d) => ({ departmentId: d.id })), updatedById: keeper.id } });
  }

  // ── 7. Facilities, halls, teams ──
  const hallIds = new Map<string, string>();
  const principal = by('Principal');
  if (on('hall')) {
    step('Facilities and halls');
    // The hall form's Type and Facilities lists, and what a hall's team looks after besides incharge, cleaning and
    // security: set-up items and equipment.
    await prisma.fieldOption.createMany({
      data: [
        ...[['SEMINAR', 'Seminar hall'], ['AUDITORIUM', 'Auditorium'], ['LAB', 'Lab'], ['CONFERENCE', 'Conference room'], ['CLASSROOM', 'Classroom']].map(([code, label], i) => ({ collegeId, kind: 'hall_type', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
        ...[['projector', 'Projector'], ['smartboard', 'Smart board'], ['mic', 'Mic'], ['sound', 'Sound system'], ['ac', 'AC'], ['wifi', 'Wi-Fi'], ['stage', 'Stage'], ['podium', 'Podium'], ['recording', 'Recording'], ['video', 'Video call']].map(([code, label], i) => ({ collegeId, kind: 'hall_facility', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
        ...[['chairs', 'Extra chairs'], ['stage', 'Stage setup'], ['water', 'Drinking water']].map(([code, label], i) => ({ collegeId, kind: 'hall_ready', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
        ...[['projector', 'Projector'], ['mic', 'Mic'], ['sound', 'Sound system'], ['lights', 'Stage lights'], ['recording', 'Recording'], ['ac', 'AC']].map(([code, label], i) => ({ collegeId, kind: 'hall_equipment', code: code!, label: label!, sortOrder: i, createdById: keeper.id })),
      ],
      skipDuplicates: true,
    });
    const TOTALS: Record<string, number> = { projector: 12, smartboard: 6, mic: 20, sound: 6, ac: 30, wifi: 40, stage: 2, podium: 8, recording: 3, video: 4 };
    for (const f of (await fields.list(collegeId, 'hall_facility')).items) if (f.code && TOTALS[f.code] !== undefined) await fields.update(collegeId, f.id, { quantity: TOTALS[f.code] }, actor);
    const principalRole = roles.get('principal')!;
    const HALLS = [
      { name: 'Main Auditorium', kind: 'AUDITORIUM', capacity: 600, building: 'Block A', floor: 'Ground floor', description: 'Main auditorium with stage and full sound — college-wide events.', facilities: { stage: 1, mic: 6, sound: 2, projector: 2, ac: 10, podium: 1, recording: 1, wifi: 1 }, approval: 'APPROVAL', steps: [{ kind: 'INCHARGE', userIds: [] }, { kind: 'PEOPLE', userIds: [principal], roleId: principalRole }], team: [[by('Hall Incharge'), ['INCHARGE']], [by('Housekeeping'), ['CLEANING', 'STAGE', 'CHAIRS']], [by('Housekeeping', 1), ['CLEANING']], [by('Electrician'), ['PROJECTOR', 'AC']], [by('AV Technician'), ['MIC', 'SOUND', 'RECORDING']], [by('Security Guard'), ['SECURITY']]] },
      { name: 'Mini Auditorium', kind: 'AUDITORIUM', capacity: 250, building: 'Block A', floor: '1st floor', description: 'Guest lectures, department functions and rehearsals.', facilities: { stage: 1, mic: 4, sound: 1, projector: 1, ac: 6, podium: 1 }, approval: 'APPROVAL', steps: [{ kind: 'INCHARGE', userIds: [] }], team: [[by('Hall Incharge', 1), ['INCHARGE']], [by('Housekeeping', 1), ['CLEANING', 'CHAIRS']], [by('Electrician', 1), ['PROJECTOR', 'AC']], [by('AV Technician'), ['MIC', 'SOUND']], [by('Security Guard', 1), ['SECURITY']]] },
      { name: 'Seminar Hall A', kind: 'SEMINAR', capacity: 120, building: 'Block B', floor: '2nd floor', description: 'Tiered seminar hall with a smart board.', facilities: { projector: 1, smartboard: 1, mic: 2, ac: 3, wifi: 1, podium: 1 }, approval: 'APPROVAL', steps: [{ kind: 'HOD', userIds: [] }], team: [[by('Hall Incharge'), ['INCHARGE']], [by('Housekeeping', 1), ['CLEANING']], [by('Electrician'), ['PROJECTOR', 'AC']], [by('AV Technician'), ['MIC']]] },
      { name: 'Seminar Hall B', kind: 'SEMINAR', capacity: 100, building: 'Block C', floor: '1st floor', description: 'Seminar hall for the core departments.', facilities: { projector: 1, mic: 2, ac: 3, wifi: 1, podium: 1 }, approval: 'APPROVAL', steps: [{ kind: 'HOD', userIds: [] }], team: [[by('Hall Incharge', 1), ['INCHARGE']], [by('Housekeeping'), ['CLEANING']], [by('Electrician', 1), ['PROJECTOR', 'AC']]] },
      { name: 'Conference Room', kind: 'CONFERENCE', capacity: 25, building: 'Admin Block', floor: '1st floor', description: 'Board-room table for 25 with video-call kit.', facilities: { video: 1, smartboard: 1, ac: 2, wifi: 1 }, approval: 'APPROVAL', steps: [{ kind: 'PEOPLE', userIds: [principal], roleId: principalRole }], team: [[by('Hall Incharge', 1), ['INCHARGE']], [by('Housekeeping', 1), ['CLEANING']], [by('Electrician', 1), ['AC']]] },
      { name: 'Library Hall', kind: 'SEMINAR', capacity: 80, building: 'Library Block', floor: 'Ground floor', description: 'Talks and reading sessions next to the library. Booked instantly.', facilities: { projector: 1, mic: 1, ac: 2, wifi: 1 }, approval: 'INSTANT', steps: [], team: [[by('Hall Incharge'), ['INCHARGE']], [by('Housekeeping'), ['CLEANING']], [by('Security Guard', 1), ['SECURITY']]] },
      { name: 'Computer Lab 1', kind: 'LAB', capacity: 70, building: 'Block B', floor: '3rd floor', description: '70 systems — placement online tests and workshops. Booked instantly.', facilities: { projector: 1, ac: 4, wifi: 1 }, approval: 'INSTANT', steps: [], team: [[by('Hall Incharge'), ['INCHARGE']], [by('Electrician'), ['AC']]] },
    ] as const;
    for (const h of HALLS) {
      const made = await attempt(h.name, () =>
        hall.createHall(admin, hall.hallInput.parse({ name: h.name, kind: h.kind, capacity: h.capacity, building: h.building, floor: h.floor, description: h.description, facilities: Object.keys(h.facilities), facilityCounts: h.facilities, approval: h.approval, advanceDays: 60, active: true, approvalSteps: h.steps })),
      );
      if (!made) continue;
      hallIds.set(h.name, made.id);
      await attempt(`${h.name} team`, () => hall.setTeam(admin, made.id, hall.teamInput.parse({ members: h.team.flatMap(([userId, things]) => things.map((role) => ({ userId, role }))) })));
    }
  }

  // ── 8. Academic calendar ──
  step('Academic calendar');
  for (const e of [
    { type: 'EVENT', title: 'Techfest 2026', fromDate: '2026-10-22', toDate: '2026-10-23', note: 'CSE department symposium' },
    { type: 'EVENT', title: 'Internal Assessment — CIA 1', fromDate: '2026-10-28', toDate: '2026-10-31', note: 'Seminar halls used as exam halls' },
    { type: 'HOLIDAY', title: 'Deepavali', fromDate: '2026-11-08', toDate: '2026-11-09', note: null, blocks: true },
    { type: 'EVENT', title: 'Founders’ Day', fromDate: '2026-11-14', toDate: '2026-11-14', note: 'Morning assembly and awards' },
    { type: 'EVENT', title: 'Internal Assessment — CIA 2', fromDate: '2026-11-25', toDate: '2026-11-28', note: null },
    { type: 'VACATION', title: 'Semester break', fromDate: '2026-12-21', toDate: '2027-01-03', note: 'Odd semester ends', blocks: true },
  ])
    await attempt(e.title, () => createCalendarEntry(collegeId, calendarInput.parse(e), actor));

  // ── 9. Hall bookings: six months held (written directly), a week ahead (through the booking rules) ──
  if (on('hall') && hallIds.size) {
    step('Hall bookings');
    const slots = await slotsOf(collegeId);
    const tz = college.timezone;
    const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
    const addDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
    const bookers = [...withRole('Hall Coordinator'), ...withRole('hod'), ...withRole('placement_coordinator'), people.find((p) => p.designation === 'Placement Officer')!].filter(Boolean).map((p) => idOf.get(p.email)!);
    const TITLES = ['Guest Lecture: AI in Industry', 'IEEE Student Branch Meetup', 'Department Association Inauguration', 'Workshop on PCB Design', 'Alumni Talk', 'Placement Pre-placement Talk', 'Parents–Teachers Meeting', 'Project Review — Final Year', 'Paper Presentation Contest', 'NSS Orientation', 'Coding Contest', 'Industrial Visit Briefing', 'Faculty Development Programme', 'Cultural Club Rehearsal', 'Women’s Day Celebration', 'Seminar on Renewable Energy', 'Civil Engineering Day Talk', 'Robotics Club Demo', 'Mock Interview Session', 'Aptitude Training'];
    let seq = 0;
    const rand = (k: number) => ((Math.sin(k * 9301 + 49297) + 1) / 2) % 1;
    const hallList = [...hallIds.entries()];
    const capOf: Record<string, number> = { 'Main Auditorium': 600, 'Mini Auditorium': 250, 'Seminar Hall A': 120, 'Seminar Hall B': 100, 'Conference Room': 25, 'Library Hall': 80, 'Computer Lab 1': 70 };
    const rows: Prisma.HallBookingCreateManyInput[] = [];
    for (let back = 180; back >= 1; back--) {
      const date = addDays(todayIso, -back);
      if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0) continue;
      const count = Math.floor(rand(back) * 4);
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
          decidedById: instant || status === 'CANCELLED' ? null : by('Hall Incharge', seq % 2), decidedAt: instant ? null : new Date(createdAt.getTime() + 86_400_000),
          decisionNote: status === 'REJECTED' ? 'The hall is needed for internal assessments that day' : null,
          cancelledById: status === 'CANCELLED' ? bookedBy : null, cancelledAt: status === 'CANCELLED' ? new Date(createdAt.getTime() + 2 * 86_400_000) : null, cancelNote: status === 'CANCELLED' ? 'Event postponed' : null,
          createdAt,
        });
      }
    }
    await prisma.hallBooking.createMany({ data: rows });
    console.log(`  ${rows.length} past bookings`);
    const ctxCache = new Map<string, Ctx>();
    const ctx = async (id: string) => ctxCache.get(id) ?? (ctxCache.set(id, await ctxOf(id)), ctxCache.get(id)!);
    const days: string[] = [];
    for (let d = 1; days.length < 8; d++) {
      const iso = addDays(todayIso, d);
      if (new Date(`${iso}T00:00:00Z`).getUTCDay() !== 0) days.push(iso);
    }
    const coord = (i: number) => idOf.get(withRole('Hall Coordinator')[i]!.email)!;
    const hod = (i: number) => idOf.get(withRole('hod')[i]!.email)!;
    const BOOK = [
      { hall: 'Library Hall', day: 0, startsAt: '14:00', endsAt: '16:00', title: 'Book Club & Reading Session', attendees: 50, by: coord(0) },
      { hall: 'Mini Auditorium', day: 0, startsAt: '10:00', endsAt: '11:00', title: 'Guest Lecture: Cloud Careers', attendees: 180, by: coord(1), approve: [by('Hall Incharge', 1)] },
      { hall: 'Main Auditorium', day: 1, startsAt: '14:00', endsAt: '17:00', title: 'Founders’ Day Rehearsal', attendees: 450, by: hod(0), approve: [by('Hall Incharge'), principal] },
      { hall: 'Seminar Hall A', day: 2, startsAt: '11:15', endsAt: '13:15', title: 'IEEE Student Branch Meetup', attendees: 90, by: coord(0) },
      { hall: 'Seminar Hall B', day: 2, startsAt: '14:00', endsAt: '16:00', title: 'Civil Engineering Day Talk', attendees: 80, by: coord(4) },
      { hall: 'Conference Room', day: 3, startsAt: '10:00', endsAt: '11:00', title: 'Placement Drive Review', attendees: 12, by: coord(2) },
      { hall: 'Computer Lab 1', day: 4, startsAt: '09:00', endsAt: '11:00', title: 'Mock Online Test — Final Year', attendees: 65, by: coord(3) },
      { hall: 'Main Auditorium', day: 5, startsAt: '09:00', endsAt: '11:00', title: 'Placement Orientation — Final Year', attendees: 140, by: coord(3) },
    ];
    for (const b of BOOK) {
      const hId = hallIds.get(b.hall);
      if (!hId) continue;
      const ok = await attempt(b.title, async () => hall.book(await ctx(b.by), hall.bookingInput.parse({ hallId: hId, date: days[b.day]!, startsAt: b.startsAt, endsAt: b.endsAt, title: b.title, attendees: b.attendees, needs: [] })));
      if (!ok) continue;
      const id = (await prisma.hallBooking.findFirstOrThrow({ where: { collegeId, hallId: hId, title: b.title, date: new Date(`${days[b.day]}T00:00:00Z`) }, select: { id: true } })).id;
      for (const who of b.approve ?? []) await attempt(`${b.title} approve`, async () => hall.decide(await ctx(who), id, hall.decideInput.parse({ decision: 'APPROVE' })));
    }
  }

  // ── 10. Placement: companies, four seasons of drives and offers ──
  if (on('placement')) {
    step('Placement seasons (this takes a few minutes)');
    await seedPlacementHistory(collegeId, college.timezone, { officerId: by('Placement Officer'), pcId: by('Placement Incharge'), dpcByDept });
  }

  // ── Summary ──
  const show = (label: string, list: Person[]) => console.log(`  ${label}: ${list.map((p) => `${p.email} [${p.designation}]`).join(', ')}`);
  console.log(`\n✔ RVS College rebuilt in ${Math.round((Date.now() - started) / 1000)} s — every password is ${PASSWORD}`);
  console.log(`  College Admin: ${ADMIN_EMAIL}`);
  show('Administrative', people.filter((p) => ['Principal', 'Vice Principal', 'Administrative Officer'].includes(p.designation ?? '')));
  show('Module admins', people.filter((p) => ['Hall Admin', 'Placement Admin', 'LMS Admin'].includes(p.designation ?? '')));
  show('Placement cell', people.filter((p) => ['Placement Officer', 'Placement Incharge', 'Training Coordinator'].includes(p.designation ?? '') || p.roleKeys.includes('placement_coordinator')));
  show('Hall team', people.filter((p) => p.modules.length === 1 && p.modules[0] === 'hall' && p.designation !== 'Hall Admin'));
  show('HODs', withRole('hod'));
  console.log(`  Students: ${people.filter((p) => p.kind === 'STUDENT').length} — e.g. 23bcs001@${DOMAIN} (final year) … 26bce030@${DOMAIN}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
