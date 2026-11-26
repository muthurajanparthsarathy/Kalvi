/**
 * Dev only: create (or update) a platform admin who can sign in with an email + password.
 *   npm run admin:create -w server -- <email> <password> ["Full Name"]
 * Refuses to run in production.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { PrismaClient } from '@prisma/client';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to create an admin in production.');
  process.exit(1);
}
const [emailArg, password, nameArg] = process.argv.slice(2);
if (!emailArg || !password) {
  console.error('Usage: npm run admin:create -w server -- <email> <password> ["Full Name"]');
  process.exit(1);
}
const email = emailArg.trim().toLowerCase();
const name = nameArg || email.split('@')[0]!;
const pw: string = password;
const prisma = new PrismaClient();

async function main() {
  const now = new Date();
  const user = await prisma.user.upsert({
    where: { email },
    update: { isPlatformAdmin: true, status: 'ACTIVE', emailVerified: true, deletedAt: null, activatedAt: now },
    create: { name, email, emailVerified: true, isPlatformAdmin: true, platformTitle: 'Platform Admin', status: 'ACTIVE', activatedAt: now },
  });
  const hash = await hashPassword(pw);
  const existing = await prisma.account.findFirst({ where: { userId: user.id, providerId: 'credential' } });
  if (existing) await prisma.account.update({ where: { id: existing.id }, data: { password: hash } });
  else await prisma.account.create({ data: { id: randomUUID(), userId: user.id, accountId: user.id, providerId: 'credential', password: hash } });
  console.log(`Platform admin ready: ${email} (${user.id})`);
}
main().finally(() => prisma.$disconnect());
