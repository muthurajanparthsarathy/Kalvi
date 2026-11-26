/**
 * Dev only: wipe Meridian College (MCE) and rebuild it with clean demo data. Every account's password is 123.
 *   CONFIRM=MCE npm run demo:reset-meridian -w server
 *
 * Keeps: the college, its subscription & modules, module settings, terminology — and Priya Raman (College Admin).
 * Deletes: everything else in Meridian (people, roles & access, dynamic fields, structure, placement, halls, bookings,
 * calendar, notifications, audit log). A JSON backup of the deleted rows is written first (BACKUP_DIR or ./backups).
 *
 * Rebuilds: B.E. (CSE, ECE, EEE, MECH) + B.Tech (IT), batches 2023–2026 with section A; roles by the fixed categories
 * (Administrative · Institution · Placement · Hall booking · LMS — several roles each, an admin role per category);
 * 400 students (80 per department, 2023 and 2024); 45 staff — Administrative 3, Institution 5 (an HOD per department),
 * Placement 5, Hall booking 10, and 22 in several modules (Hall + Placement 8, Hall + LMS 5, Placement + LMS 5,
 * Hall + Placement + LMS 4); a placement season; 5 halls with facility counts, teams and approvers; the academic
 * calendar; a few hall bookings; placement companies, drives and final-year registrations (seed-meridian-placement.ts).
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
import { seedMeridianPlacement } from './seed-meridian-placement.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to reset a college in production.');
  process.exit(1);
}
if (process.env.CONFIRM !== 'MCE') {
  console.error('This deletes all of Meridian College’s data. Run it with CONFIRM=MCE to go ahead.');
  process.exit(1);
}
const PASSWORD = '123';
const KEEP = new Set(['College', 'Subscription', 'SubscriptionItem', 'ModuleSetting', 'Terminology', 'ProvisioningRun']);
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

async function main() {
  await loadModules();
  await syncPermissionCatalog();
  const college = await prisma.college.findUniqueOrThrow({ where: { code: 'MCE' } });
  const collegeId = college.id;
  const priya = await prisma.user.findUniqueOrThrow({ where: { email: 'priya.raman@meridian.edu.in' } });
  const models = Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === 'collegeId') && !KEEP.has(m.name));
  const db = prisma as unknown as Record<string, { findMany: (a: unknown) => Promise<unknown[]>; deleteMany: (a: unknown) => Promise<{ count: number }> }>;

  // ── 1. Backup ──
  step('Backing up Meridian data');
  const backup: Record<string, unknown[]> = {};
  for (const m of models) {
    const rows = await db[lc(m.name)]!.findMany({ where: { collegeId } });
    if (rows.length) backup[m.name] = rows;
  }
  const dir = process.env.BACKUP_DIR || join(process.cwd(), 'backups');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `meridian-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(backup));
  console.log(`  saved ${Object.values(backup).reduce((n, r) => n + r.length, 0)} rows to ${file}`);

  // ── 2. Wipe (keep Priya) — retry passes until foreign keys allow every table ──
  step('Deleting Meridian data');
  let left = models.map((m) => m.name);
  for (let pass = 0; pass < 8 && left.length; pass++) {
    const next: string[] = [];
    for (const name of left) {
      const where = name === 'User' ? { collegeId, id: { not: priya.id } } : { collegeId };
      try {
        await db[lc(name)]!.deleteMany({ where });
      } catch {
        next.push(name);
      }
    }
    left = next;
  }
  if (left.length) throw new Error(`Could not clear: ${left.join(', ')}`);
  await prisma.session.deleteMany({ where: { userId: priya.id } });

  // ── 3. Roles, Priya ──
  step('Roles');
  await provisionSystemRoles(forTenant(collegeId) as never, collegeId);
  const enabled = await enabledModules(collegeId);
  const ctxOf = async (userId: string): Promise<Ctx> => {
    const u = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
    });
    return { userId: u.id, user: u, collegeId, isPlatformAdmin: false, access: await loadAccess(collegeId, u), ip: '127.0.0.1', userAgent: 'reset-meridian' } as Ctx;
  };
  const roleId = async (key: string) => (await prisma.role.findFirstOrThrow({ where: { collegeId, key } })).id;
  const hash = await hashPassword(PASSWORD);
  const now = new Date();
  await prisma.userRole.create({ data: { collegeId, userId: priya.id, roleId: await roleId('college_admin') } });
  await prisma.user.update({ where: { id: priya.id }, data: { status: 'ACTIVE', emailVerified: true, departmentId: null, degreeId: null, sectionId: null, batchId: null } });
  const priyaAcct = await prisma.account.findFirst({ where: { userId: priya.id, providerId: 'credential' } });
  if (priyaAcct) await prisma.account.update({ where: { id: priyaAcct.id }, data: { password: hash } });
  else await prisma.account.create({ data: { id: randomUUID(), userId: priya.id, accountId: priya.id, providerId: 'credential', password: hash } });
  await prisma.moduleAccess.createMany({ data: enabled.map((k) => ({ collegeId, userId: priya.id, moduleKey: k, enabled: true, source: 'role_default' })) });
  for (const k of enabled) await registry.get(k)?.hooks?.onModuleEnabled?.({ collegeId, actorId: priya.id, source: 'platform' });
  const admin = await ctxOf(priya.id);
  const actor = { collegeId, actorId: priya.id, actorName: priya.name, source: 'web' as const };

  // Roles by the fixed categories — several in each, a role can be in several; each category has its admin role.
  type Grants = Record<string, Record<string, string[]>>;
  const role = (category: string | string[], name: string, description: string, grants: Grants, scope = 'OWN', extra: { copyFromRoleId?: string } = {}) =>
    createRole(collegeId, { name, description, scope, categories: Array.isArray(category) ? category : [category], ...(extra.copyFromRoleId ? { copyFromRoleId: extra.copyFromRoleId } : { grants }) } as never, actor);
  const systemId = async (key: string) => (await prisma.role.findFirstOrThrow({ where: { collegeId, key } })).id;
  const on = (k: string) => enabled.includes(k);
  // The built-in roles' categories (module roles — Placement Officer, Hall Manager … — are in their module's already).
  for (const [key, cats] of Object.entries({ college_admin: ['administrative'], principal: ['administrative'], hod: ['institution'], faculty: ['institution'], staff: ['institution'] })) {
    const r = await prisma.role.findFirst({ where: { collegeId, key } });
    if (!r) continue;
    await prisma.role.update({ where: { id: r.id }, data: { categories: cats } });
    await fields.rememberOption(collegeId, 'role_name', r.name, actor, cats);
  }
  // Administrative
  await role('administrative', 'Vice Principal', 'Stands in for the Principal', {}, 'COLLEGE', { copyFromRoleId: await systemId('principal') });
  await role('administrative', 'Administrative Officer', 'College office: people, the structure, halls and placement', {
    core: { people: ['view', 'create', 'edit'], structure: ['view'], calendar: ['view'] },
    ...(on('hall') ? { hall: { book: ['view', 'create'], calendar: ['view'], mybookings: ['view', 'edit', 'delete'], schedule: ['view'], approvals: ['view', 'approve'], reports: ['view', 'export'] } } : {}),
    ...(on('placement') ? { placement: { companies: ['view'], drives: ['view'], participation: ['view'], reports: ['view'] } } : {}),
  }, 'COLLEGE');
  // Institution
  await role('institution', 'Institution Admin', 'Runs Institution for the college — people, structure, semesters, roles and settings', { core: expandLevel('core', 'FULL') }, 'COLLEGE');
  await role('institution', 'Dean', 'Academics across every department', {}, 'COLLEGE', { copyFromRoleId: await systemId('hod') });
  await role('institution', 'Professor', 'Senior teaching staff', {}, 'DEPARTMENT', { copyFromRoleId: await systemId('faculty') });
  await role('institution', 'Assistant Professor', 'Teaching staff', {}, 'DEPARTMENT', { copyFromRoleId: await systemId('faculty') });
  await role('institution', 'Lab Technician', 'Runs the department labs', {});
  await role('institution', 'Office Staff', 'The college office — looks people up', { core: { people: ['view'] } }, 'COLLEGE');
  // Placement
  const pcGrants = roleTemplates().get('placement_coordinator')?.grants.placement ?? { participation: ['view'], registration: ['view'] };
  if (on('placement')) {
    await role('placement', 'Placement Admin', 'Everything in Placement — and adds people to it', { placement: expandLevel('placement', 'FULL') }, 'COLLEGE');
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
  // Placement + Hall booking (one role in both categories)
  if (on('placement') && on('hall'))
    await role(['placement', 'hall'], 'Event & Placement Coordinator', 'Placement for their department, and books halls for its events', { placement: pcGrants, hall: hallBooker }, 'DEPARTMENT');
  // LMS
  if (on('lms')) {
    await role('lms', 'LMS Admin', 'Everything in the LMS — and adds people to it', { lms: expandLevel('lms', 'FULL') }, 'COLLEGE');
    await role('lms', 'Course Coordinator', 'Sets up courses and approves content for their department', { lms: { courses: ['view', 'create', 'edit'], content: ['view', 'approve'], assess: ['view', 'approve', 'export'] } }, 'DEPARTMENT');
    await role('lms', 'Content Reviewer', 'Reviews notes, videos and tests before students see them', { lms: { content: ['view', 'approve'], assess: ['view'] } }, 'DEPARTMENT');
  }

  // ── 4. Structure ──
  step('Academic structure');
  const STRUCTURE = [
    { code: 'BE', name: 'Bachelor of Engineering', short: 'B.E.', depts: [['CSE', 'Computer Science & Engineering', 'CS'], ['ECE', 'Electronics & Communication', 'EC'], ['EEE', 'Electrical & Electronics', 'EE'], ['MECH', 'Mechanical Engineering', 'ME']] },
    { code: 'BTECH', name: 'Bachelor of Technology', short: 'B.Tech', depts: [['IT', 'Information Technology', 'IT']] },
  ] as const;
  const dept = new Map<string, { id: string; degreeId: string; roll: string }>();
  const batch = new Map<string, string>(); // `${degree}:${year}`
  const section = new Map<string, string>(); // `${dept}:${year}`
  for (const [di, deg] of STRUCTURE.entries()) {
    const degree = await prisma.degree.create({ data: { collegeId, code: deg.code, name: deg.name, shortName: deg.short, durationYears: 4, level: 'UG', sortOrder: di } });
    await prisma.semester.createMany({ data: Array.from({ length: 8 }, (_, i) => ({ collegeId, degreeId: degree.id, number: i + 1, term: i % 2 === 0 ? 'ODD' : 'EVEN' })) });
    for (let y = 2023; y <= 2026; y++) {
      const b = deriveBatch(y, 4);
      const row = await prisma.batch.create({ data: { collegeId, degreeId: degree.id, admissionYear: b.admissionYear, endYear: b.endYear, label: b.label, status: batchPosition(y, 4, 2026, 10).status } });
      batch.set(`${deg.code}:${y}`, row.id);
    }
    for (const [ti, [code, name, roll]] of deg.depts.entries()) {
      const d = await prisma.department.create({ data: { collegeId, degreeId: degree.id, code, name, sortOrder: ti } });
      dept.set(code, { id: d.id, degreeId: degree.id, roll });
      for (let y = 2023; y <= 2026; y++) {
        await prisma.departmentBatch.create({ data: { collegeId, departmentId: d.id, batchId: batch.get(`${deg.code}:${y}`)! } });
        const s = await prisma.section.create({ data: { collegeId, departmentId: d.id, batchId: batch.get(`${deg.code}:${y}`)!, semester: batchPosition(y, 4, 2026, 10).semester || 1, name: 'A', capacity: 60 } });
        section.set(`${code}:${y}`, s.id);
      }
    }
  }
  const degreeOf = (code: string) => STRUCTURE.find((d) => d.depts.some(([c]) => c === code))!.code;

  // ── 5. People ──
  step('Staff and students');
  const roles = new Map((await prisma.role.findMany({ where: { collegeId }, select: { id: true, key: true, name: true } })).flatMap((r) => [[r.key, r.id], [r.name, r.id]] as const));
  const F = ['Aishwarya', 'Bhavana', 'Divya', 'Gayathri', 'Janani', 'Kaviya', 'Keerthana', 'Madhumitha', 'Monisha', 'Nithya', 'Pavithra', 'Ramya', 'Sandhiya', 'Sowmya', 'Vaishnavi', 'Yamini', 'Sneha', 'Pooja', 'Harshini', 'Abinaya'];
  const M = ['Ajay', 'Bharath', 'Dinesh', 'Ezhil', 'Gowtham', 'Hariharan', 'Jayasurya', 'Karthikeyan', 'Lokesh', 'Manoj', 'Naveen', 'Pradeep', 'Raghul', 'Santhosh', 'Sridhar', 'Tamilselvan', 'Vignesh', 'Yuvaraj', 'Arjun', 'Balaji'];
  const INI = 'ABCDEGHJKLMNPRSTV'.split('');
  type Person = { name: string; gender: 'MALE' | 'FEMALE'; email: string; kind: 'FACULTY' | 'STAFF' | 'STUDENT'; designation?: string; employeeId?: string; rollNumber?: string; dept?: string; year?: number; roleKeys: string[]; modules: string[]; hallThings?: string[] };
  const people: Person[] = [];
  let n = 0;
  const staff = (p: Omit<Person, 'email' | 'employeeId' | 'gender' | 'name'> & { first: string; gender: 'MALE' | 'FEMALE' }) => {
    n++;
    const name = `${p.gender === 'MALE' ? 'Mr.' : 'Ms.'} ${p.first} ${INI[n % INI.length]}.`;
    people.push({ ...p, name, email: `${p.first.toLowerCase()}.${String(n).padStart(2, '0')}@meridian.edu.in`, employeeId: `MCE-${String(n).padStart(3, '0')}` });
  };
  const DEPTS = ['CSE', 'ECE', 'EEE', 'MECH', 'IT'];
  const HALL = ['hall'];
  const ALL = ['core', 'hall', 'placement', 'lms'];
  const lmsOn = enabled.includes('lms');
  // 45 staff, in this order (the demo accounts keep their numbers: senthil.01, lakshmi.03, karthik.13, balaji.25,
  // raghavan.36, meena.37). Administrative 3 · Institution 5 · Placement 5 · Hall booking 10 · 22 in several modules.
  // Hall booking (10): Hall Incharge 2, Housekeeping 2, Hall Admin, Electrician 2, AV Technician, Security Guard 2.
  staff({ first: 'Senthil', gender: 'MALE', kind: 'STAFF', designation: 'Hall Incharge', roleKeys: ['Hall Incharge'], modules: HALL, hallThings: ['INCHARGE'] });
  staff({ first: 'Revathi', gender: 'FEMALE', kind: 'STAFF', designation: 'Hall Incharge', roleKeys: ['Hall Incharge'], modules: HALL, hallThings: ['INCHARGE'] });
  for (const [first, g] of [['Lakshmi', 'FEMALE'], ['Selvi', 'FEMALE']] as const) staff({ first, gender: g, kind: 'STAFF', designation: 'Housekeeping', roleKeys: ['Housekeeping'], modules: HALL, hallThings: ['CLEANING', 'CHAIRS', 'WATER', 'STAGE'] });
  staff({ first: 'Mohan', gender: 'MALE', kind: 'STAFF', designation: 'Hall Admin', roleKeys: ['Hall Admin'], modules: HALL });
  for (const first of ['Murugan', 'Kannan']) staff({ first, gender: 'MALE', kind: 'STAFF', designation: 'Electrician', roleKeys: ['Electrician'], modules: HALL, hallThings: ['AC', 'LIGHTS', 'PROJECTOR'] });
  staff({ first: 'Prakash', gender: 'MALE', kind: 'STAFF', designation: 'AV Technician', roleKeys: ['AV Technician'], modules: HALL, hallThings: ['MIC', 'SOUND', 'RECORDING', 'PROJECTOR'] });
  for (const first of ['Ganesan', 'Joseph']) staff({ first, gender: 'MALE', kind: 'STAFF', designation: 'Security Guard', roleKeys: ['Security Guard'], modules: HALL, hallThings: ['SECURITY'] });
  // Placement (5): Placement Admin, Placement Officer, Placement Coordinator 2, Training Coordinator.
  staff({ first: 'Anitha', gender: 'FEMALE', kind: 'STAFF', designation: 'Placement Admin', roleKeys: ['Placement Admin'], modules: ['placement'] });
  staff({ first: 'Arvind', gender: 'MALE', kind: 'FACULTY', designation: 'Assistant Professor', dept: 'CSE', roleKeys: ['placement_coordinator'], modules: ['placement'] });
  staff({ first: 'Karthik', gender: 'MALE', kind: 'STAFF', designation: 'Placement Officer', roleKeys: ['placement_officer'], modules: ['placement'] });
  staff({ first: 'Gopinath', gender: 'MALE', kind: 'FACULTY', designation: 'Assistant Professor', dept: 'ECE', roleKeys: ['placement_coordinator'], modules: ['placement'] });
  staff({ first: 'Hari', gender: 'MALE', kind: 'FACULTY', designation: 'Training Coordinator', dept: 'EEE', roleKeys: ['Training Coordinator'], modules: ['placement'] });
  // Placement + LMS (5): Placement Coordinator + Content Reviewer.
  [['Murali', 'MALE', 'MECH'], ['Jagan', 'MALE', 'IT'], ['Uma', 'FEMALE', 'EEE'], ['Deepa', 'FEMALE', 'CSE'], ['Vijay', 'MALE', 'ECE']].forEach(([first, g, d]) =>
    staff({ first: first!, gender: g as 'MALE' | 'FEMALE', kind: 'FACULTY', designation: 'Assistant Professor', dept: d, roleKeys: ['placement_coordinator', ...(lmsOn ? ['Content Reviewer'] : [])], modules: ['placement', 'lms'] }),
  );
  // Hall + LMS (5 — four here, one after the coordinators): Hall Coordinator + Course Coordinator.
  const hallLms = (first: string, g: 'MALE' | 'FEMALE', d: string) =>
    staff({ first, gender: g, kind: 'FACULTY', designation: 'Assistant Professor', dept: d, roleKeys: ['Hall Coordinator', ...(lmsOn ? ['Course Coordinator'] : [])], modules: ['hall', 'lms'] });
  hallLms('Yamini', 'FEMALE', 'CSE');
  hallLms('Naveen', 'MALE', 'ECE');
  hallLms('Pradeep', 'MALE', 'EEE');
  hallLms('Kalpana', 'FEMALE', 'MECH');
  // Hall + Placement (8): Event & Placement Coordinator.
  ['Balaji', 'Dinesh', 'Ezhil', 'Gowtham', 'Lokesh', 'Priya', 'Ramya', 'Sowmya'].forEach((first, i) =>
    staff({ first, gender: i >= 5 ? 'FEMALE' : 'MALE', kind: 'FACULTY', designation: 'Assistant Professor', dept: DEPTS[i % 5], roleKeys: ['Event & Placement Coordinator'], modules: ['placement', 'hall'] }),
  );
  hallLms('Nazreen', 'FEMALE', 'IT');
  // Administrative (3): Vice Principal, Administrative Officer, Principal.
  staff({ first: 'Saraswathi', gender: 'FEMALE', kind: 'FACULTY', designation: 'Vice Principal', roleKeys: ['Vice Principal'], modules: ALL });
  staff({ first: 'Ramesh', gender: 'MALE', kind: 'STAFF', designation: 'Administrative Officer', roleKeys: ['Administrative Officer'], modules: ALL });
  staff({ first: 'Raghavan', gender: 'MALE', kind: 'FACULTY', designation: 'Principal', roleKeys: ['principal'], modules: ALL });
  // Institution (5): an HOD per department.
  [['Meena', 'FEMALE', 'CSE'], ['Senthilkumar', 'MALE', 'ECE'], ['Lakshmipriya', 'FEMALE', 'EEE'], ['Ganesh', 'MALE', 'MECH'], ['Vignesh', 'MALE', 'IT']].forEach(([first, g, d]) =>
    staff({ first: first!, gender: g as 'MALE' | 'FEMALE', kind: 'FACULTY', designation: 'Professor & Head', dept: d, roleKeys: ['hod'], modules: ALL }),
  );
  // Hall + Placement + LMS (4): LMS Admin or Course Coordinator, with Event & Placement Coordinator.
  [['Latha', 'FEMALE', 'CSE', 'LMS Admin'], ['Suresh', 'MALE', 'ECE', 'Course Coordinator'], ['Kavitha', 'FEMALE', 'EEE', 'Course Coordinator'], ['Arun', 'MALE', 'MECH', 'Course Coordinator']].forEach(([first, g, d, lmsRole]) =>
    staff({ first: first!, gender: g as 'MALE' | 'FEMALE', kind: 'FACULTY', designation: 'Associate Professor', dept: d, roleKeys: ['Event & Placement Coordinator', ...(lmsOn ? [lmsRole!] : [])], modules: ['hall', 'placement', 'lms'] }),
  );
  // 400 students: 80 per department, batches 2023 and 2024 (40 each), section A.
  for (const d of DEPTS)
    for (const y of [2023, 2024])
      for (let k = 1; k <= 40; k++) {
        const female = (k + y) % 2 === 0;
        const first = (female ? F : M)[(k * 7 + d.length) % 20]!;
        const roll = `${String(y).slice(2)}${dept.get(d)!.roll}${String(k).padStart(3, '0')}`;
        people.push({ name: `${first} ${INI[k % INI.length]}.`, gender: female ? 'FEMALE' : 'MALE', email: `${roll.toLowerCase()}@meridian.edu.in`, kind: 'STUDENT', rollNumber: roll, dept: d, year: y, roleKeys: ['student'], modules: [] });
      }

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
    const y = p.year;
    userRows.push({
      id,
      collegeId,
      name: p.name,
      email: p.email,
      emailVerified: true,
      kind: p.kind,
      status: 'ACTIVE',
      gender: p.gender,
      initial: p.name.split(' ').pop()!.replace('.', ''),
      mobile: `9${String(800000000 + i * 7919).slice(0, 9)}`,
      designation: p.designation ?? null,
      employeeId: p.employeeId ?? null,
      rollNumber: p.rollNumber ?? null,
      hallThings: p.hallThings ?? [],
      degreeId: d?.degreeId ?? null,
      departmentId: d?.id ?? null,
      batchId: p.kind === 'STUDENT' && d ? batch.get(`${degreeOf(p.dept!)}:${y}`)! : null,
      sectionId: p.kind === 'STUDENT' && d ? section.get(`${p.dept}:${y}`)! : null,
      admissionYear: p.kind === 'STUDENT' ? y! : null,
      activatedAt: now,
      invitedAt: now,
    });
    const own = p.roleKeys.map((k) => roles.get(k)!).filter(Boolean);
    for (const r of new Set([...own, baseRole[p.kind]])) roleRows.push({ collegeId, userId: id, roleId: r, departmentId: d?.id ?? null });
    // Modules: students use them all; staff only their group's (Institution core included or not).
    const on = p.kind === 'STUDENT' ? new Set([...enabled, 'core']) : new Set(p.modules);
    for (const k of [...enabled, 'core']) accessRows.push({ collegeId, userId: id, moduleKey: k, enabled: on.has(k), source: 'role_default' });
    accountRows.push({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: hash });
  }
  await prisma.user.createMany({ data: userRows });
  await prisma.userRole.createMany({ data: roleRows });
  await prisma.moduleAccess.createMany({ data: accessRows });
  await prisma.account.createMany({ data: accountRows });
  // Heads of department.
  for (const p of people.filter((x) => x.roleKeys.includes('hod'))) await prisma.department.update({ where: { id: dept.get(p.dept!)!.id }, data: { hodId: idOf.get(p.email)! } });
  console.log(`  ${people.filter((p) => p.kind !== 'STUDENT').length} staff, ${people.filter((p) => p.kind === 'STUDENT').length} students`);

  // ── 6. Placement season (final year) ──
  step('Placement season');
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: college.timezone }));
  await prisma.placementSeason.create({
    data: { collegeId, name: '2026–27', eligibleBatchIds: [batch.get('BE:2023')!, batch.get('BTECH:2023')!], windowOpensAt: today, windowClosesAt: new Date(today.getTime() + 30 * 86_400_000), status: 'ACTIVE' },
  });
  const studentIds = people.filter((p) => p.kind === 'STUDENT').map((p) => idOf.get(p.email)!);
  for (const k of enabled) await attempt(`${k} people hook`, async () => registry.get(k)?.hooks?.onUserCreated?.({ collegeId, actorId: priya.id, source: 'platform' }, studentIds));

  // ── 7. Facilities, halls, teams ──
  step('Facilities and halls');
  const TOTALS: Record<string, number> = { projector: 10, smartboard: 6, mic: 20, sound: 6, ac: 30, wifi: 40, stage: 2, podium: 8, recording: 3, video: 4 };
  for (const f of (await fields.list(collegeId, 'hall_facility')).items) if (f.code && TOTALS[f.code] !== undefined) await fields.update(collegeId, f.id, { quantity: TOTALS[f.code] }, actor);
  const by = (designation: string, i = 0) => idOf.get(people.filter((p) => p.designation === designation)[i]!.email)!;
  const principal = idOf.get(people.find((p) => p.roleKeys.includes('principal'))!.email)!;
  const principalRole = roles.get('principal')!;
  const HALLS = [
    { name: 'Main Auditorium', kind: 'AUDITORIUM', capacity: 600, building: 'Block A', floor: 'Ground floor', description: 'Main auditorium with stage and full sound — college-wide events.', facilities: { stage: 1, mic: 6, sound: 2, projector: 2, ac: 10, podium: 1, recording: 1, wifi: 1 }, approval: 'APPROVAL', steps: [{ kind: 'INCHARGE', userIds: [] }, { kind: 'PEOPLE', userIds: [principal], roleId: principalRole }], team: [[by('Hall Incharge'), ['INCHARGE']], [by('Housekeeping'), ['CLEANING', 'STAGE', 'CHAIRS']], [by('Housekeeping', 1), ['CLEANING']], [by('Electrician'), ['PROJECTOR', 'AC']], [by('AV Technician'), ['MIC', 'SOUND', 'RECORDING']], [by('Security Guard'), ['SECURITY']]] },
    { name: 'Mini Auditorium', kind: 'AUDITORIUM', capacity: 250, building: 'Block A', floor: '1st floor', description: 'Guest lectures, department functions and rehearsals.', facilities: { stage: 1, mic: 4, sound: 1, projector: 1, ac: 6, podium: 1 }, approval: 'APPROVAL', steps: [{ kind: 'INCHARGE', userIds: [] }], team: [[by('Hall Incharge', 1), ['INCHARGE']], [by('Housekeeping', 1), ['CLEANING', 'CHAIRS']], [by('Electrician', 1), ['PROJECTOR', 'AC']], [by('AV Technician'), ['MIC', 'SOUND']], [by('Security Guard', 1), ['SECURITY']]] },
    { name: 'Seminar Hall', kind: 'SEMINAR', capacity: 120, building: 'Block B', floor: '2nd floor', description: 'Tiered seminar hall with a smart board.', facilities: { projector: 1, smartboard: 1, mic: 2, ac: 3, wifi: 1, podium: 1 }, approval: 'APPROVAL', steps: [{ kind: 'HOD', userIds: [] }], team: [[by('Hall Incharge'), ['INCHARGE']], [by('Housekeeping', 1), ['CLEANING']], [by('Electrician'), ['PROJECTOR', 'AC']], [by('AV Technician'), ['MIC']]] },
    { name: 'Conference Room', kind: 'CONFERENCE', capacity: 25, building: 'Admin Block', floor: '1st floor', description: 'Board-room table for 25 with video-call kit.', facilities: { video: 1, smartboard: 1, ac: 2, wifi: 1 }, approval: 'APPROVAL', steps: [{ kind: 'PEOPLE', userIds: [principal], roleId: principalRole }], team: [[by('Hall Incharge', 1), ['INCHARGE']], [by('Housekeeping', 1), ['CLEANING']], [by('Electrician', 1), ['AC']]] },
    { name: 'Library Hall', kind: 'SEMINAR', capacity: 80, building: 'Library Block', floor: 'Ground floor', description: 'Talks and reading sessions next to the library. Booked instantly.', facilities: { projector: 1, mic: 1, ac: 2, wifi: 1 }, approval: 'INSTANT', steps: [], team: [[by('Hall Incharge'), ['INCHARGE']], [by('Housekeeping'), ['CLEANING']], [by('Security Guard', 1), ['SECURITY']]] },
  ] as const;
  const hallIds = new Map<string, string>();
  for (const h of HALLS) {
    const made = await attempt(h.name, () =>
      hall.createHall(
        admin,
        hall.hallInput.parse({ name: h.name, kind: h.kind, capacity: h.capacity, building: h.building, floor: h.floor, description: h.description, facilities: Object.keys(h.facilities), facilityCounts: h.facilities, approval: h.approval, advanceDays: 60, active: true, approvalSteps: h.steps }),
      ),
    );
    if (!made) continue;
    hallIds.set(h.name, made.id);
    await attempt(`${h.name} team`, () => hall.setTeam(admin, made.id, hall.teamInput.parse({ members: h.team.flatMap(([userId, things]) => things.map((role) => ({ userId, role }))) })));
  }

  // ── 8. Academic calendar ──
  step('Academic calendar');
  for (const e of [
    { type: 'EVENT', title: 'Techfest 2026', fromDate: '2026-10-22', toDate: '2026-10-23', note: 'CSE department symposium' },
    { type: 'EVENT', title: 'Internal Assessment — Week 1', fromDate: '2026-10-28', toDate: '2026-10-31', note: 'CIA-1 for all years' },
    { type: 'HOLIDAY', title: 'Deepavali', fromDate: '2026-11-08', toDate: '2026-11-09', note: null, blocks: true },
    { type: 'EVENT', title: 'Founders’ Day', fromDate: '2026-11-14', toDate: '2026-11-14', note: 'Morning assembly and awards' },
    { type: 'VACATION', title: 'Semester break', fromDate: '2026-12-21', toDate: '2027-01-03', note: 'Odd semester ends', blocks: true },
  ])
    await attempt(e.title, () => createCalendarEntry(collegeId, calendarInput.parse(e), actor));

  // ── 9. A few bookings ──
  step('Hall bookings');
  const days: string[] = [];
  for (const d = new Date(today); days.length < 8; ) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  const coord = (i: number) => idOf.get(people.filter((p) => p.roleKeys.includes('Event & Placement Coordinator'))[i]!.email)!;
  const hod = (i: number) => idOf.get(people.filter((p) => p.roleKeys.includes('hod'))[i]!.email)!;
  const BOOK = [
    { hall: 'Library Hall', day: 0, startsAt: '14:00', endsAt: '16:00', title: 'Book Club & Reading Session', attendees: 50, by: coord(0) },
    { hall: 'Mini Auditorium', day: 0, startsAt: '10:00', endsAt: '11:00', title: 'Guest Lecture: AI in Industry', attendees: 180, by: coord(1), approve: [by('Hall Incharge', 1)] },
    { hall: 'Main Auditorium', day: 1, startsAt: '14:00', endsAt: '17:00', title: 'Techfest 2026 — Inauguration', attendees: 450, by: hod(0), approve: [by('Hall Incharge'), principal] },
    { hall: 'Seminar Hall', day: 2, startsAt: '11:15', endsAt: '13:15', title: 'IEEE Student Branch Meetup', attendees: 90, by: coord(0) },
    { hall: 'Conference Room', day: 3, startsAt: '10:00', endsAt: '11:00', title: 'Placement Drive Review', attendees: 12, by: coord(2) },
    { hall: 'Main Auditorium', day: 4, startsAt: '09:00', endsAt: '11:00', title: 'Placement Orientation — Final Year', attendees: 400, by: coord(3) },
  ];
  for (const b of BOOK) {
    const hId = hallIds.get(b.hall);
    if (!hId) continue;
    const ok = await attempt(b.title, async () => hall.book(await ctxOf(b.by), hall.bookingInput.parse({ hallId: hId, date: days[b.day]!, startsAt: b.startsAt, endsAt: b.endsAt, title: b.title, attendees: b.attendees, needs: [] })));
    if (!ok) continue;
    const id = (await prisma.hallBooking.findFirstOrThrow({ where: { collegeId, hallId: hId, title: b.title }, select: { id: true } })).id;
    for (const who of b.approve ?? []) await attempt(`${b.title} approve`, async () => hall.decide(await ctxOf(who), id, hall.decideInput.parse({ decision: 'APPROVE' })));
  }

  // ── 10. Placement: companies, drives, registrations (seed-meridian-placement.ts) ──
  step('Placement companies and drives');
  await attempt('placement demo', () => seedMeridianPlacement());

  // ── Summary ──
  const staffWith = (mods: string) => people.filter((p) => p.kind !== 'STUDENT' && [...p.modules].sort().join() === mods);
  const groups = [
    ['Hall booking', staffWith('hall')],
    ['Placement', staffWith('placement')],
    ['Hall + Placement', staffWith('hall,placement')],
    ['Hall + LMS', staffWith('hall,lms')],
    ['Placement + LMS', staffWith('lms,placement')],
    ['Hall + Placement + LMS', staffWith('hall,lms,placement')],
    ['Administrative + Institution (all modules)', staffWith('core,hall,lms,placement')],
  ] as const;
  console.log('\n✔ Meridian rebuilt — every password is 123');
  console.log('  College Admin: priya.raman@meridian.edu.in');
  for (const [label, list] of groups) console.log(`  ${label} (${list.length}): ${list.map((p) => `${p.email} [${p.designation}]`).join(', ')}`);
  console.log(`  Students: 400 — e.g. 23cs001@meridian.edu.in … 24it040@meridian.edu.in`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
