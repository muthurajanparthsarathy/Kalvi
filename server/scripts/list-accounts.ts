/** Dev only: write docs/DEMO-ACCOUNTS.md from the seeded database. */
import { writeFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const pw = process.env.SEED_PASSWORD || 'Kalvi@2026';

async function main() {
  const lines: string[] = [
    '# Demo accounts (development seed only)',
    '',
    `Every **active** seeded account uses the password \`${pw}\`. Invited / not-invited / bounced people have no password yet — use the invite link from the server console instead.`,
    'Never use these in production (the seed and the password script refuse to run there).',
    '',
  ];
  const table = (title: string, rows: string[][]) => {
    lines.push(`## ${title}`, '', '| Who | Role | Email |', '|---|---|---|', ...rows.map((r) => `| ${r.join(' | ')} |`), '');
  };
  const platform = await prisma.user.findMany({ where: { isPlatformAdmin: true }, orderBy: { name: 'asc' } });
  table('Platform console (Super Admin)', platform.map((u) => [u.name, u.platformTitle ?? 'Platform team', u.email]));

  const mce = await prisma.college.findUniqueOrThrow({ where: { code: 'MCE' } });
  const staff = await prisma.user.findMany({
    where: { collegeId: mce.id, kind: { not: 'STUDENT' }, status: 'ACTIVE' },
    include: { userRoles: { include: { role: true } }, department: true },
    orderBy: [{ designation: 'asc' }, { name: 'asc' }],
  });
  const order = ['college_admin', 'principal', 'placement_officer', 'hod', 'placement_coordinator', 'faculty', 'staff'];
  staff.sort((a, b) => Math.min(...a.userRoles.map((r) => order.indexOf(r.role.key))) - Math.min(...b.userRoles.map((r) => order.indexOf(r.role.key))));
  table('Meridian College of Engineering — staff', staff.map((u) => [u.name, `${u.userRoles.map((r) => r.role.name).join(' + ')}${u.department ? ` · ${u.department.code}` : ''}`, u.email]));

  const parts = await prisma.placementParticipation.findMany({
    where: { collegeId: mce.id, user: { status: 'ACTIVE' } },
    include: { user: { include: { department: true, section: true } } },
    orderBy: { user: { rollNumber: 'asc' } },
  });
  const pick = parts.filter((p) => ['23CS001', '23CS002', '23CS014', '23CS027', '23CS031', '23CS052', '23CS066', '23CS079', '23AD033', '23IT044', '23EC102', '23IT061'].includes(p.user.rollNumber ?? ''));
  table('Meridian — students (final year, by placement status)', pick.map((p) => [`${p.user.name} (${p.user.rollNumber})`, `Student · ${p.user.department?.code} ${p.user.section?.name ?? ''} · Placement: ${p.status.replace('_', ' ').toLowerCase()}`, p.user.email]));
  const others = await prisma.user.count({ where: { collegeId: mce.id, kind: 'STUDENT', status: 'ACTIVE' } });
  lines.push(`_${others} active Meridian students in total — any of them can sign in; find emails in People._`, '');

  const admins = await prisma.user.findMany({ where: { collegeId: { not: mce.id }, status: 'ACTIVE', userRoles: { some: { role: { key: 'college_admin' } } } }, include: { college: true }, orderBy: { college: { name: 'asc' } }, take: 12 });
  table('Other colleges — College Admins (sample)', admins.map((u) => [u.name, `College Admin · ${u.college?.name}`, u.email]));
  writeFileSync('../docs/DEMO-ACCOUNTS.md', lines.join('\n'));
  console.log('docs/DEMO-ACCOUNTS.md written');
}
main().finally(() => prisma.$disconnect());
