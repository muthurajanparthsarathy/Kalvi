/**
 * Seed — one Placement Hub drive with a full workspace: Acme Software, B.E. CSE 2023–2027, two rounds.
 *  - 120 final-year students with approved registrations: 96 CSE (most eligible; some miss on SSLC, CGPA or
 *    arrears, two have no SSLC mark) and 24 from ECE, EEE, MECH and IT (not eligible).
 *  - Eligibility comes from the real rules (eligibility.ts `evaluate`), so a later drive save agrees with it.
 *  - Eligible students are already invited (no invitation goes out on the next save); responses, approvals and
 *    round results are mixed — round 1 and 2 published, a few round 2 drafts.
 * Emails use the reserved `.test` domain, so nothing sent to these students can ever be delivered.
 */
import type { Prisma } from '@prisma/client';
import { evaluate, headline, readCriteria } from '../src/modules/placement/eligibility.js';
import { derived, profileSchema, readProfile } from '../src/modules/placement/profile.js';

const DOMAIN = 'students.meridian.test';
const R1_PUBLISHED = '2026-10-07T11:00:00.000Z';
const R2_PUBLISHED = '2026-10-09T06:30:00.000Z';

// Its own seeded sequence, so the rest of the seed doesn't shift when this changes.
let state = 20261009;
const rnd = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0), state / 4294967296);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const between = (a: number, b: number, dp = 1) => Number((a + rnd() * (b - a)).toFixed(dp));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const at = (iso: string, plusMinutes = 0) => new Date(new Date(iso).getTime() + plusMinutes * 60_000);

const FEMALE = ['Aishwarya', 'Akshaya', 'Anitha', 'Anusha', 'Bhavana', 'Brindha', 'Charulatha', 'Deepa', 'Dharshini', 'Divya', 'Gayathri', 'Harini', 'Hemalatha', 'Indhu', 'Janani', 'Jayashree', 'Kaviya', 'Keerthana', 'Kowsalya', 'Lakshmi', 'Madhumitha', 'Malini', 'Meena', 'Monisha', 'Nandhini', 'Nithya', 'Pavithra', 'Priya', 'Preethi', 'Ramya', 'Revathi', 'Sandhya', 'Sangeetha', 'Saranya', 'Shalini', 'Sindhu', 'Sneha', 'Sowmya', 'Subhashini', 'Swathi', 'Tamilselvi', 'Thenmozhi', 'Uma', 'Vaishnavi', 'Varsha', 'Vidhya', 'Yamini', 'Yazhini', 'Abinaya', 'Archana', 'Asha', 'Devika', 'Ishwarya', 'Kalaivani', 'Logeshwari', 'Mythili', 'Pooja', 'Rithika', 'Sahana', 'Shruthi'];
const MALE = ['Aakash', 'Abdul', 'Adithya', 'Ajay', 'Arjun', 'Arun', 'Ashwin', 'Balaji', 'Bharath', 'Dinesh', 'Ganesh', 'Gokul', 'Gowtham', 'Hari', 'Harish', 'Jagan', 'Karthikeyan', 'Kishore', 'Krishna', 'Lokesh', 'Madhan', 'Manoj', 'Mohan', 'Naveen', 'Nithin', 'Pradeep', 'Prakash', 'Pranav', 'Praveen', 'Rahul', 'Rajesh', 'Ram', 'Ravi', 'Sanjay', 'Santhosh', 'Saravanan', 'Sathish', 'Senthil', 'Shankar', 'Siddharth', 'Sriram', 'Surya', 'Tharun', 'Vasanth', 'Venkatesh', 'Vignesh', 'Vijay', 'Vimal', 'Vinoth', 'Yuvaraj', 'Akhil', 'Dhanush', 'Elango', 'Ilango', 'Kamal', 'Mukesh', 'Nagaraj', 'Prabhu', 'Ragav', 'Selvam'];
const INITIALS = ['A', 'B', 'C', 'D', 'G', 'J', 'K', 'M', 'N', 'P', 'R', 'S', 'T', 'V'];
const SCHOOLS = ['DAV', 'PSBB', 'Chettinad Vidyashram', 'Velammal', 'SBOA', 'Kendriya Vidyalaya', 'St. Joseph’s'];
const CITIES = ['Chennai', 'Coimbatore', 'Madurai', 'Trichy', 'Salem', 'Erode', 'Vellore', 'Tirunelveli'];
const STREETS = ['Anna Salai', 'Gandhi Road', 'Nehru Street', 'Kamarajar Salai', 'Bharathi Nagar'];
const LANGS = ['Java', 'Python', 'C++', 'JavaScript', 'TypeScript', 'Go', 'C'];
const REJECT_REASONS = ['Attendance below 75%', 'Already placed in a dream offer', 'Disciplinary hold', 'Did not attend the pre-placement talk'];
/** Where each student lands against the drive's criteria (SSLC ≥ 90, CGPA ≥ 7, at most 2 arrears, B.E. CSE 2023). */
type Kind = 'meets' | 'lowSslc' | 'lowCgpa' | 'arrears' | 'noSslc' | 'otherDept';
const ROLL_CODE: Record<string, string> = { CSE: 'CS', ECE: 'EC', EEE: 'EE', MECH: 'ME', IT: 'IT' };

const emptyHigher = { applicable: false, collegeName: '', degree: '', department: '', graduationYear: '', semesters: [] };

/** A placement profile whose marks fall on the intended side of each criterion. */
function profileFor(kind: Kind, roll: string, degree: string, dept: string) {
  const sslc = kind === 'noSslc' ? null : kind === 'lowSslc' ? between(78, 89.4) : between(90.2, 98.8);
  const hslc = between(78, 97.5);
  const cgpa = kind === 'lowCgpa' ? between(5.9, 6.8, 2) : between(7.2, 9.5, 2);
  const gpas = Array.from({ length: 6 }, () => Math.min(10, Math.max(5, cgpa + between(-0.4, 0.4, 2))));
  const arrears = kind === 'arrears' ? int(3, 4) : rnd() < 0.15 ? int(1, 2) : 0;
  const latest = (i: number) => arrears > 0 && i === gpas.length - 1;
  return {
    basic: { dob: `2005-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`, panNo: '', address: `${int(2, 180)}, ${pick(STREETS)}, ${pick(CITIES)}`, summary: '', aadhaarNo: '' },
    education: {
      pg: emptyHigher,
      diploma: emptyHigher,
      ug: {
        applicable: true, collegeName: 'Meridian College', degree, department: dept, graduationYear: '2027',
        semesters: gpas.map((g, i) => ({ uid: `s${i + 1}${roll.toLowerCase()}`, semNo: String(i + 1), gpa: g.toFixed(2), status: 'Marks received', hasArrear: latest(i), currentArrears: latest(i) ? String(arrears) : '', totalArrears: latest(i) ? String(arrears) : '' })),
      },
      hslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: '2023', totalMarks: '600', marksObtained: String(Math.round(hslc * 6)), percentage: String(hslc) },
      sslc: { applicable: true, schoolName: pick(SCHOOLS), yearOfPassing: '2021', totalMarks: '500', marksObtained: sslc === null ? '' : String(Math.round(sslc * 5)), percentage: sslc === null ? '' : String(sslc) },
    },
    professional: { skills: { tools: ['Git'], softSkills: ['Teamwork'], otherSkills: [], areasOfInterest: [], programmingLanguages: [...new Set([pick(LANGS), pick(LANGS)])] }, internships: [], otherProjects: [], academicProjects: [] },
    certifications: { links: { github: '', linkedin: '', portfolio: '' }, online: [], offline: [], achievements: [], employability: [], otherAssessments: [] },
  };
}

export async function seedAcmeDrive(db: Prisma.TransactionClient, collegeId: string) {
  const one = <T,>(v: T | null | undefined, what: string): T => {
    if (v == null) throw new Error(`seedAcmeDrive: ${what} not found`);
    return v;
  };
  const season = one(await db.placementSeason.findFirst({ where: { collegeId, status: 'ACTIVE' } }), 'active placement season');
  const staffId = one(await db.user.findFirst({ where: { collegeId, name: 'Karthik V.' }, select: { id: true } }), 'Karthik V.').id;
  const studentRoleId = one(await db.role.findFirst({ where: { collegeId, key: 'student' }, select: { id: true } }), 'student role').id;
  const degrees = await db.degree.findMany({ where: { collegeId }, select: { id: true, shortName: true, level: true } });
  const departments = await db.department.findMany({ where: { collegeId }, select: { id: true, code: true, degreeId: true } });
  const batches = await db.batch.findMany({ where: { collegeId }, select: { id: true, label: true, degreeId: true, admissionYear: true } });
  const sections = await db.section.findMany({ where: { collegeId }, select: { id: true, name: true, departmentId: true, batchId: true } });
  const dept = (code: string) => one(departments.find((x) => x.code === code), `department ${code}`);
  const final = (degreeId: string) => one(batches.find((x) => x.degreeId === degreeId && x.admissionYear === 2023), 'the 2023 batch');
  const cse = dept('CSE');
  const cseBatch = final(cse.degreeId!);
  // Labels exactly as the server words its reasons (drives.ts labelsFor).
  const L = {
    batch: (id: string) => { const b = batches.find((x) => x.id === id); return b ? `${degrees.find((g) => g.id === b.degreeId)?.shortName} ${b.label}` : 'Unknown batch'; },
    degree: (id: string) => degrees.find((x) => x.id === id)?.shortName ?? 'Unknown degree',
    department: (id: string) => departments.find((x) => x.id === id)?.code ?? 'Unknown department',
  };

  // Reuse the college's Acme Software company if it already has one.
  const company =
    (await db.placementCompany.findFirst({ where: { collegeId, name: 'Acme Software' } })) ??
    (await db.placementCompany.create({
      data: {
        collegeId, name: 'Acme Software', about: 'Product company building developer tools.', industries: ['Software'], industry: 'Software', website: 'https://acme.example.com',
        contacts: [{ uid: 'acmehr01', name: 'Nisha Raghavan', designation: 'Campus recruitment lead', primaryEmail: 'nisha.r@acme.example.com', primaryPhone: '+91 98400 12345', secondaryEmail: '', secondaryPhone: '', isPrimary: true }],
        contactName: 'Nisha Raghavan', primaryEmail: 'nisha.r@acme.example.com', primaryPhone: '+91 98400 12345', city: 'Chennai', state: 'Tamil Nadu', country: 'India', createdById: staffId, createdAt: at('2026-09-25T05:00:00Z'),
      },
    }));
  const criteria = {
    batchIds: [cseBatch.id], degreeIds: [cse.degreeId], departmentIds: [cse.id],
    sslc: { start: '90', op: 'gte', end: '' }, hsslc: { start: '', op: '', end: '' }, diplomaCgpa: { start: '', op: '', end: '' }, overallCgpa: { start: '7', op: 'gte', end: '' },
    arrears: { notConcerned: false, consider: true, currentSem: 'Yes', history: 'Yes', maxArrears: '2' }, tests: [],
  };
  const rounds = [
    { no: 1, name: 'Online test', description: 'Aptitude and coding', duration: '90 minutes', schedule: { date: '2026-10-06', startTime: '10:00', endTime: '11:30', mode: 'Offline (On campus)', venue: 'Main block, Lab 3', link: '', instructions: 'Bring your college ID card', status: 'SCHEDULED', notifiedAt: '2026-10-03T09:00:00.000Z' }, resultsPublishedAt: R1_PUBLISHED },
    { no: 2, name: 'Technical interview', description: 'DSA and projects', duration: '45 minutes', schedule: { date: '2026-10-08', startTime: '09:30', endTime: '16:30', mode: 'Online', venue: '', link: 'https://meet.acme.example.com/campus-tech', instructions: 'Keep your camera on and your resume handy', status: 'SCHEDULED', notifiedAt: '2026-10-07T12:00:00.000Z' }, resultsPublishedAt: R2_PUBLISHED },
  ];
  const drive = await db.placementDrive.create({
    data: {
      collegeId, company: company.name, companyId: company.id, roles: ['Graduate Engineer Trainee'], role: 'Graduate Engineer Trainee',
      driveDate: at('2026-10-05T00:00:00Z'), heldUntil: at('2026-10-16T00:00:00Z'), venue: 'Chennai', status: 'OPEN', departmentCodes: ['CSE'],
      driveMode: 'Hybrid', driveType: 'Full-time', about: 'Product company building developer tools. Graduate Engineer Trainees join the platform team after a 3-month bootcamp.',
      criteria, criteriaVersion: 1, rounds, targetCount: 20, createdById: staffId, createdAt: at('2026-10-01T05:50:00Z'),
    },
  });
  const rules = readCriteria(drive.criteria);

  // Who: 96 CSE (shuffled kinds), then 24 from other departments.
  const kinds: Kind[] = [...Array<Kind>(80).fill('meets'), ...Array<Kind>(8).fill('lowSslc'), ...Array<Kind>(4).fill('lowCgpa'), ...Array<Kind>(2).fill('arrears'), ...Array<Kind>(2).fill('noSslc')];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!];
  }
  const plan: Array<{ code: string; kind: Kind; n: number }> = kinds.map((kind, i) => ({ code: 'CSE', kind, n: i }));
  for (const [code, count] of [['ECE', 8], ['EEE', 4], ['MECH', 4], ['IT', 8]] as const) for (let i = 0; i < count; i++) plan.push({ code, kind: 'otherDept', n: i });

  const names = new Set<string>();
  const tally = { students: 0, eligible: 0, accepted: 0, approved: 0, finalSelected: 0 };
  for (const s of plan) {
    const dp = dept(s.code);
    const degree = one(degrees.find((g) => g.id === dp.degreeId), 'degree');
    const batch = final(dp.degreeId!);
    const own = sections.filter((x) => x.departmentId === dp.id && x.batchId === batch.id).sort((a, b) => a.name.localeCompare(b.name));
    const section = own.length ? own[s.n % own.length]! : null;
    const roll = `23${ROLL_CODE[s.code]}${201 + s.n}`;
    const female = rnd() < 0.5;
    let name = '';
    do name = `${pick(female ? FEMALE : MALE)} ${pick(INITIALS)}.`;
    while (names.has(name));
    names.add(name);

    const profile = profileSchema.parse(profileFor(s.kind, roll, degree.shortName, dp.code));
    const pg = degree.level === 'PG';
    const marks = derived(readProfile(profile, pg), pg);
    const ev = evaluate({ batchId: batch.id, degreeId: dp.degreeId, departmentId: dp.id, pgStudent: pg }, readProfile(profile, pg), rules, L);

    const user = await db.user.create({
      data: {
        collegeId, name, initial: name.split(' ')[1]!.replace('.', ''), email: `${name.split(' ')[0]!.toLowerCase()}.${roll.toLowerCase()}@${DOMAIN}`, emailVerified: true,
        kind: 'STUDENT', status: 'ACTIVE', rollNumber: roll, gender: female ? 'FEMALE' : 'MALE', mobile: `+91 9${int(1000, 9999)} ${int(10000, 99999)}`,
        degreeId: dp.degreeId, departmentId: dp.id, sectionId: section?.id ?? null, batchId: batch.id, admissionYear: 2023,
        invitedAt: at('2026-09-01T06:30:00Z'), activatedAt: at('2026-09-02T05:00:00Z', int(0, 3000)), lastActiveAt: at('2026-10-08T05:00:00Z', int(0, 1400)), createdAt: at('2026-08-28T05:00:00Z'),
      },
    });
    await db.userRole.create({ data: { collegeId, userId: user.id, roleId: studentRoleId } });
    await db.moduleAccess.createMany({ data: ['placement', 'lms'].map((moduleKey) => ({ collegeId, userId: user.id, moduleKey, enabled: true, source: 'role_default' })) });
    const registered = at('2026-09-10T06:00:00Z', int(0, 14_000));
    const participation = await db.placementParticipation.create({
      data: {
        collegeId, seasonId: season.id, userId: user.id, status: 'APPROVED', respondedAt: at('2026-09-02T06:00:00Z', int(0, 4000)), responseSource: 'WEB_PORTAL', actorId: user.id,
        registeredAt: registered, verifiedAt: at(registered.toISOString(), 1440), verifiedById: staffId, approvedAt: at(registered.toISOString(), 2880), approvedById: staffId, createdAt: at('2026-09-01T06:30:00Z'),
      },
    });
    await db.placementRegistration.create({
      data: {
        collegeId, participationId: participation.id, profile: profile as unknown as Prisma.InputJsonValue, step: 4, reviewStatus: 'APPROVED',
        cgpa: marks.overallCgpa, tenthPct: marks.sslcPct, twelfthPct: marks.hslcPct, activeBacklogs: marks.arrears.current, preferredRoles: ['Software engineer'],
        confirmedAt: registered, detailsReviewedAt: at(registered.toISOString(), 1440), detailsReviewedById: staffId, approvedAt: at(registered.toISOString(), 2880), approvedById: staffId,
      },
    });

    // The drive: eligible students were invited; most answered, staff reviewed many, the approved sat the rounds.
    const eligible = ev.result === 'ELIGIBLE';
    const a = rnd();
    const response = !eligible ? 'PENDING' : a < 0.62 ? 'ACCEPTED' : a < 0.75 ? 'DECLINED' : 'PENDING';
    const b = rnd();
    const staffStatus = response !== 'ACCEPTED' ? 'PENDING' : b < 0.72 ? 'APPROVED' : b < 0.82 ? 'REJECTED' : 'PENDING';
    const results: Record<string, Record<string, string>> = {};
    if (staffStatus === 'APPROVED' && rnd() < 0.95) {
      const sel = rnd() < 0.68;
      const r1 = sel ? 'SELECTED' : 'NOT_SELECTED';
      results['1'] = { result: r1, notified: r1, score: String(sel ? int(62, 96) : int(28, 58)), remarks: sel ? pick(['Good', 'Strong aptitude', 'Clear logic', '']) : pick(['Below cut-off', 'Incomplete', '']), updatedAt: R1_PUBLISHED };
      if (sel) {
        const c = rnd();
        const sel2 = rnd() < 0.55;
        const r2 = sel2 ? 'SELECTED' : 'NOT_SELECTED';
        const mark = { result: r2, score: String(sel2 ? int(65, 95) : int(30, 60)), remarks: sel2 ? pick(['Solid DSA', 'Good projects', 'Confident', '']) : pick(['Needs DSA practice', 'Weak fundamentals', '']) };
        if (c < 0.7) results['2'] = { ...mark, notified: r2, updatedAt: R2_PUBLISHED };
        else if (c < 0.85) results['2'] = { ...mark, updatedAt: '2026-10-09T08:00:00.000Z' }; // a draft, not published yet
        if (c < 0.7 && sel2) tally.finalSelected++;
      }
    }
    const invitedAt = at('2026-10-01T06:00:00Z', int(0, 90));
    await db.placementDriveCandidate.create({
      data: {
        collegeId, driveId: drive.id, participationId: participation.id, userId: user.id,
        eligibility: ev.result, reasons: ev.reasons as unknown as Prisma.InputJsonValue, reason: headline(ev.reasons), criteriaVersion: drive.criteriaVersion, evaluatedAt: invitedAt,
        inviteStatus: eligible ? 'SENT' : 'NOT_INVITED', invitedAt: eligible ? invitedAt : null,
        response, respondedAt: response === 'PENDING' ? null : at('2026-10-01T08:00:00Z', int(0, 2800)),
        staffStatus, staffReason: staffStatus === 'REJECTED' ? pick(REJECT_REASONS) : null,
        reviewedAt: staffStatus === 'PENDING' ? null : at('2026-10-03T05:00:00Z', int(0, 1400)), reviewedById: staffStatus === 'PENDING' ? null : staffId,
        results: results as Prisma.InputJsonValue, createdAt: invitedAt,
      },
    });
    tally.students++;
    if (eligible) tally.eligible++;
    if (response === 'ACCEPTED') tally.accepted++;
    if (staffStatus === 'APPROVED') tally.approved++;
  }
  await db.placementDrive.update({ where: { id: drive.id }, data: { appliedCount: tally.accepted } });
  return { driveId: drive.id, ...tally };
}
