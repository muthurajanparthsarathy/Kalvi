import { prisma } from '../db/prisma.js';
import { errors } from '../lib/errors.js';

/**
 * The student licence: a college may have as many students as the Kalvi team licensed it for (College → Licensed
 * users on the platform console). Every way a student comes in — added one by one, imported, brought back by undoing a
 * delete — asks here first, so the limit holds whichever way they are added. Staff don't count.
 * A licence of 0 means none has been set yet (a college still being set up): no limit.
 */
export async function studentLicence(collegeId: string) {
  const [college, used] = await Promise.all([
    prisma.college.findUnique({ where: { id: collegeId }, select: { studentsLicensed: true } }),
    prisma.user.count({ where: { collegeId, kind: 'STUDENT', deletedAt: null } }),
  ]);
  const limit = college?.studentsLicensed ?? 0;
  return { limit: limit > 0 ? limit : null, used, left: limit > 0 ? Math.max(0, limit - used) : null };
}

const n = (v: number) => v.toLocaleString('en-IN');

/** Refuse adding `adding` students when the licence can't take them. */
export async function needStudentSeats(collegeId: string, adding: number) {
  if (adding <= 0) return;
  const l = await studentLicence(collegeId);
  if (l.limit === null || l.left! >= adding) return;
  const why = l.left === 0 ? `All ${n(l.limit)} student licences are used (${n(l.used)} students).` : `Only ${n(l.left!)} of ${n(l.limit)} student licences are left — you are adding ${n(adding)}.`;
  throw errors.conflict(`${why} Buy more licences from Kalvi to add more students.`, { code: 'LICENCE_LIMIT', limit: l.limit, used: l.used, left: l.left });
}
