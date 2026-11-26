/**
 * Dev only: give every ACTIVE account without a password the demo password, so
 * every seeded persona can sign in. Refuses to run in production.
 *   npm run demo:passwords -w server
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { PrismaClient } from '@prisma/client';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to set demo passwords in production.');
  process.exit(1);
}
const prisma = new PrismaClient();
const password = process.env.SEED_PASSWORD || 'Kalvi@2026';

async function main() {
  const users = await prisma.user.findMany({ where: { status: 'ACTIVE', accounts: { none: { providerId: 'credential' } } }, select: { id: true } });
  const hash = await hashPassword(password);
  await prisma.account.createMany({ data: users.map((u) => ({ id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: hash })) });
  console.log(`Demo password set on ${users.length} active accounts.`);
}
main().finally(() => prisma.$disconnect());
