// One-off: three final-year students back to the start of Placement — invited, nothing answered or registered.
import { prisma } from '../src/db/prisma.js';
const college = await prisma.college.findUniqueOrThrow({ where: { code: 'RC' } });
const collegeId = college.id;
const season = await prisma.placementSeason.findFirstOrThrow({ where: { collegeId, status: 'ACTIVE' } });
const parts = await prisma.placementParticipation.findMany({ where: { collegeId, seasonId: season.id, status: 'INTERESTED' }, select: { id: true, user: { select: { email: true, name: true, rollNumber: true } } }, orderBy: { user: { rollNumber: 'asc' } }, take: 3 });
for (const p of parts) {
  await prisma.placementParticipation.update({ where: { id: p.id }, data: { status: 'NOT_DECIDED', respondedAt: null, responseSource: null, actorId: null } });
  await prisma.participationEvent.deleteMany({ where: { participationId: p.id, type: 'status_changed' } });
  await prisma.participationInvitation.updateMany({ where: { participationId: p.id }, data: { state: 'DELIVERED', openedAt: null, answeredAt: null } });
  console.log(`${p.user.name} | ${p.user.rollNumber} | ${p.user.email}`);
}
await prisma.$disconnect();
