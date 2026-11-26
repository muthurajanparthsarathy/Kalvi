/**
 * Dev only: write docs/ALL-ACCOUNTS.md — every account that can sign in, from the database.
 *   npm run docs:accounts -w server
 * Passwords are checked against each account's stored hash (123, Kalvi@2026); anything else shows as "(other)".
 * Meridian (MCE) gets its sign-in shortcuts, staff by module group, students by class and the final-year placement
 * states worth testing; every other college lists its active accounts.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { verifyPassword } from 'better-auth/crypto';
import { prisma } from '../src/db/prisma.js';
import { PERSONAS } from '../src/dev/personas.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to list accounts in production.');
  process.exit(1);
}
const OUT = fileURLToPath(new URL('../../docs/ALL-ACCOUNTS.md', import.meta.url));
const CANDIDATES = ['123', 'Kalvi@2026'];
const MODULE_NAMES: Record<string, string> = { core: 'Institution', hall: 'Hall booking', placement: 'Placement', lms: 'LMS', events: 'Events', hostel: 'Hostel', leave: 'Leave' };
const cell = (s: string | null | undefined) => (s ?? '').replace(/\|/g, '\\|');
const row = (xs: Array<string | number | null | undefined>) => `| ${xs.map((x) => cell(x == null ? '' : String(x))).join(' | ')} |`;

/** Which known password the stored hash matches. */
const known = new Map<string, string>();
async function passwordOf(hash: string | null | undefined) {
  if (!hash) return '—';
  if (known.has(hash)) return known.get(hash)!;
  let found = '(other)';
  for (const password of CANDIDATES) if (await verifyPassword({ hash, password }).catch(() => false)) found = `\`${password}\``;
  known.set(hash, found);
  return found;
}

const userSel = {
  id: true, name: true, email: true, designation: true, kind: true, rollNumber: true, admissionYear: true,
  department: { select: { code: true } },
  userRoles: { select: { role: { select: { name: true, key: true } } } },
  moduleAccess: { where: { enabled: true }, select: { moduleKey: true } },
  accounts: { where: { providerId: 'credential' }, select: { password: true } },
} as const;

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const L: string[] = [
    '# All sign-in accounts (development)',
    '',
    `Generated ${today} from the database by \`npm run docs:accounts -w server\` (server/scripts/all-accounts.ts). Sign in at http://localhost:3000/sign-in.`,
    '',
    'Only ACTIVE people with a password are listed (invited / not-invited / bounced people have no password yet). The',
    'Password column is checked against each stored hash. Sign-in is limited to 5 attempts a minute.',
    '',
  ];

  // ── Platform console ──
  const platform = await prisma.user.findMany({ where: { isPlatformAdmin: true, status: 'ACTIVE' }, select: { name: true, email: true, platformTitle: true, accounts: { where: { providerId: 'credential' }, select: { password: true } } }, orderBy: { name: 'asc' } });
  L.push('## Platform console (Super Admin)', '', '| Name | Title | Email | Password |', '|---|---|---|---|');
  for (const u of platform) L.push(row([u.name, u.platformTitle ?? 'Platform team', u.email, await passwordOf(u.accounts[0]?.password)]));
  L.push('');

  // ── Meridian ──
  const mce = await prisma.college.findUniqueOrThrow({ where: { code: 'MCE' }, select: { id: true, name: true } });
  const people = await prisma.user.findMany({ where: { collegeId: mce.id, status: 'ACTIVE', deletedAt: null }, select: userSel, orderBy: { email: 'asc' } });
  const staff = people.filter((u) => u.kind !== 'STUDENT');
  const students = people.filter((u) => u.kind === 'STUDENT');
  const pw = new Set<string>();
  for (const u of people) pw.add(await passwordOf(u.accounts[0]?.password));
  L.push(`## ${mce.name} (MCE) — ${staff.length} staff, ${students.length} students`, '', `Password for everyone here: ${[...pw].join(', ')}. Rebuild with \`cd server && CONFIRM=MCE npm run demo:reset-meridian\`.`, '');

  L.push('### Sign-in page shortcuts', '', '| Shortcut | Who | Email |', '|---|---|---|');
  for (const p of PERSONAS) L.push(row([p.label, p.hint, p.email]));
  L.push('');

  const modulesOf = (u: (typeof people)[number]) => {
    const keys = u.moduleAccess.map((m) => m.moduleKey).filter((k) => k !== 'lms');
    return ['core', 'hall', 'placement', 'events', 'hostel', 'leave'].filter((k) => keys.includes(k)).map((k) => MODULE_NAMES[k]!).join(' + ');
  };
  const admin = (u: (typeof people)[number]) => u.userRoles.some((r) => r.role.key === 'college_admin');
  const groups = new Map<string, typeof staff>();
  for (const u of staff) {
    const g = admin(u) ? 'College Admin' : modulesOf(u) || 'No module';
    groups.set(g, [...(groups.get(g) ?? []), u]);
  }
  const ORDER = ['College Admin', 'Institution + Hall booking + Placement', 'Placement + Hall booking', 'Hall booking + Placement', 'Placement', 'Hall booking'];
  const rank = (g: string) => (ORDER.includes(g) ? ORDER.indexOf(g) : ORDER.length);
  L.push('### Staff by module group', '');
  for (const [g, list] of [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))) {
    L.push(`**${g}** (${list.length})`, '', '| Name | Designation | Roles | Dept | Email |', '|---|---|---|---|---|');
    for (const u of list.sort((a, b) => (a.designation ?? '').localeCompare(b.designation ?? '') || a.email.localeCompare(b.email)))
      L.push(row([u.name, u.designation, u.userRoles.map((r) => r.role.name).join(' + '), u.department?.code, u.email]));
    L.push('');
  }

  // Students: how many in each class, and the email pattern.
  const years = [...new Set(students.map((s) => s.admissionYear ?? 0))].sort();
  const depts = [...new Set(students.map((s) => s.department?.code ?? '—'))].sort();
  L.push('### Students', '', 'Email = roll number in lower case @meridian.edu.in (e.g. `23cs001@meridian.edu.in`).', '', `| Dept | ${years.map((y) => `${y} batch`).join(' | ')} | Rolls |`, `|---|${years.map(() => '---|').join('')}---|`);
  for (const d of depts) {
    const mine = students.filter((s) => (s.department?.code ?? '—') === d);
    const rolls = mine.map((s) => s.rollNumber ?? '').filter(Boolean).sort();
    L.push(row([d, ...years.map((y) => mine.filter((s) => s.admissionYear === y).length), rolls.length ? `${rolls[0]} … ${rolls[rolls.length - 1]}` : '']));
  }
  L.push('');

  // Final-year placement: a few students in each state, to sign in as.
  const season = await prisma.placementSeason.findFirst({ where: { collegeId: mce.id, status: 'ACTIVE' }, select: { id: true, name: true } });
  if (season) {
    const parts = await prisma.placementParticipation.findMany({
      where: { seasonId: season.id, user: { status: 'ACTIVE', deletedAt: null } },
      select: { status: true, registration: { select: { reviewStatus: true } }, user: { select: { email: true, name: true, rollNumber: true, department: { select: { code: true } } } }, driveCandidates: { select: { results: true, drive: { select: { company: true, rounds: true } } } } },
      orderBy: { user: { rollNumber: 'asc' } },
    });
    const placedAt = (p: (typeof parts)[number]) =>
      p.driveCandidates
        .filter((c) => {
          const rounds = Array.isArray(c.drive.rounds) ? (c.drive.rounds as Array<{ no: number }>) : [];
          const last = rounds.length ? Math.max(...rounds.map((r) => r.no)) : 0;
          const res = (c.results ?? {}) as Record<string, { notified?: string }>;
          return last > 0 && res[String(last)]?.notified === 'SELECTED';
        })
        .map((c) => c.drive.company);
    const STATES: Array<[string, (p: (typeof parts)[number]) => boolean]> = [
      ['Placed', (p) => placedAt(p).length > 0],
      ['Approved, not placed yet', (p) => p.status === 'APPROVED' && !placedAt(p).length],
      ['Waiting for PC confirmation (DPC verified)', (p) => p.registration?.reviewStatus === 'VERIFIED'],
      ['Waiting for DPC verification', (p) => p.registration?.reviewStatus === 'PENDING_VERIFICATION'],
      ['Sent back for changes', (p) => p.registration?.reviewStatus === 'CHANGES_REQUIRED'],
      ['Interested, not registered', (p) => p.status === 'INTERESTED'],
      ['Not interested', (p) => p.status === 'NOT_INTERESTED'],
      ['Not decided', (p) => p.status === 'NOT_DECIDED'],
    ];
    L.push(`### Final-year placement (season ${season.name})`, '', 'A few students in each state (all of them when there are only a few).', '', '| State | Count | Students |', '|---|---|---|');
    for (const [label, test] of STATES) {
      const list = parts.filter(test);
      const shown = list.slice(0, 5).map((p) => `${p.user.name} (${p.user.department?.code ?? '—'}) \`${p.user.email}\`${label === 'Placed' ? ` — ${placedAt(p).join(', ')}` : ''}`);
      L.push(row([label, list.length, `${shown.join('<br>')}${list.length > 5 ? '<br>…' : ''}`]));
    }
    L.push('');
  }

  // ── Every other college ──
  const others = await prisma.college.findMany({ where: { code: { not: 'MCE' } }, select: { id: true, name: true, code: true }, orderBy: { name: 'asc' } });
  const rows: string[] = [];
  for (const c of others) {
    const us = await prisma.user.findMany({ where: { collegeId: c.id, status: 'ACTIVE', deletedAt: null, accounts: { some: { providerId: 'credential', password: { not: null } } } }, select: userSel, orderBy: { email: 'asc' } });
    for (const u of us) rows.push(row([`${c.name} (${c.code})`, u.name, u.userRoles.map((r) => r.role.name).join(' + ') || u.designation, u.email, await passwordOf(u.accounts[0]?.password)]));
  }
  L.push(`## Other colleges — ${others.length} colleges, ${rows.length} accounts`, '', '| College | Name | Role | Email | Password |', '|---|---|---|---|---|', ...rows, '');

  writeFileSync(OUT, L.join('\n'));
  console.log(`Wrote ${OUT} — ${platform.length} platform, ${people.length} Meridian, ${rows.length} other accounts`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
