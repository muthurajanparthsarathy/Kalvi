import { prisma } from '../src/db/prisma.js';
const T: Record<string, string> = { cmwa7xuuc006xekfovnv069g6: 'Combined mock', cmwa7wyp40067ekfo7q2zb29h: 'Programming mock' };
const g = await prisma.lmsSubmission.groupBy({ by: ['activityId', 'status'], where: { activityId: { in: Object.keys(T) } }, _count: true });
for (const r of g) console.log(T[r.activityId]!.padEnd(18), r.status.padEnd(12), r._count);
const v = await prisma.lmsSubmission.count({ where: { activityId: { in: Object.keys(T) }, status: 'SUBMITTED', user: { email: 'victor@gmail.com' } } });
console.log('Victor waiting:', v);
const last = await prisma.lmsSubmission.findFirst({ where: { activityId: { in: Object.keys(T) }, gradedById: { not: null } }, orderBy: { gradedAt: 'desc' }, select: { gradedAt: true } });
console.log('last marked', last?.gradedAt?.toISOString(), 'now', new Date().toISOString());
await prisma.$disconnect();
