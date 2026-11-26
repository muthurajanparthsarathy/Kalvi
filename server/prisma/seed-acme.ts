/* eslint-disable no-console */
/**
 * `npm run db:seed:drive` — adds the Acme Software test drive (seed-drive.ts) to the EXISTING database.
 * Never deletes anything. Skips when the test students are already there; otherwise adds everything in one
 * transaction (all or nothing). Uses a single connection, so it runs alongside `npm run dev` under the pooler's cap.
 */
import { PrismaClient } from '@prisma/client';
import { seedAcmeDrive } from './seed-drive.js';

const url = process.env.DATABASE_URL ?? '';
const prisma = new PrismaClient({ datasourceUrl: url ? `${url}${url.includes('?') ? '&' : '?'}connection_limit=1` : undefined });

async function main() {
  const college = await prisma.college.findUnique({ where: { code: 'MCE' }, select: { id: true, name: true } });
  if (!college) {
    console.error('✖ Meridian College (MCE) isn’t in this database, so there is nowhere to add the drive. Nothing was changed.');
    process.exitCode = 1;
    return;
  }
  // Test students from the seed (meridian.test) or from the earlier one-off script (kalvi.test).
  const already = await prisma.user.count({ where: { collegeId: college.id, OR: [{ email: { endsWith: '@students.meridian.test' } }, { email: { endsWith: '@students.kalvi.test' } }] } });
  if (already) {
    console.log(`✔ Already there — ${already} test students exist in ${college.name}. Nothing was added or removed.`);
    return;
  }
  console.log(`Adding the Acme Software test drive to ${college.name} (existing data is kept)…`);
  const r = await prisma.$transaction((tx) => seedAcmeDrive(tx, college.id), { timeout: 300_000, maxWait: 20_000 });
  console.log(`✔ Added: ${r.students} candidates · ${r.eligible} eligible · ${r.accepted} accepted · ${r.approved} approved · ${r.finalSelected} final selected`);
  console.log(`  Open it at /placement/drives/${r.driveId}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
