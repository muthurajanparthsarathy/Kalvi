/**
 * Dev only: Hall booking demo data for Meridian College (MCE), built with the app's own services so every rule applies.
 *   npm run demo:halls -w server
 * - Role categories on role names (Institution, Academic) and hall roles (Housekeeping, Electrician, AV Technician,
 *   Security Guard) in the Hall booking category
 * - Hall staff with those roles (password: Kalvi@2026), college facility totals
 * - 5 halls with facility counts, approvers and support teams, and bookings (booked, waiting, not approved)
 * - A few Academic calendar entries (events, a holiday, a vacation) when the college has none
 * Safe to run again: anything already there (by name / email) is left as it is. Refuses to run in production.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { prisma } from '../src/db/prisma.js';
import { loadModules } from '../src/core/modules/registry.js';
import { loadAccess } from '../src/core/permissions/access.js';
import { syncPermissionCatalog } from '../src/core/permissions/engine.js';
import * as fields from '../src/college/fields.js';
import { createRole } from '../src/college/roles.js';
import { createPerson } from '../src/college/people.js';
import * as hall from '../src/modules/hall/service.js';
import { calendarInput, createCalendarEntry } from '../src/college/calendar.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo halls in production.');
  process.exit(1);
}
const PASSWORD = process.env.SEED_PASSWORD || 'Kalvi@2026';
type Ctx = Parameters<typeof hall.book>[0];

async function ctxFor(email: string): Promise<Ctx> {
  const u = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  const access = await loadAccess(u.collegeId!, u);
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'seed-hall-demo' } as Ctx;
}
const actorOf = (ctx: Ctx) => ({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, source: 'web' as const });
const step = (msg: string) => console.log(`• ${msg}`);
async function attempt<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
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
  const admin = await ctxFor('priya.raman@meridian.edu.in');
  const actor = actorOf(admin);

  // ── 1. Role categories on role names ──
  step('Role categories on role names');
  const CATS: Record<string, string[]> = {
    Principal: ['institution'],
    'Vice Principal': ['institution'],
    Dean: ['institution'],
    Director: ['institution'],
    'Office Superintendent': ['institution'],
    'Accounts Officer': ['institution'],
    'IT Administrator': ['institution'],
    'Admission Officer': ['institution'],
    'Non-teaching staff': ['institution'],
    HOD: ['academic'],
    Professor: ['academic'],
    'Assistant Professor': ['academic'],
    Faculty: ['academic'],
    'Class Advisor': ['academic'],
    Mentor: ['academic'],
    'Exam Cell Coordinator': ['academic'],
    Librarian: ['academic'],
    'Lab Assistant': ['academic'],
  };
  const names = (await fields.list(collegeId, 'role_name')).items;
  for (const [label, cats] of Object.entries(CATS)) {
    const opt = names.find((x) => x.label.toLowerCase() === label.toLowerCase());
    if (opt && !(opt.categories ?? []).length) await attempt(label, () => fields.update(collegeId, opt.id, { categories: cats }, actor));
  }

  // ── 2. College facility totals ──
  step('College facility totals');
  const TOTALS: Record<string, number> = { projector: 10, smartboard: 6, mic: 20, sound: 6, ac: 30, wifi: 40, stage: 2, podium: 8, recording: 3, video: 4 };
  for (const f of (await fields.list(collegeId, 'hall_facility')).items) {
    const n = f.code ? TOTALS[f.code] : undefined;
    if (n !== undefined && f.quantity == null) await attempt(f.label, () => fields.update(collegeId, f.id, { quantity: n }, actor));
  }

  // ── 3. Hall roles (Hall booking category) ──
  step('Hall booking roles');
  const HALL_ROLES = [
    { name: 'Housekeeping', description: 'Cleans and sets up halls before and after bookings' },
    { name: 'Electrician', description: 'Power, lights, AC and projectors in the halls' },
    { name: 'AV Technician', description: 'Mics, sound, recording and video calls for events' },
    { name: 'Security Guard', description: 'Opens, locks and watches the halls during events' },
  ];
  for (const r of HALL_ROLES) {
    if (await prisma.role.findFirst({ where: { collegeId, name: { equals: r.name, mode: 'insensitive' } } })) continue;
    await attempt(r.name, () => createRole(collegeId, { name: r.name, description: r.description, scope: 'OWN', categories: ['hall'], grants: {} }, actor));
  }
  const roleId = async (name: string) => (await prisma.role.findFirstOrThrow({ where: { collegeId, name } })).id;

  // ── 4. Hall staff ──
  step('Hall staff');
  const STAFF = [
    { name: 'Mr. Senthil Kumar R.', initial: 'R', gender: 'MALE', email: 'senthil.r@meridian.edu.in', employeeId: 'MCE-H001', designation: 'Hall Incharge', role: 'Hall Incharge', things: ['INCHARGE'] },
    { name: 'Ms. Revathi P.', initial: 'P', gender: 'FEMALE', email: 'revathi.p@meridian.edu.in', employeeId: 'MCE-H002', designation: 'Hall Incharge', role: 'Hall Incharge', things: ['INCHARGE'] },
    { name: 'Ms. Lakshmi R.', initial: 'R', gender: 'FEMALE', email: 'lakshmi.hk@meridian.edu.in', employeeId: 'MCE-H003', designation: 'Housekeeping Supervisor', role: 'Housekeeping', things: ['CLEANING', 'CHAIRS', 'WATER', 'STAGE'] },
    { name: 'Mr. Ravi K.', initial: 'K', gender: 'MALE', email: 'ravi.hk@meridian.edu.in', employeeId: 'MCE-H004', designation: 'Housekeeping Staff', role: 'Housekeeping', things: ['CLEANING', 'CHAIRS'] },
    { name: 'Mr. Murugan S.', initial: 'S', gender: 'MALE', email: 'murugan.s@meridian.edu.in', employeeId: 'MCE-H005', designation: 'Electrician', role: 'Electrician', things: ['AC', 'LIGHTS', 'PROJECTOR'] },
    { name: 'Mr. Prakash V.', initial: 'V', gender: 'MALE', email: 'prakash.av@meridian.edu.in', employeeId: 'MCE-H006', designation: 'AV Technician', role: 'AV Technician', things: ['MIC', 'SOUND', 'RECORDING', 'PROJECTOR'] },
    { name: 'Mr. Ganesan M.', initial: 'M', gender: 'MALE', email: 'ganesan.m@meridian.edu.in', employeeId: 'MCE-H007', designation: 'Security Guard', role: 'Security Guard', things: ['SECURITY'] },
    { name: 'Mr. Joseph A.', initial: 'A', gender: 'MALE', email: 'joseph.a@meridian.edu.in', employeeId: 'MCE-H008', designation: 'Security Guard', role: 'Security Guard', things: ['SECURITY'] },
  ];
  const hash = await hashPassword(PASSWORD);
  for (const [i, p] of STAFF.entries()) {
    if (!(await prisma.user.findUnique({ where: { email: p.email } }))) {
      await attempt(p.name, async () =>
        createPerson(admin as never, {
          kind: 'STAFF',
          name: p.name,
          initial: p.initial,
          gender: p.gender,
          email: p.email,
          mobile: `98400${String(10001 + i).slice(-5)}`,
          employeeId: p.employeeId,
          designation: p.designation,
          hallThings: p.things,
          roleId: await roleId(p.role),
          sendInvite: false,
          modules: {},
        } as never),
      );
    }
    // Active, with the demo password, so they can sign in and see My duties.
    const u = await prisma.user.findUnique({ where: { email: p.email }, select: { id: true, status: true, accounts: { where: { providerId: 'credential' }, select: { id: true } } } });
    if (!u) continue;
    if (u.status !== 'ACTIVE') await prisma.user.update({ where: { id: u.id }, data: { status: 'ACTIVE', activatedAt: new Date(), emailVerified: true } });
    if (!u.accounts.length) await prisma.account.create({ data: { id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: hash } });
  }
  const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;

  // ── 5. Halls ──
  step('Halls');
  const principalRole = await roleId('Principal');
  const principal = await userId('principal@meridian.edu.in');
  type HallSeed = Record<string, unknown> & { name: string; team: Array<[string, string[]]> };
  const HALLS: HallSeed[] = [
    {
      name: 'Main Auditorium',
      kind: 'AUDITORIUM',
      description: 'The college’s main auditorium — stage, balcony seating and a full sound system. For college-wide events.',
      capacity: 600,
      building: 'Block A',
      floor: 'Ground floor',
      facilities: ['stage', 'mic', 'sound', 'projector', 'ac', 'podium', 'recording', 'wifi'],
      facilityCounts: { stage: 1, mic: 6, sound: 2, projector: 2, ac: 10, podium: 1, recording: 1, wifi: 1 },
      approval: 'APPROVAL',
      advanceDays: 90,
      approvalSteps: [{ kind: 'INCHARGE', userIds: [] }, { kind: 'PEOPLE', userIds: [principal], roleId: principalRole }],
      team: [
        ['senthil.r@meridian.edu.in', ['INCHARGE']],
        ['lakshmi.hk@meridian.edu.in', ['CLEANING', 'STAGE', 'CHAIRS']],
        ['ravi.hk@meridian.edu.in', ['CLEANING']],
        ['murugan.s@meridian.edu.in', ['PROJECTOR', 'AC']],
        ['prakash.av@meridian.edu.in', ['MIC', 'SOUND', 'RECORDING']],
        ['ganesan.m@meridian.edu.in', ['SECURITY']],
      ],
    },
    {
      name: 'Mini Auditorium',
      kind: 'AUDITORIUM',
      description: 'A smaller auditorium for guest lectures, department functions and cultural rehearsals.',
      capacity: 250,
      building: 'Block A',
      floor: '1st floor',
      facilities: ['stage', 'mic', 'sound', 'projector', 'ac', 'podium'],
      facilityCounts: { stage: 1, mic: 4, sound: 1, projector: 1, ac: 6, podium: 1 },
      approval: 'APPROVAL',
      advanceDays: 60,
      approvalSteps: [{ kind: 'INCHARGE', userIds: [] }],
      team: [
        ['revathi.p@meridian.edu.in', ['INCHARGE']],
        ['ravi.hk@meridian.edu.in', ['CLEANING', 'CHAIRS']],
        ['murugan.s@meridian.edu.in', ['PROJECTOR', 'AC']],
        ['prakash.av@meridian.edu.in', ['MIC', 'SOUND']],
        ['joseph.a@meridian.edu.in', ['SECURITY']],
      ],
    },
    {
      name: 'Seminar Hall',
      kind: 'SEMINAR',
      description: 'Tiered seminar hall with a smart board — workshops, paper presentations and seminars.',
      capacity: 120,
      building: 'Block B',
      floor: '2nd floor',
      facilities: ['projector', 'smartboard', 'mic', 'ac', 'wifi', 'podium'],
      facilityCounts: { projector: 1, smartboard: 1, mic: 2, ac: 3, wifi: 1, podium: 1 },
      approval: 'APPROVAL',
      advanceDays: 60,
      approvalSteps: [{ kind: 'HOD', userIds: [] }],
      team: [
        ['latha.s@meridian.edu.in', ['INCHARGE']],
        ['lakshmi.hk@meridian.edu.in', ['CLEANING']],
        ['murugan.s@meridian.edu.in', ['PROJECTOR', 'AC']],
        ['prakash.av@meridian.edu.in', ['MIC']],
      ],
    },
    {
      name: 'Conference Room',
      kind: 'CONFERENCE',
      description: 'Board-room table for 25 with video-call kit — meetings, interviews and reviews.',
      capacity: 25,
      building: 'Admin Block',
      floor: '1st floor',
      facilities: ['video', 'smartboard', 'ac', 'wifi'],
      facilityCounts: { video: 1, smartboard: 1, ac: 2, wifi: 1 },
      approval: 'APPROVAL',
      advanceDays: 30,
      approvalSteps: [{ kind: 'PEOPLE', userIds: [principal], roleId: principalRole }],
      team: [
        ['revathi.p@meridian.edu.in', ['INCHARGE']],
        ['ravi.hk@meridian.edu.in', ['CLEANING']],
        ['murugan.s@meridian.edu.in', ['AC']],
      ],
    },
    {
      name: 'Library Hall',
      kind: 'SEMINAR',
      description: 'Quiet hall next to the library for talks, reading sessions and small seminars. Booked instantly.',
      capacity: 80,
      building: 'Library Block',
      floor: 'Ground floor',
      facilities: ['projector', 'mic', 'ac', 'wifi'],
      facilityCounts: { projector: 1, mic: 1, ac: 2, wifi: 1 },
      approval: 'INSTANT',
      advanceDays: 45,
      approvalSteps: [],
      team: [
        ['senthil.r@meridian.edu.in', ['INCHARGE']],
        ['lakshmi.hk@meridian.edu.in', ['CLEANING']],
        ['joseph.a@meridian.edu.in', ['SECURITY']],
      ],
    },
  ];
  for (const h of HALLS) {
    const { team, ...input } = h;
    let row = await prisma.hall.findFirst({ where: { collegeId, name: h.name }, select: { id: true } });
    if (!row) {
      const made = await attempt(h.name, () => hall.createHall(admin, hall.hallInput.parse({ ...input, active: true })));
      if (!made) continue;
      row = { id: made.id };
      const members: Array<{ userId: string; role: string }> = [];
      for (const [email, things] of team) {
        const u = await userId(email);
        for (const role of things) members.push({ userId: u, role });
      }
      await attempt(`${h.name} team`, () => hall.setTeam(admin, row!.id, hall.teamInput.parse({ members })));
    }
  }

  // ── 6. Bookings (only when the hall has none yet) ──
  step('Bookings');
  const hallId = async (name: string) => (await prisma.hall.findFirstOrThrow({ where: { collegeId, name } })).id;
  // Working days from tomorrow (Sundays skipped), in the college's time zone.
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: college.timezone }));
  const days: string[] = [];
  for (let d = new Date(today); days.length < 10; ) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  type B = { hall: string; day: number; startsAt: string; endsAt: string; title: string; purpose: string; attendees: number; needs: string[]; by: string; approve?: string[]; reject?: { by: string; note: string } };
  const BOOKINGS: B[] = [
    { hall: 'Main Auditorium', day: 1, startsAt: '14:00', endsAt: '17:00', title: 'Techfest 2026 — Inauguration', purpose: 'CSE department symposium opening with the chief guest', attendees: 450, needs: ['mic', 'sound', 'stage', 'chairs', 'projector'], by: 'meena.krishnan@meridian.edu.in', approve: ['senthil.r@meridian.edu.in', 'principal@meridian.edu.in'] },
    { hall: 'Main Auditorium', day: 4, startsAt: '09:00', endsAt: '11:00', title: 'Placement Orientation — Final Year', purpose: 'Season briefing for final-year students', attendees: 500, needs: ['mic', 'projector', 'sound'], by: 'karthik.v@meridian.edu.in' },
    { hall: 'Mini Auditorium', day: 0, startsAt: '10:00', endsAt: '11:00', title: 'Guest Lecture: AI in Industry', purpose: 'Talk by an industry speaker for CSE and AI&DS students', attendees: 180, needs: ['mic', 'projector'], by: 'arvind.m@meridian.edu.in', approve: ['revathi.p@meridian.edu.in'] },
    { hall: 'Mini Auditorium', day: 6, startsAt: '14:00', endsAt: '16:00', title: 'Alumni Interaction', purpose: 'Meet the 2020 batch', attendees: 200, needs: ['mic', 'sound'], by: 'meena.krishnan@meridian.edu.in', reject: { by: 'revathi.p@meridian.edu.in', note: 'Clashes with the internal assessment week — please pick the week after' } },
    { hall: 'Seminar Hall', day: 2, startsAt: '11:15', endsAt: '13:15', title: 'IEEE Student Branch Meetup', purpose: 'Monthly branch meeting and paper discussion', attendees: 90, needs: ['projector', 'mic'], by: 'arvind.m@meridian.edu.in' },
    { hall: 'Seminar Hall', day: 3, startsAt: '09:00', endsAt: '11:00', title: 'Workshop: Embedded Systems', purpose: 'Hands-on workshop for ECE third years', attendees: 100, needs: ['projector'], by: 'senthil.ece@meridian.edu.in' },
    { hall: 'Conference Room', day: 1, startsAt: '15:00', endsAt: '16:00', title: 'Heads of Department Meeting', purpose: 'Monthly academic review', attendees: 15, needs: [], by: 'principal@meridian.edu.in' },
    { hall: 'Conference Room', day: 5, startsAt: '10:00', endsAt: '11:00', title: 'Placement Drive Debrief — Infosys', purpose: 'Review with the company HR team', attendees: 10, needs: [], by: 'karthik.v@meridian.edu.in' },
    { hall: 'Library Hall', day: 0, startsAt: '14:00', endsAt: '16:00', title: 'Book Club & Reading Session', purpose: 'Monthly reading circle', attendees: 50, needs: [], by: 'arvind.m@meridian.edu.in' },
    { hall: 'Library Hall', day: 5, startsAt: '11:15', endsAt: '13:15', title: 'Research Methodology Talk', purpose: 'For PhD scholars and final-year project students', attendees: 70, needs: ['projector', 'mic'], by: 'anitha.civil@meridian.edu.in' },
  ];
  const booked = new Set((await prisma.hallBooking.findMany({ where: { collegeId }, select: { hallId: true } })).map((b) => b.hallId));
  for (const b of BOOKINGS) {
    const hId = await hallId(b.hall);
    if (booked.has(hId)) continue;
    const by = await attempt(`booker ${b.by}`, () => ctxFor(b.by));
    if (!by) continue;
    const made = await attempt(`${b.title}`, () =>
      hall.book(by, hall.bookingInput.parse({ hallId: hId, date: days[b.day]!, startsAt: b.startsAt, endsAt: b.endsAt, title: b.title, purpose: b.purpose, attendees: b.attendees, needs: b.needs })),
    );
    if (!made) continue;
    const id = (await prisma.hallBooking.findFirstOrThrow({ where: { collegeId, hallId: hId, title: b.title }, orderBy: { createdAt: 'desc' }, select: { id: true } })).id;
    for (const email of b.approve ?? []) await attempt(`${b.title} approve (${email})`, async () => hall.decide(await ctxFor(email), id, hall.decideInput.parse({ decision: 'APPROVE' })));
    if (b.reject) await attempt(`${b.title} reject`, async () => hall.decide(await ctxFor(b.reject!.by), id, hall.decideInput.parse({ decision: 'REJECT', note: b.reject!.note })));
  }

  // ── 7. Academic calendar (only when the college has none yet) ──
  step('Academic calendar');
  if (!(await prisma.collegeCalendarEntry.count({ where: { collegeId } }))) {
    const ENTRIES = [
      { type: 'EVENT', title: 'Techfest 2026', fromDate: '2026-10-22', toDate: '2026-10-23', note: 'CSE department symposium — inauguration in the Main Auditorium' },
      { type: 'EVENT', title: 'Internal Assessment — Week 1', fromDate: '2026-10-28', toDate: '2026-10-31', note: 'CIA-1 for all years' },
      { type: 'HOLIDAY', title: 'Deepavali', fromDate: '2026-11-08', toDate: '2026-11-09', note: null, blocks: true },
      { type: 'EVENT', title: 'Founders’ Day', fromDate: '2026-11-14', toDate: '2026-11-14', note: 'Morning assembly and awards' },
      { type: 'VACATION', title: 'Semester break', fromDate: '2026-12-21', toDate: '2027-01-03', note: 'Odd semester ends', blocks: true },
    ];
    for (const e of ENTRIES) await attempt(e.title, () => createCalendarEntry(collegeId, calendarInput.parse(e), actor));
  }

  // ── Summary ──
  const halls = await prisma.hall.findMany({ where: { collegeId }, select: { name: true, _count: { select: { bookings: true } } }, orderBy: { name: 'asc' } });
  const states = await prisma.hallBooking.groupBy({ by: ['status'], where: { collegeId }, _count: { _all: true } });
  console.log('\nHalls:', halls.map((h) => `${h.name} (${h._count.bookings} bookings)`).join(', '));
  console.log('Bookings by status:', states.map((s) => `${s.status} ${s._count._all}`).join(', '));
  console.log(`Hall staff sign in with ${PASSWORD}: ${STAFF.map((s) => s.email).join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
