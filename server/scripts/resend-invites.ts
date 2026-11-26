/**
 * Dev helper: re-send the College Admin invite for every college whose admin
 * email is passed on the command line.
 *   npm run invites:resend -- a@x.com b@y.com
 */
import { prisma } from '../src/db/prisma.js';
import { resendAdminInvite } from '../src/platform/service.js';

const emails = process.argv.slice(2).map((e) => e.trim().toLowerCase()).filter(Boolean);
if (!emails.length) {
  console.error('Pass one or more admin emails.');
  process.exit(1);
}

const actor = await prisma.user.findFirst({ where: { collegeId: null }, orderBy: { createdAt: 'asc' } });
for (const email of emails) {
  const admin = await prisma.user.findFirst({ where: { email }, include: { college: true } });
  if (!admin?.collegeId) {
    console.log(`✗ ${email}: no college admin with that email`);
    continue;
  }
  await resendAdminInvite(admin.collegeId, { collegeId: admin.collegeId, actorId: actor?.id ?? null, actorName: actor?.name ?? 'script', ip: null, userAgent: null, source: 'platform' });
  const msg = await prisma.emailMessage.findFirst({ where: { to: email }, orderBy: { id: 'desc' } });
  console.log(`${msg?.status === 'SENT' && msg.providerId ? '✔' : '✗'} ${email} (${admin.college?.name}): ${msg?.status}${msg?.providerId ? ` · resend id ${msg.providerId}` : ''}${msg?.error ? ` · ${msg.error}` : ''}`);
}
await prisma.$disconnect();
