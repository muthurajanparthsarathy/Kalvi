import type { prisma } from '../db/prisma.js';

/**
 * Which section a student sat in, semester by semester. A section belongs to one semester, so each placement is a row
 * in section_students (one per student per semester) and an earlier semester's roster stays as it was. users.section_id
 * is the latest of them, for everything that asks where a student is now.
 */
type Db = Pick<typeof prisma, 'sectionStudent' | 'user'>;

/** users.section_id follows: the section of their latest semester, or none. */
export async function syncLatestSection(db: Db, collegeId: string, userIds: string[]) {
  const rows = await db.sectionStudent.findMany({ where: { collegeId, userId: { in: userIds } }, orderBy: { semester: 'asc' }, select: { userId: true, sectionId: true } });
  const latest = new Map<string, string | null>(userIds.map((id) => [id, null]));
  for (const r of rows) latest.set(r.userId, r.sectionId);
  const bySection = new Map<string | null, string[]>();
  for (const [id, sectionId] of latest) bySection.set(sectionId, [...(bySection.get(sectionId) ?? []), id]);
  for (const [sectionId, ids] of bySection) await db.user.updateMany({ where: { collegeId, id: { in: ids } }, data: { sectionId } });
}

/** Puts students in a section for its semester — replacing any section they had in that semester, and no other. */
export async function placeInSection(db: Db, collegeId: string, userIds: string[], section: { id: string; semester: number }) {
  if (!userIds.length) return;
  await db.sectionStudent.deleteMany({ where: { collegeId, userId: { in: userIds }, semester: section.semester } });
  await db.sectionStudent.createMany({ data: userIds.map((userId) => ({ collegeId, userId, sectionId: section.id, semester: section.semester })) });
  await syncLatestSection(db, collegeId, userIds);
}

/** Takes students out of whatever section they have in one semester. */
export async function takeOutOfSemester(db: Db, collegeId: string, userIds: string[], semester: number) {
  if (!userIds.length) return;
  await db.sectionStudent.deleteMany({ where: { collegeId, userId: { in: userIds }, semester } });
  await syncLatestSection(db, collegeId, userIds);
}
