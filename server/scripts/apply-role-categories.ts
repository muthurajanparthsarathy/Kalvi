/**
 * Dev only: Meridian's role categories and role names from the college's role table (2026-10-21).
 *   npm run demo:role-categories -w server        (safe to run again)
 *
 * Categories — only these show (codes kept, so roles already in them keep their access):
 *   Administration (institution — sees everyone) · Academic Management (academic) · Department Management (department)
 *   · Teaching Staff (teaching) · Non-Teaching Staff (non_teaching) · Placement Department (placement)
 *   · Facility Management (hall) · Event Management (events). LMS, Leave and Hostel are archived.
 * Role names: the table's names in their category; HOD and Faculty keep their categories and get the new one too;
 * names not in the table stay, in the closest category.
 * Roles: HOD, Faculty and Non-teaching staff get the new category; missing roles from the table are created with the
 * permissions of the closest existing role (Roles & access → edit to fine-tune). Role groups follow the new names.
 */
import { prisma } from '../src/db/prisma.js';
import { loadModules } from '../src/core/modules/registry.js';
import { syncPermissionCatalog } from '../src/core/permissions/engine.js';
import { categoryNames, categoriesOf, groupForCategories } from '../src/college/fields.js';
import { createRole, roleCreate } from '../src/college/roles.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to change role categories in production.');
  process.exit(1);
}

/** The categories, in order. */
const CATEGORIES: Array<{ code: string; label: string }> = [
  { code: 'institution', label: 'Administration' },
  { code: 'academic', label: 'Academic Management' },
  { code: 'department', label: 'Department Management' },
  { code: 'teaching', label: 'Teaching Staff' },
  { code: 'non_teaching', label: 'Non-Teaching Staff' },
  { code: 'placement', label: 'Placement Department' },
  { code: 'hall', label: 'Facility Management' },
  { code: 'events', label: 'Event Management' },
];
const ARCHIVE = ['lms', 'leave', 'hostel'];

/** The table: each role name and its category. */
const TABLE: Record<string, string[]> = {
  institution: ['Principal', 'Vice Principal', 'College Admin', 'Administrative Officer'],
  academic: ['Dean', 'Academic Coordinator', 'Controller of Examinations'],
  department: ['HOD', 'Deputy HOD', 'Department Coordinator'],
  teaching: ['Professor', 'Associate Professor', 'Assistant Professor', 'Lecturer', 'Faculty'],
  non_teaching: ['Office Staff', 'Lab Assistant', 'Lab Technician', 'Library Staff', 'IT Support'],
  placement: ['Placement Officer', 'Placement Coordinator', 'Department Placement Coordinator'],
  hall: ['Facility Manager', 'Hall Manager', 'Maintenance Staff'],
  events: ['Event Coordinator', 'Faculty Coordinator', 'Student Event Organizer'],
};
/** These keep their categories and get the table's one as well. */
const KEEP_AND_ADD = new Set(['HOD', 'Faculty']);
/** Names not in the table that had no category: the closest one. (Names with categories already keep them.) */
const OTHERS: Record<string, string[]> = {
  'Accounts Officer': ['institution'],
  'Admission Officer': ['institution'],
  'Office Superintendent': ['institution'],
  Director: ['institution'],
  'Exam Cell Coordinator': ['academic'],
  Mentor: ['teaching'],
  Librarian: ['non_teaching'],
  'Non-teaching staff': ['non_teaching'],
};
/** Existing roles that get the table's category on top of theirs. */
const ROLE_ADD: Record<string, string> = { HOD: 'department', Faculty: 'teaching', 'Non-teaching staff': 'non_teaching' };
/** Roles to create: name → the role whose permissions it starts with, and its categories. */
const NEW_ROLES: Array<{ name: string; from: string; categories: string[] }> = [
  { name: 'Vice Principal', from: 'Principal', categories: ['institution'] },
  { name: 'Dean', from: 'Principal', categories: ['academic'] },
  { name: 'Academic Coordinator', from: 'Faculty', categories: ['academic'] },
  { name: 'Controller of Examinations', from: 'Faculty', categories: ['academic'] },
  { name: 'Deputy HOD', from: 'HOD', categories: ['institution', 'placement', 'department'] },
  { name: 'Department Coordinator', from: 'Faculty', categories: ['department'] },
  { name: 'Professor', from: 'Faculty', categories: ['teaching'] },
  { name: 'Associate Professor', from: 'Faculty', categories: ['teaching'] },
  { name: 'Assistant Professor', from: 'Faculty', categories: ['teaching'] },
  { name: 'Lecturer', from: 'Faculty', categories: ['teaching'] },
  { name: 'Office Staff', from: 'Non-teaching staff', categories: ['non_teaching'] },
  { name: 'Lab Assistant', from: 'Non-teaching staff', categories: ['non_teaching'] },
  { name: 'Lab Technician', from: 'Non-teaching staff', categories: ['non_teaching'] },
  { name: 'Library Staff', from: 'Non-teaching staff', categories: ['non_teaching'] },
  { name: 'IT Support', from: 'Non-teaching staff', categories: ['non_teaching'] },
  { name: 'Department Placement Coordinator', from: 'Placement Coordinator', categories: ['placement'] },
  { name: 'Facility Manager', from: 'Hall Manager', categories: ['hall'] },
  { name: 'Maintenance Staff', from: 'Hall support staff', categories: ['hall'] },
  { name: 'Faculty Coordinator', from: 'Event Coordinator', categories: ['events'] },
];
/** Old category labels → new, for roles listed by group without a category of their own. */
const OLD_GROUP: Record<string, string> = {
  Institution: 'Administration',
  Academic: 'Academic Management',
  Placement: 'Placement Department',
  'Hall booking': 'Facility Management',
  Events: 'Event Management',
};

async function main() {
  await loadModules();
  await syncPermissionCatalog();
  const college = await prisma.college.findUniqueOrThrow({ where: { code: 'MCE' }, select: { id: true } });
  const collegeId = college.id;
  const priya = await prisma.user.findUniqueOrThrow({ where: { email: 'priya.raman@meridian.edu.in' }, select: { id: true, name: true } });
  const actor = { collegeId, actorId: priya.id, actorName: priya.name, source: 'web' as const };

  // ── 1. Categories ──
  for (const [i, c] of CATEGORIES.entries()) {
    const row = await prisma.fieldOption.findFirst({ where: { collegeId, kind: 'role_category', code: c.code } });
    if (row) await prisma.fieldOption.update({ where: { id: row.id }, data: { label: c.label, archivedAt: null, sortOrder: i } });
    else await prisma.fieldOption.create({ data: { collegeId, kind: 'role_category', code: c.code, label: c.label, sortOrder: i, createdById: priya.id } });
    console.log(`  category ${c.code} → ${c.label}${row ? '' : ' (new)'}`);
  }
  const archived = await prisma.fieldOption.updateMany({ where: { collegeId, kind: 'role_category', code: { in: ARCHIVE }, archivedAt: null }, data: { archivedAt: new Date() } });
  await prisma.fieldOption.updateMany({ where: { collegeId, kind: 'role_category', code: { in: ARCHIVE } }, data: { sortOrder: 100 } });
  console.log(`  archived ${archived.count} (${ARCHIVE.join(', ')})`);

  // ── 2. Role names ──
  const names = await prisma.fieldOption.findMany({ where: { collegeId, kind: 'role_name' } });
  const byLabel = new Map(names.map((n) => [n.label.toLowerCase(), n]));
  const setName = async (label: string, categories: string[]) => {
    const row = byLabel.get(label.toLowerCase());
    if (row) await prisma.fieldOption.update({ where: { id: row.id }, data: { categories, archivedAt: null } });
    else byLabel.set(label.toLowerCase(), await prisma.fieldOption.create({ data: { collegeId, kind: 'role_name', label, categories, sortOrder: byLabel.size, createdById: priya.id } }));
  };
  for (const [code, list] of Object.entries(TABLE))
    for (const label of list) {
      const had = byLabel.get(label.toLowerCase())?.categories ?? [];
      await setName(label, KEEP_AND_ADD.has(label) ? [...new Set([...had, code])] : [code]);
    }
  for (const [label, cats] of Object.entries(OTHERS)) if (byLabel.has(label.toLowerCase())) await setName(label, cats);
  console.log(`  role names: ${Object.values(TABLE).flat().length} from the table, ${Object.keys(OTHERS).length} others placed`);

  // ── 3. Existing roles get the new category ──
  for (const [name, code] of Object.entries(ROLE_ADD)) {
    const r = await prisma.role.findFirst({ where: { collegeId, name } });
    if (r && !r.categories.includes(code)) await prisma.role.update({ where: { id: r.id }, data: { categories: [...r.categories, code] } });
  }

  // ── 4. Missing roles, with the permissions of the closest one ──
  const made: string[] = [];
  for (const n of NEW_ROLES) {
    if (await prisma.role.findFirst({ where: { collegeId, name: { equals: n.name, mode: 'insensitive' } } })) continue;
    const from = await prisma.role.findFirst({ where: { collegeId, name: n.from }, select: { id: true } });
    if (!from) {
      console.log(`  ! ${n.name}: no ${n.from} role to copy — skipped`);
      continue;
    }
    await createRole(collegeId, roleCreate.parse({ name: n.name, description: `Starts with the access of ${n.from}`, copyFromRoleId: from.id, categories: n.categories }), actor);
    made.push(`${n.name} (like ${n.from})`);
  }
  console.log(`  roles created: ${made.length ? made.join(', ') : 'none (all there already)'}`);

  // ── 5. Role groups follow the new names ──
  const labels = await categoryNames(collegeId);
  for (const r of await prisma.role.findMany({ where: { collegeId } })) {
    const cats = categoriesOf(r);
    const group = cats.length ? groupForCategories(cats, labels) : (OLD_GROUP[r.group] ?? r.group);
    if (group !== r.group) await prisma.role.update({ where: { id: r.id }, data: { group } });
  }
  console.log('Done — Student Event Organizer is listed as a role name only (a staff role for a student role would be wrong).');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
