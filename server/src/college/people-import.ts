import { activateQuietly } from '../services/invites.js';
import { degreeFromName, ensureDegree, ensureDepartment, structureChanged } from './structure.js';
import type { Prisma } from '@prisma/client';
import Papa from 'papaparse';
import { z } from 'zod';
import { forTenant, prisma } from '../db/prisma.js';
import { positionOf } from '../core/academic.js';
import { audit } from '../core/audit.js';
import { notify, usersWithRoles } from '../core/notifications.js';
import { enabledModules } from '../core/permissions/access.js';
import { deriveBatch } from '../lib/batch.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';
import { normHeader, readTable } from '../lib/table-file.js';
import { storage, tenantKey } from '../services/storage.js';
import { enqueue } from '../jobs/runner.js';
import type { RequestContext } from '../middleware/context.js';
import { emitPeopleChanged } from './people.js';
import { needStudentSeats, studentLicence } from '../core/licence.js';

/**
 * Bulk upload (People → Students / Staff → Bulk upload). The flow:
 *   upload   an Excel, CSV or PDF list is read into rows (lib/table-file) and its columns matched to our fields;
 *   validate every row is checked against Academic structure and existing accounts — problems are grouped with
 *            one-click fixes, and the whole list comes back row by row (ready / needs a fix / left out);
 *   apply    the rows the user kept are added with their details only — the default role for their kind, if the college
 *            has one; other roles are given in Roles & access — and the notifications chosen (sign-in invites, a welcome
 *            note, a note to their HODs / class advisors). Undo works for 15 minutes.
 */
type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };

export const FIELDS = {
  STUDENT: [
    {
      key: 'rollNumber',
      label: 'Roll number',
      required: true,
      aliases: ['roll', 'roll no', 'roll number', 'register number', 'register no', 'reg no', 'regno', 'registration number', 'university number'],
    },
    { key: 'name', label: 'Student name', required: true, aliases: ['name', 'student name', 'full name', 'name of the student'] },
    { key: 'initial', label: 'Initial', required: false, aliases: ['initial', 'initials'] },
    { key: 'email', label: 'Email', required: true, aliases: ['email', 'email address', 'email id', 'e mail', 'mail', 'mail id'] },
    { key: 'mobile', label: 'Mobile', required: false, aliases: ['mobile', 'phone', 'mobile number', 'mobile no', 'phone number', 'phone no', 'contact', 'contact number'] },
    { key: 'gender', label: 'Gender', required: true, aliases: ['gender', 'sex'] },
    { key: 'degree', label: 'Degree', required: true, aliases: ['degree', 'programme', 'program', 'course'] },
    { key: 'department', label: 'Department', required: true, aliases: ['department', 'dept', 'branch', 'department code', 'dept code'] },
    { key: 'section', label: 'Section', required: false, aliases: ['section', 'sec', 'class section'] },
    { key: 'admissionYear', label: 'Admission year', required: true, aliases: ['admission year', 'year of admission', 'admission', 'joining year', 'year of joining', 'batch year', 'year'] },
  ],
  FACULTY: [
    { key: 'employeeId', label: 'Employee ID', required: false, aliases: ['employee id', 'emp id', 'staff id', 'employee code', 'emp code', 'staff code', 'employee number', 'id'] },
    { key: 'name', label: 'Name', required: true, aliases: ['name', 'full name', 'faculty name', 'staff name', 'name of the staff'] },
    { key: 'email', label: 'Email', required: true, aliases: ['email', 'email address', 'email id', 'e mail', 'mail', 'mail id'] },
    { key: 'mobile', label: 'Mobile', required: false, aliases: ['mobile', 'phone', 'mobile number', 'mobile no', 'phone number', 'contact', 'contact number'] },
    { key: 'gender', label: 'Gender', required: false, aliases: ['gender', 'sex'] },
    { key: 'degree', label: 'Degree', required: false, aliases: ['degree', 'programme'] },
    { key: 'department', label: 'Department', required: false, aliases: ['department', 'dept', 'department code', 'dept code'] },
    { key: 'designation', label: 'Designation', required: false, aliases: ['designation', 'title', 'post', 'position'] },
    { key: 'type', label: 'Type', required: true, aliases: ['type', 'staff type', 'teaching', 'teaching or non teaching', 'teaching non teaching'] },
    { key: 'employment', label: 'Employment', required: true, aliases: ['employment', 'employment type', 'full time or part time', 'full time part time', 'job type', 'work type'] },
  ],
} as const;
type Kind = keyof typeof FIELDS;

const norm = normHeader;
/** Every column name we recognise — finds the header row in a file (S.No columns are recognised, then ignored). */
const known = (kind: Kind) => new Set([...FIELDS[kind].flatMap((f) => [f.label, ...f.aliases]), 's no', 'sl no', 'sr no', 'serial no', 'serial number'].map(norm));

function lev(a: string, b: string) {
  const m = a.length;
  const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)] as number[]);
  for (let j = 1; j <= n; j++) d[0]![j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m]![n]!;
}

function parseCsv(text: string) {
  const p = Papa.parse<Record<string, string>>(text.replace(/^﻿/, '').trim(), { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
  return { headers: (p.meta.fields ?? []).filter(Boolean), rows: p.data };
}

export async function uploadImport(ctx: Ctx, file: { buffer: Buffer; originalname: string }, kind: Kind) {
  const table = await readTable(file, known(kind));
  const { headers, rows } = table;
  const mapping: Record<string, string> = {};
  for (const f of FIELDS[kind]) {
    const h = headers.find((x) => norm(x) === norm(f.label)) ?? headers.find((x) => (f.aliases as readonly string[]).includes(norm(x)));
    if (h && !Object.values(mapping).includes(h)) mapping[f.key] = h;
  }
  // The rows are kept as CSV whatever came in, so checking and adding read one format.
  const csv = Papa.unparse({ fields: headers, data: rows.map((r) => headers.map((h) => r[h] ?? '')) });
  const key = tenantKey(ctx.collegeId, 'imports', `${file.originalname.replace(/\.[^.]+$/, '')}.csv`);
  await storage.put(key, Buffer.from(csv, 'utf8'), 'text/csv');
  const job = await prisma.importJob.create({
    data: {
      collegeId: ctx.collegeId,
      kind: `people:${kind}`,
      fileKey: key,
      fileName: file.originalname,
      status: 'UPLOADED',
      headers,
      mapping,
      rowCount: rows.length,
      summary: { source: table.source, detail: table.detail ?? null },
      createdById: ctx.userId,
      createdAt: clock.now(),
    },
  });
  return {
    importId: job.id,
    kind,
    fileName: file.originalname,
    source: table.source,
    detail: table.detail ?? null,
    headers,
    sample: rows.slice(0, 5),
    rowCount: rows.length,
    mapping,
    fields: FIELDS[kind],
  };
}

type Fixes = Record<string, Record<string, string>>; // field → { badValue → replacement ('' = clear) }
/** Columns that can be filled in on the page — one value for everyone without it, or a value for one person. */
export const FILLABLE: Record<Kind, string[]> = { STUDENT: ['degree', 'department', 'admissionYear', 'section', 'gender'], FACULTY: ['type', 'employment', 'degree', 'department', 'designation', 'gender'] };
export const validateInput = z.object({
  mapping: z.record(z.string(), z.string()),
  fixes: z.record(z.string(), z.record(z.string(), z.string())).default({}),
  /** One value for every row without its own — a column that isn't in the file, or empty cells: field → value. */
  defaults: z.record(z.string(), z.string().trim().max(80)).default({}),
  /** Values set for one person in the list: row number → field → value. */
  cells: z.record(z.string(), z.record(z.string(), z.string().trim().max(120))).default({}),
});
type Inputs = z.infer<typeof validateInput>;

/** fix = blocks the row until fixed here · skip = can't be added (already in Kalvi, duplicate, example) · note = added anyway. */
type Tone = 'fix' | 'skip' | 'note';
type Issue = {
  key: string;
  field: string;
  tone: Tone;
  title: string;
  detail: string;
  rows: number[];
  value?: string;
  suggestion?: { label: string; value: string } | null;
  options?: Array<{ label: string; value: string }>;
};
type Valid = {
  row: number;
  kind: 'STUDENT' | 'FACULTY' | 'STAFF';
  name: string;
  initial: string | null;
  email: string;
  mobile: string | null;
  gender: 'FEMALE' | 'MALE' | 'OTHER' | null;
  rollNumber: string | null;
  employeeId: string | null;
  designation: string | null;
  degreeId: string | null;
  departmentId: string | null;
  sectionId: string | null;
  admissionYear: number | null;
  batchLabel: string | null;
  batchId?: string;
  employment: 'FULL_TIME' | 'PART_TIME' | null;
  /** Staff: a degree / department named in the file that the college doesn't have yet — made when they're added. */
  newDegree: string | null;
  newDepartment: string | null;
};
/** One row of the file as the review list shows it (values after fixes). */
export type ListRow = {
  row: number;
  name: string;
  initial: string;
  code: string;
  email: string;
  mobile: string;
  gender: string;
  degree: string;
  department: string;
  departmentName: string | null;
  section: string;
  year: string;
  batch: string | null;
  designation: string;
  /** Staff: Teaching / Non-teaching, Full time / Part time (as shown). */
  type: string;
  employment: string;
  state: 'ready' | 'fix' | 'skip';
  notes: string[];
  /** The issue keys behind `notes` (sample-row, email-exists, dept-XYZ …). */
  keys: string[];
  /** Fields filled from the value for everyone / set for this person on the page. */
  filled: string[];
  edited: string[];
};

const SKIP_KEYS = new Set(['sample-row', 'email-exists', 'email-dup', 'roll-exists', 'roll-dup', 'emp-exists', 'emp-dup']);

async function loadContext(collegeId: string) {
  const db = forTenant(collegeId);
  const [degrees, departments, sections, batches, roles, enabled] = await Promise.all([
    db.degree.findMany(),
    db.department.findMany(),
    db.section.findMany(),
    db.batch.findMany(),
    db.role.findMany({ select: { id: true, key: true, name: true, group: true, personKind: true, moduleKey: true } }),
    enabledModules(collegeId),
  ]);
  return { degrees, departments, sections, batches, roles, enabled };
}

/** Validate every row against the structure; group problems with one-click fixes; list every row with its state. */
async function analyse(ctx: Ctx, jobId: string, input: Inputs) {
  const { mapping, fixes } = input;
  const job = await prisma.importJob.findFirst({ where: { id: jobId, collegeId: ctx.collegeId } });
  if (!job || !job.kind.startsWith('people:')) throw errors.notFound('Upload');
  const kind = job.kind.split(':')[1] as Kind;
  const { rows } = parseCsv((await storage.get(job.fileKey)).toString('utf8'));
  const s = await loadContext(ctx.collegeId);
  const fields = FIELDS[kind];
  const fill = new Set(FILLABLE[kind]);
  // Degree / department names the college doesn't have yet (Dynamic fields) are made on adding — a student's department
  // under their degree (needs Academic structure → Create).
  const allowNew = ctx.access.perms.has('core.structure.create');
  /** Where a row's value comes from: set for this person › the file (after fixes) › the value for everyone. */
  const source = (r: Record<string, string>, f: string, n: number): { v: string; from: 'cell' | 'file' | 'default' } => {
    const cell = fill.has(f) ? input.cells[String(n)]?.[f] : undefined;
    if (cell !== undefined) return { v: cell.trim(), from: 'cell' };
    const raw = (mapping[f] ? (r[mapping[f]!] ?? '') : '').trim();
    const fx = fixes[f];
    const v = fx && raw in fx ? fx[raw]! : raw;
    if (!v && fill.has(f) && input.defaults[f]) return { v: input.defaults[f]!, from: 'default' };
    return { v, from: 'file' };
  };
  const get = (r: Record<string, string>, f: string, n: number) => source(r, f, n).v;
  const filled: Record<string, number> = {};

  // Only look up the values present in the file (not every account on the platform).
  const fileEmails = rows.map((r, i) => get(r, 'email', i + 2).toLowerCase()).filter(Boolean);
  const fileRolls = rows.map((r, i) => get(r, 'rollNumber', i + 2).toUpperCase()).filter(Boolean);
  const fileEmp = rows.map((r, i) => get(r, 'employeeId', i + 2).toUpperCase()).filter(Boolean);
  const existingEmails = new Set((await prisma.user.findMany({ where: { email: { in: fileEmails } }, select: { email: true } })).map((u) => u.email));
  const existingRolls = new Set((await prisma.user.findMany({ where: { collegeId: ctx.collegeId, rollNumber: { in: fileRolls } }, select: { rollNumber: true } })).map((u) => u.rollNumber!));
  const existingEmp = new Set((await prisma.user.findMany({ where: { collegeId: ctx.collegeId, employeeId: { in: fileEmp } }, select: { employeeId: true } })).map((u) => u.employeeId!));

  const issues = new Map<string, Issue>();
  const rowKeys = new Map<number, string[]>();
  const add = (key: string, base: Omit<Issue, 'rows' | 'key'>, row: number) => {
    const i = issues.get(key) ?? { key, ...base, rows: [] };
    i.rows.push(row);
    issues.set(key, i);
    rowKeys.set(row, [...(rowKeys.get(row) ?? []), key]);
  };
  const seenEmail = new Map<string, number>();
  const seenRoll = new Map<string, number>();
  const seenEmp = new Map<string, number>();
  const valid: Valid[] = [];
  const list: ListRow[] = [];

  // Only the columns that say who someone is must be in the file — the rest can be filled in on the page.
  const missingMapped = fields.filter((f) => f.required && !mapping[f.key] && !fill.has(f.key));
  rows.forEach((r, idx) => {
    const n = idx + 2; // header is row 1
    const name = get(r, 'name', n);
    const email = get(r, 'email', n).toLowerCase();
    const code = (kind === 'STUDENT' ? get(r, 'rollNumber', n) : get(r, 'employeeId', n)).toUpperCase();
    const out: ListRow = {
      row: n,
      name,
      initial: get(r, 'initial', n),
      code,
      email,
      mobile: get(r, 'mobile', n),
      gender: get(r, 'gender', n),
      degree: get(r, 'degree', n),
      department: get(r, 'department', n).toUpperCase(),
      departmentName: null,
      section: get(r, 'section', n).toUpperCase(),
      year: get(r, 'admissionYear', n),
      batch: null,
      designation: get(r, 'designation', n),
      type: get(r, 'type', n),
      employment: get(r, 'employment', n),
      state: 'ready',
      notes: [],
      keys: [],
      filled: [],
      edited: [],
    };
    for (const f of fill) {
      const from = source(r, f, n).from;
      if (from === 'default') {
        out.filled.push(f);
        filled[f] = (filled[f] ?? 0) + 1;
      } else if (from === 'cell') out.edited.push(f);
    }
    list.push(out);
    let bad = false;
    for (const f of missingMapped) {
      add(`unmapped-${f.key}`, { field: f.key, tone: 'fix', title: `${f.label} isn’t matched to a column`, detail: 'Match a column to it in step 2, or no row can be added' }, n);
      bad = true;
    }
    if (missingMapped.length) return;
    // The sample's example rows (example.com addresses) only show how to fill the sheet.
    if (/@example\.(com|org|net)$/.test(email)) {
      add('sample-row', { field: 'email', tone: 'skip', title: 'Example rows from the sample', detail: 'Left out — they only show how to fill the sheet' }, n);
      return;
    }
    if (!name || name.length < 2) {
      add('name-missing', { field: 'name', tone: 'fix', title: 'Missing name', detail: 'Add the name in the file and upload it again' }, n);
      bad = true;
    }
    if (!z.string().email().safeParse(email).success) {
      add('email-invalid', { field: 'email', tone: 'fix', title: 'Missing or wrong email', detail: 'Each person signs in with their email — fix it in the file and upload again' }, n);
      bad = true;
    } else if (existingEmails.has(email)) {
      add('email-exists', { field: 'email', tone: 'skip', title: 'Already in Kalvi', detail: 'This email already has an account — left out, not added twice' }, n);
      bad = true;
    } else if (seenEmail.has(email)) {
      add('email-dup', { field: 'email', tone: 'skip', title: 'Same email twice in the file', detail: 'Only the first row with it is added' }, n);
      bad = true;
    } else seenEmail.set(email, n);

    const mobileRaw = get(r, 'mobile', n).replace(/[^\d]/g, '');
    const mobileOk = !!mobileRaw && /^(91)?[6-9]\d{9}$/.test(mobileRaw);
    if (mobileRaw && !mobileOk) add('mobile-invalid', { field: 'mobile', tone: 'note', title: 'Mobile number looks wrong', detail: 'Added without a mobile — fix it later in People' }, n);
    if (mobileOk) out.mobile = `+91 ${mobileRaw.slice(-10, -5)} ${mobileRaw.slice(-5)}`;

    let gender: Valid['gender'] = null;
    const g = get(r, 'gender', n).toLowerCase();
    if (g) {
      gender = ['f', 'female', 'woman', 'girl'].includes(g) ? 'FEMALE' : ['m', 'male', 'man', 'boy'].includes(g) ? 'MALE' : ['o', 'other', 'others', 'transgender'].includes(g) ? 'OTHER' : null;
      if (!gender)
        add(
          `gender-${g}`,
          {
            field: 'gender',
            tone: kind === 'STUDENT' ? 'fix' : 'note',
            title: `Unknown gender “${get(r, 'gender', n)}”`,
            detail: kind === 'STUDENT' ? 'Use Female, Male or Other' : 'Added without a gender — or pick one',
            value: get(r, 'gender', n),
            options: ['Female', 'Male', 'Other'].map((x) => ({ label: x, value: x })),
          },
          n,
        );
      else out.gender = gender === 'FEMALE' ? 'Female' : gender === 'MALE' ? 'Male' : 'Other';
    }
    if (kind === 'STUDENT' && !gender) {
      if (!g) add('gender-missing', { field: 'gender', tone: 'fix', title: 'Missing gender', detail: 'Set it for everyone below, or per person' }, n);
      bad = true;
    }

    // Degree + department from the structure (codes or names). New ones may be named (Dynamic fields names, like the Add
    // person form): they're made when the person is added — a department under the degree given, or (staff) on its own.
    const degVal = get(r, 'degree', n);
    const deptRaw = get(r, 'department', n).trim();
    const deptVal = deptRaw.toUpperCase();
    let degree = degVal ? (s.degrees.find((d) => [d.code, d.shortName, d.name].some((x) => norm(x) === norm(degVal))) ?? null) : null;
    let newDegree: string | null = null;
    let newDepartment: string | null = null;
    // No degree given: a department code that only one degree has is enough.
    if (!degVal && deptVal) {
      const only = s.departments.filter((d) => d.code === deptVal || norm(d.name) === norm(deptVal));
      if (only.length === 1) degree = s.degrees.find((d) => d.id === only[0]!.degreeId) ?? null;
    }
    if (degVal && !degree && allowNew) {
      newDegree = degVal.trim();
      out.degree = newDegree;
      add(`degree-new-${norm(newDegree)}`, { field: 'degree', tone: 'note', title: `New degree “${newDegree}”`, detail: 'Added to the college when you add them' }, n);
    } else if (degVal && !degree) {
      const best = s.degrees.map((d) => ({ d, score: Math.min(lev(norm(degVal), norm(d.shortName)), lev(norm(degVal), norm(d.code))) })).sort((a, b) => a.score - b.score)[0];
      add(
        `degree-${degVal}`,
        {
          field: 'degree',
          tone: 'fix',
          title: `Unknown degree “${degVal}”`,
          detail: 'Not in Academic structure',
          value: degVal,
          suggestion: best && best.score <= 3 ? { label: `Use ${best.d.shortName}`, value: best.d.shortName } : null,
          options: s.degrees.map((d) => ({ label: d.shortName, value: d.shortName })),
        },
        n,
      );
      bad = true;
    } else if (!degree && kind === 'STUDENT') {
      add('degree-missing', { field: 'degree', tone: 'fix', title: 'Missing degree', detail: 'Set it for everyone below, or per person' }, n);
      bad = true;
    }
    if (degree) out.degree = degree.shortName;
    const deptCandidates = newDegree ? [] : s.departments.filter((d) => !degree || d.degreeId === degree.id);
    const dept = deptVal ? deptCandidates.find((d) => d.code === deptVal || norm(d.name) === norm(deptVal)) : null;
    if (!dept && deptVal && allowNew && (kind !== 'STUDENT' || degree || newDegree)) {
      newDepartment = deptRaw;
      out.department = deptRaw;
      out.departmentName = deptRaw;
      const under = degree?.shortName ?? newDegree;
      add(`dept-new-${norm(under ?? '')}-${norm(deptRaw)}`, { field: 'department', tone: 'note', title: `New department “${deptRaw}”${under ? ` in ${under}` : ''}`, detail: under ? 'Added to the college when you add them' : 'Added on its own (no degree) when you add them' }, n);
    } else if (!dept && (kind === 'STUDENT' || deptVal)) {
      if (!deptVal) {
        add('dept-missing', { field: 'department', tone: 'fix', title: 'Missing department', detail: 'Set it for everyone below, or per person' }, n);
      } else {
        const best = deptCandidates.map((d) => ({ d, score: Math.min(lev(deptVal, d.code), d.code.startsWith(deptVal) || deptVal.startsWith(d.code) ? 1 : 9) })).sort((a, b) => a.score - b.score)[0];
        add(
          `dept-${deptVal}`,
          {
            field: 'department',
            tone: 'fix',
            title: `Unknown department “${deptVal}”`,
            detail: degree ? `Not a ${degree.shortName} department` : 'Not in Academic structure',
            value: deptVal,
            suggestion: best && best.score <= 2 ? { label: `Use ${best.d.code}`, value: best.d.code } : null,
            options: deptCandidates.map((d) => ({ label: d.code, value: d.code })),
          },
          n,
        );
      }
      bad = true;
    }
    if (dept) {
      out.department = dept.code;
      out.departmentName = dept.name;
    }

    let batchLabel: string | null = null;
    let admissionYear: number | null = null;
    let sectionId: string | null = null;
    let staffKind: 'FACULTY' | 'STAFF' = 'FACULTY';
    let employment: Valid['employment'] = null;
    if (kind === 'STUDENT') {
      if (!/^[A-Z0-9-]{3,20}$/.test(code)) {
        add('roll-missing', { field: 'rollNumber', tone: 'fix', title: 'Missing or wrong roll number', detail: 'Letters, digits and dashes — fix it in the file and upload again' }, n);
        bad = true;
      } else if (existingRolls.has(code)) {
        add('roll-exists', { field: 'rollNumber', tone: 'skip', title: 'Roll number already used', detail: 'Someone in this college has it — left out' }, n);
        bad = true;
      } else if (seenRoll.has(code)) {
        add('roll-dup', { field: 'rollNumber', tone: 'skip', title: 'Same roll number twice in the file', detail: 'Only the first row with it is added' }, n);
        bad = true;
      } else seenRoll.set(code, n);
      const yRaw = get(r, 'admissionYear', n);
      const y = Number(yRaw.slice(0, 4));
      const ay = clock.year();
      if (!yRaw) {
        add('year-missing', { field: 'admissionYear', tone: 'fix', title: 'Missing batch (admission year)', detail: 'Set it for everyone below, or per person' }, n);
        bad = true;
      } else if (!y || y < ay - 7 || y > ay + 1) {
        const years = Array.from({ length: 9 }, (_, i) => String(ay + 1 - i));
        add(
          `year-${yRaw}`,
          {
            field: 'admissionYear',
            tone: 'fix',
            title: `Admission year “${yRaw}” is out of range`,
            detail: `A 4-digit year from ${ay - 7} to ${ay + 1}`,
            value: yRaw,
            options: years.map((v) => ({ label: v, value: v })),
          },
          n,
        );
        bad = true;
      } else if (degree || newDegree) {
        admissionYear = y;
        // A new degree's years from its name (Master 2, B.E. / B.Tech 4 …), as it'll be made.
        batchLabel = deriveBatch(y, degree?.durationYears ?? degreeFromName(newDegree!).durationYears).label;
        out.batch = batchLabel;
      }
      const secVal = get(r, 'section', n).toUpperCase();
      if (secVal && dept && degree && admissionYear) {
        const batch = s.batches.find((b) => b.degreeId === degree.id && b.admissionYear === admissionYear);
        // Each semester has its own sections: this one's, or — until it has its own — the last before it.
        const named = batch ? s.sections.filter((x) => x.departmentId === dept.id && x.batchId === batch.id && x.name === secVal) : [];
        const now = batch ? positionOf(batch, degree.durationYears).semester || 1 : 1;
        const sec = named.filter((x) => x.semester <= now).sort((a, b) => b.semester - a.semester)[0] ?? named[0] ?? null;
        if (!sec)
          add(
            `sec-${dept.code}-${batchLabel}-${secVal}`,
            {
              field: 'section',
              tone: 'note',
              title: `No section ${secVal} in ${dept.code} ${batchLabel}`,
              detail: 'Added without a section — or add the section in Academic structure first',
              value: secVal,
              suggestion: { label: 'Leave section empty', value: '' },
            },
            n,
          );
        else sectionId = sec.id;
      }
    } else {
      if (code && !/^[A-Z0-9-]{2,20}$/.test(code)) {
        add('emp-invalid', { field: 'employeeId', tone: 'fix', title: 'Employee ID looks wrong', detail: 'Letters, digits and dashes only' }, n);
        bad = true;
      } else if (code && existingEmp.has(code)) {
        add('emp-exists', { field: 'employeeId', tone: 'skip', title: 'Employee ID already used', detail: 'Someone in this college has it — left out' }, n);
        bad = true;
      } else if (code && seenEmp.has(code)) {
        add('emp-dup', { field: 'employeeId', tone: 'skip', title: 'Same employee ID twice in the file', detail: 'Only the first row with it is added' }, n);
        bad = true;
      } else if (code) seenEmp.set(code, n);
      // Teaching / Non-teaching and Full time / Part time — from the file, or set for everyone / per person on the page.
      const typeVal = norm(get(r, 'type', n));
      const TYPE = new Map([['teaching', 'FACULTY'], ['faculty', 'FACULTY'], ['non teaching', 'STAFF'], ['nonteaching', 'STAFF'], ['non teaching staff', 'STAFF'], ['staff', 'STAFF']] as const);
      const k = TYPE.get(typeVal as never);
      if (k) {
        staffKind = k;
        out.type = k === 'STAFF' ? 'Non-teaching' : 'Teaching';
      } else {
        const typeOptions = ['Teaching', 'Non-teaching'].map((x) => ({ label: x, value: x }));
        if (!typeVal) add('type-missing', { field: 'type', tone: 'fix', title: 'Missing type (teaching or non-teaching)', detail: 'Set it for everyone below, or per person' }, n);
        else add(`type-${typeVal}`, { field: 'type', tone: 'fix', title: `Unknown type “${get(r, 'type', n)}”`, detail: 'Use Teaching or Non-teaching', value: get(r, 'type', n), options: typeOptions }, n);
        bad = true;
      }
      const empVal = norm(get(r, 'employment', n));
      const EMP = new Map([['full time', 'FULL_TIME'], ['fulltime', 'FULL_TIME'], ['full', 'FULL_TIME'], ['ft', 'FULL_TIME'], ['part time', 'PART_TIME'], ['parttime', 'PART_TIME'], ['part', 'PART_TIME'], ['pt', 'PART_TIME']] as const);
      const e = EMP.get(empVal as never);
      if (e) {
        employment = e;
        out.employment = e === 'PART_TIME' ? 'Part time' : 'Full time';
      } else {
        const empOptions = ['Full time', 'Part time'].map((x) => ({ label: x, value: x }));
        if (!empVal) add('employment-missing', { field: 'employment', tone: 'fix', title: 'Missing employment (full time or part time)', detail: 'Set it for everyone below, or per person' }, n);
        else add(`employment-${empVal}`, { field: 'employment', tone: 'fix', title: `Unknown employment “${get(r, 'employment', n)}”`, detail: 'Use Full time or Part time', value: get(r, 'employment', n), options: empOptions }, n);
        bad = true;
      }
    }
    if (!bad) {
      valid.push({
        row: n,
        kind: kind === 'STUDENT' ? 'STUDENT' : staffKind,
        name,
        initial: get(r, 'initial', n) || null,
        email,
        mobile: mobileOk ? out.mobile : null,
        gender,
        rollNumber: kind === 'STUDENT' ? code : null,
        employeeId: kind !== 'STUDENT' ? code || null : null,
        designation: kind !== 'STUDENT' ? get(r, 'designation', n) || null : null,
        degreeId: degree?.id ?? dept?.degreeId ?? null,
        departmentId: dept?.id ?? null,
        sectionId,
        admissionYear,
        batchLabel,
        employment,
        newDegree,
        newDepartment,
      });
    }
  });
  const okRows = new Set(valid.map((v) => v.row));
  for (const out of list) {
    const keys = rowKeys.get(out.row) ?? [];
    out.state = okRows.has(out.row) ? 'ready' : keys.some((k) => SKIP_KEYS.has(k)) ? 'skip' : 'fix';
    out.notes = keys.map((k) => issues.get(k)!.title);
    out.keys = keys;
  }
  const groups = [...issues.values()].sort((a, b) => ({ fix: 0, note: 1, skip: 2 })[a.tone] - { fix: 0, note: 1, skip: 2 }[b.tone] || b.rows.length - a.rows.length);
  return { job, kind, rows: rows.length, valid, groups, list, filled, skippedRows: rows.length - valid.length, ctx: s };
}

export async function validateImport(ctx: Ctx, id: string, input: z.infer<typeof validateInput>) {
  const a = await analyse(ctx, id, input);
  await prisma.importJob.update({
    where: { id },
    data: {
      mapping: input.mapping,
      status: a.job.status === 'DONE' ? 'DONE' : 'VALIDATED',
      summary: { ...(a.job.summary as object), fixes: input.fixes, valid: a.valid.length, skipped: a.skippedRows } as Prisma.InputJsonValue,
    },
  });
  const batches = new Map<string, number>();
  for (const v of a.valid) if (v.batchLabel) batches.set(v.batchLabel, (batches.get(v.batchLabel) ?? 0) + 1);
  return {
    rows: a.rows,
    valid: a.valid.length,
    skipped: a.skippedRows,
    groups: a.groups.map((g) => ({ ...g, count: g.rows.length, rows: g.rows.slice(0, 12) })),
    batches: [...batches.entries()].map(([label, count]) => ({ label, count })).sort((x, y) => y.label.localeCompare(x.label)),
    list: a.list,
    /** How many rows each value for everyone filled. */
    filled: a.filled,
    /** Student licences: the limit (null: none set), students now, and how many more fit. */
    licence: a.kind === 'STUDENT' ? await studentLicence(ctx.collegeId) : null,
  };
}

export const applyInput = validateInput.extend({
  sendInvites: z.boolean().default(true),
  /** Row numbers the user unticked in the list. */
  exclude: z.array(z.number().int().min(1)).max(10_000).default([]),
  /** In-app note to the HODs (and, for students, class advisors) of their departments. */
  notifyHeads: z.boolean().default(false),
  /** In-app welcome note for each new person. */
  welcome: z.boolean().default(false),
});

export async function applyImport(ctx: Ctx, id: string, input: z.infer<typeof applyInput>) {
  const a = await analyse(ctx, id, input);
  if (a.job.status === 'DONE') throw errors.conflict('This file was already added');
  const left = new Set(input.exclude);
  const chosen = a.valid.filter((v) => !left.has(v.row));
  if (!chosen.length) throw errors.badRequest(a.valid.length ? 'Tick at least one person to add' : 'Nothing to add — fix the rows first');
  // The student licence: all of them fit, or none are added.
  await needStudentSeats(ctx.collegeId, chosen.filter((v) => v.kind === 'STUDENT').length);
  const db = forTenant(ctx.collegeId);
  const { roles, enabled } = a.ctx;
  // Details only: each person gets the college's default role for their kind, if it has one (Roles & access gives others).
  const baseFor = (kind: Valid['kind']) => roles.find((r) => r.personKind === kind && !r.moduleKey) ?? null;
  const studentUpload = a.kind === 'STUDENT';
  const roleOf = new Map(chosen.map((v) => [v.row, baseFor(v.kind)] as const));
  const now = clock.now();

  // New degrees / departments named for staff: made once each, then everyone named with them gets them.
  const made = new Map<string, string>();
  const structureActor = { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'import' as const };
  for (const v of chosen) {
    if (v.newDegree) {
      const k = `degree:${norm(v.newDegree)}`;
      if (!made.has(k)) made.set(k, (await ensureDegree(ctx.collegeId, v.newDegree, structureActor, true)).id);
      v.degreeId = made.get(k)!;
    }
    if (v.newDepartment) {
      const k = `dept:${v.degreeId ?? ''}:${norm(v.newDepartment)}`;
      if (!made.has(k)) made.set(k, (await ensureDepartment(ctx.collegeId, v.degreeId, v.newDepartment, structureActor)).id);
      v.departmentId = made.get(k)!;
    }
  }

  // Modules hear about new degrees once, after all of them are made.
  if ([...made.keys()].some((k) => k.startsWith('degree:'))) await structureChanged(ctx.collegeId, structureActor);

  // Derive missing batches first (batches are never typed) — each degree's intake once, however many rows share it.
  const degrees = await db.degree.findMany();
  const batches = new Map((await db.batch.findMany({ select: { id: true, degreeId: true, admissionYear: true } })).map((b) => [`${b.degreeId}:${b.admissionYear}`, b.id]));
  const links = new Set<string>();
  for (const v of chosen) {
    if (!v.admissionYear || !v.degreeId) continue;
    const deg = degrees.find((d) => d.id === v.degreeId)!;
    const b = deriveBatch(v.admissionYear, deg.durationYears);
    const k = `${deg.id}:${b.admissionYear}`;
    if (!batches.has(k)) batches.set(k, (await db.batch.create({ data: { collegeId: ctx.collegeId, degreeId: deg.id, ...b, status: positionOf(b, deg.durationYears).status } })).id);
    v.batchId = batches.get(k)!;
    if (v.departmentId) links.add(`${v.departmentId}:${v.batchId}`);
  }
  // Each department runs its batches (linked together).
  if (links.size)
    await prisma.departmentBatch.createMany({ data: [...links].map((l) => ({ collegeId: ctx.collegeId, departmentId: l.split(':')[0]!, batchId: l.split(':')[1]! })), skipDuplicates: true });

  const created: Array<{ id: string; v: Valid }> = [];
  const CHUNK = 200;
  for (let i = 0; i < chosen.length; i += CHUNK) {
    const chunk = chosen.slice(i, i + CHUNK);
    await db.$transaction(
      async (tx) => {
        for (const v of chunk) {
          const u = await tx.user.create({
            data: {
              collegeId: ctx.collegeId,
              kind: v.kind,
              name: v.name,
              initial: v.initial,
              email: v.email,
              mobile: v.mobile,
              gender: v.gender,
              rollNumber: v.rollNumber,
              employeeId: v.employeeId,
              designation: v.designation,
              employment: v.employment,
              degreeId: v.degreeId,
              departmentId: v.departmentId,
              sectionId: v.sectionId,
              batchId: v.batchId ?? null,
              admissionYear: v.admissionYear,
              status: 'NOT_INVITED',
              createdAt: now,
            },
          });
          created.push({ id: u.id, v });
        }
      },
      { timeout: 60_000 },
    );
  }
  const ids = created.map((c) => c.id);
  // Their section starts their history (for its semester).
  await db.sectionStudent.createMany({
    data: created.flatMap(({ id: userId, v }) => {
      const sec = v.sectionId ? a.ctx.sections.find((x) => x.id === v.sectionId) : undefined;
      return sec ? [{ collegeId: ctx.collegeId, userId, sectionId: sec.id, semester: sec.semester }] : [];
    }),
    skipDuplicates: true,
  });
  // The default role for their kind, when the college has one.
  await db.userRole.createMany({
    data: created.flatMap(({ id: userId, v }) => (roleOf.get(v.row) ? [{ collegeId: ctx.collegeId, userId, roleId: roleOf.get(v.row)!.id, departmentId: v.departmentId }] : [])),
    skipDuplicates: true,
  });
  // Every module starts off: the admin adds them inside each module (its People page), which turns it on.
  await db.moduleAccess.createMany({
    data: ids.flatMap((userId) => enabled.map((moduleKey) => ({ collegeId: ctx.collegeId, userId, moduleKey, enabled: false, source: 'not_added' }))),
    skipDuplicates: true,
  });

  // Notifications
  const noun = (n: number) => (studentUpload ? (n === 1 ? 'student' : 'students') : n === 1 ? 'staff member' : 'staff');
  let welcomed = 0;
  if (input.welcome) {
    const college = await prisma.college.findUnique({ where: { id: ctx.collegeId }, select: { name: true } });
    for (const [home, group] of [
      ['/me', created.filter((c) => c.v.kind === 'STUDENT')],
      ['/home', created.filter((c) => c.v.kind !== 'STUDENT')],
    ] as const) {
      if (!group.length) continue;
      await notify({
        collegeId: ctx.collegeId,
        userIds: group.map((c) => c.id),
        eventKey: 'people.welcome',
        title: `Welcome to ${college?.name ?? 'Kalvi'}`,
        body: 'Your Kalvi account is ready — check your details and finish your profile.',
        href: home,
      });
      welcomed += group.length;
    }
  }
  const told = new Set<string>();
  if (input.notifyHeads) {
    const href = `/people?recent=1${studentUpload ? '' : '&group=staff'}&upload=${id}`;
    const byDept = new Map<string, typeof created>();
    for (const c of created) if (c.v.departmentId) byDept.set(c.v.departmentId, [...(byDept.get(c.v.departmentId) ?? []), c]);
    const depts = await db.department.findMany({ where: { id: { in: [...byDept.keys()] } }, select: { id: true, code: true, hodId: true } });
    const advisors = studentUpload
      ? await db.section.findMany({ where: { id: { in: [...new Set(created.map((c) => c.v.sectionId).filter((x): x is string => !!x))] } }, select: { id: true, advisorId: true } })
      : [];
    for (const d of depts) {
      const people = byDept.get(d.id)!;
      const heads = new Set(
        [d.hodId, ...(await usersWithRoles(ctx.collegeId, ['hod'], d.id)), ...advisors.filter((x) => people.some((c) => c.v.sectionId === x.id)).map((x) => x.advisorId)].filter(
          (x): x is string => !!x && x !== ctx.userId && !ids.includes(x),
        ),
      );
      if (!heads.size) continue;
      const batches = [...new Set(people.map((c) => c.v.batchLabel).filter(Boolean))];
      await notify({
        collegeId: ctx.collegeId,
        userIds: [...heads],
        eventKey: 'people.imported',
        title: `${people.length} new ${noun(people.length)} in ${d.code}`,
        body: `Added by ${ctx.user.name} from ${a.job.fileName}${batches.length ? ` · ${batches.join(', ')}` : ''}`,
        href,
      });
      heads.forEach((h) => told.add(h));
    }
  }

  const roleCounts = new Map<string, number>();
  for (const c of created) {
    const r = roleOf.get(c.v.row);
    if (r) roleCounts.set(r.name, (roleCounts.get(r.name) ?? 0) + 1);
  }
  const summary = {
    ...(a.job.summary as object),
    added: created.length,
    skipped: a.rows - created.length,
    leftOut: left.size,
    createdIds: ids,
    fixes: input.fixes,
    invites: input.sendInvites ? created.length : 0,
    welcomed,
    headsTold: told.size,
    roles: Object.fromEntries(roleCounts),
  };
  await prisma.importJob.update({ where: { id }, data: { status: 'DONE', mapping: input.mapping, summary: summary as unknown as Prisma.InputJsonValue } });
  const actor = { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'import' as const };
  await audit(actor, {
    action: 'import',
    entityType: 'people',
    entityId: id,
    summary: `added ${created.length} ${studentUpload ? 'students' : 'staff'} from ${a.job.fileName}${summary.skipped ? `, ${summary.skipped} left out` : ''}`,
    after: {
      file: a.job.fileName,
      added: created.length,
      skipped: summary.skipped,
      roles: summary.roles,
      invites: summary.invites,
      welcomed,
      headsTold: told.size,
    },
  });
  // Testing (DEFAULT_PASSWORD): no invites → everyone added is active with the default password, no email.
  if (!input.sendInvites && ids.length) await activateQuietly(ids, actor);
  // Invites go out a minute later so an Undo can cancel them.
  if (input.sendInvites && ids.length)
    await enqueue({
      type: 'people.invites.send',
      collegeId: ctx.collegeId,
      dedupeKey: `import-invites:${id}`,
      payload: { collegeId: ctx.collegeId, userIds: ids, actorId: ctx.userId, actorName: ctx.user.name },
      runAt: clock.addHours(now, 1 / 60),
    });
  await emitPeopleChanged(ctx.collegeId, ids, actor);
  return {
    added: created.length,
    skipped: summary.skipped,
    invitesQueued: summary.invites,
    welcomed,
    headsTold: told.size,
    roles: [...roleCounts.entries()].map(([name, count]) => ({ name, count })),
  };
}

/**
 * Where an upload stands — the page asks when adding didn't answer (a dropped connection): DONE with what was added, or
 * still being added.
 */
export async function importStatus(ctx: Ctx, id: string) {
  const job = await prisma.importJob.findFirst({ where: { id, collegeId: ctx.collegeId }, select: { status: true, summary: true } });
  if (!job) throw errors.notFound('Upload');
  const s = (job.summary ?? {}) as { added?: number; leftOut?: number; invites?: number; welcomed?: number; headsTold?: number; roles?: Record<string, number> };
  return {
    status: job.status,
    added: s.added ?? 0,
    invitesQueued: s.invites ?? 0,
    welcomed: s.welcomed ?? 0,
    headsTold: s.headsTold ?? 0,
    roles: Object.entries(s.roles ?? {}).map(([name, count]) => ({ name, count })),
  };
}

/** Undo an upload within 15 minutes: removes the people it added (and anything modules created for them). */
export async function undoImport(ctx: Ctx, id: string) {
  const job = await prisma.importJob.findFirst({ where: { id, collegeId: ctx.collegeId, status: 'DONE' } });
  if (!job) throw errors.notFound('Upload');
  if (clock.nowMs() - job.updatedAt.getTime() > 15 * 60_000) throw errors.conflict('Undo works for 15 minutes after an upload');
  const ids = ((job.summary as { createdIds?: string[] }).createdIds ?? []) as string[];
  const active = await prisma.user.count({ where: { id: { in: ids }, status: 'ACTIVE' } });
  if (active) throw errors.conflict(`${active} of them already signed in — remove them one by one in People`);
  await prisma.job.updateMany({ where: { dedupeKey: `import-invites:${id}`, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  await prisma.notification.deleteMany({ where: { collegeId: ctx.collegeId, eventKey: 'people.imported', href: { endsWith: `upload=${id}` } } });
  const del = await prisma.user.deleteMany({ where: { id: { in: ids }, collegeId: ctx.collegeId } });
  await prisma.importJob.update({ where: { id }, data: { status: 'FAILED', summary: { ...(job.summary as object), undone: true } as Prisma.InputJsonValue } });
  await audit(
    { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'import' },
    { action: 'import.undone', entityType: 'people', entityId: id, summary: `undid the upload of ${del.count} people` },
  );
  return { removed: del.count };
}

export function template(kind: Kind) {
  const cols = FIELDS[kind].map((f) => f.label);
  const sample =
    kind === 'STUDENT'
      ? ['26CS001', 'Sample Student', 'A', 'sample.student@example.com', '98400 11111', 'Female', 'B.E.', 'CSE', 'A', String(clock.year())]
      : ['EMP001', 'Sample Staff', 'sample.staff@example.com', '98400 22222', 'Female', 'B.E.', 'CSE', 'Assistant Professor', 'Faculty'];
  return `${cols.join(',')}\n${sample.join(',')}\n`;
}
