/**
 * When — and by whom — a record was created, for the "Created …" stamp on its form. From the record's first
 * create entry in the audit log (who did it); otherwise from the record itself (its created time, and its
 * created-by person where the record keeps one).
 */
import { prisma } from '../db/prisma.js';

type Found = { at: Date | null; byId?: string | null };

/** The record's own created time (and creator), checked against the college. */
const OWN: Record<string, (collegeId: string, id: string) => Promise<Found | null>> = {
  user: (c, id) => prisma.user.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  degree: (c, id) => prisma.degree.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  department: (c, id) => prisma.department.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  batch: (c, id) => prisma.batch.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  section: (c, id) => prisma.section.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  role: (c, id) => prisma.role.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  regulation: (c, id) => prisma.regulation.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  curriculum: (c, id) => prisma.curriculum.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  placement_drive: (c, id) => prisma.placementDrive.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  hall: (c, id) => prisma.hall.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  placement_company: (c, id) => prisma.placementCompany.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  placement_season: (c, id) => prisma.placementSeason.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  lms_course: (c, id) => prisma.lmsCourse.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  lms_activity: (c, id) => prisma.lmsActivity.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  lms_question: (c, id) => prisma.lmsQuestion.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  lms_resource: (c, id) => prisma.lmsResource.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  lms_outline: (c, id) => prisma.lmsOutlineNode.findFirst({ where: { id, collegeId: c }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }),
  lms_feedback: (c, id) => prisma.lmsFeedbackForm.findFirst({ where: { id, collegeId: c }, select: { createdAt: true, createdById: true } }).then((r) => r && { at: r.createdAt, byId: r.createdById }),
  college: (c, id) => (c === id ? prisma.college.findUnique({ where: { id }, select: { createdAt: true } }).then((r) => r && { at: r.createdAt }) : Promise.resolve(null)),
};

export const CREATED_TYPES = Object.keys(OWN);

export async function createdOf(collegeId: string, type: string, id: string): Promise<{ at: string | null; by: string | null }> {
  const own = OWN[type];
  if (!own) return { at: null, by: null };
  const rec = await own(collegeId, id);
  if (!rec) return { at: null, by: null };
  const log = await prisma.auditLog.findFirst({
    where: { collegeId, entityType: type, entityId: id, OR: [{ action: 'create' }, { action: { endsWith: '.create' } }] },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, actorName: true },
  });
  const by = log?.actorName ?? (rec.byId ? ((await prisma.user.findUnique({ where: { id: rec.byId }, select: { name: true } }))?.name ?? null) : null);
  // The record's own time is when it was made; the log entry is written a moment later in the same save.
  return { at: (rec.at ?? log?.createdAt ?? null)?.toISOString() ?? null, by };
}
