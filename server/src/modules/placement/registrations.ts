/** Placement → Registration: staff delete a student's registration (review lives in review.ts). */
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { inScope } from '../../core/permissions/scope.js';
import { errors } from '../../lib/errors.js';
import type { RequestContext } from '../../middleware/context.js';
import { storage } from '../../services/storage.js';
import { activeSeason, changeStatus } from './engine.js';

type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };
const P = 'placement.registration';

/** Delete a registration with its documents. A registered student goes back to Interested and starts again. */
export async function remove(ctx: Ctx, userId: string) {
  const season = await activeSeason(ctx.collegeId);
  if (!season) throw errors.notFound('Active placement season');
  const r = await prisma.placementParticipation.findFirst({
    where: { collegeId: ctx.collegeId, seasonId: season.id, userId },
    include: { user: { select: { id: true, name: true, departmentId: true, degreeId: true, sectionId: true } }, registration: { include: { documents: { select: { storageKey: true } } } } },
  });
  if (!r || !inScope(ctx, `${P}.view`, r.user)) throw errors.notFound('Student');
  if (!inScope(ctx, `${P}.delete`, r.user)) throw errors.forbidden('You can’t delete this registration');
  if (!r.registration) throw errors.notFound('Registration');
  const keys = [...new Set([...r.registration.documents.map((d) => d.storageKey), ...(r.registration.resumeKey ? [r.registration.resumeKey] : [])])];
  await prisma.placementRegistration.delete({ where: { participationId: r.id } });
  for (const k of keys) await storage.remove(k).catch(() => undefined);
  if (['REGISTERED', 'VERIFIED', 'APPROVED'].includes(r.status)) {
    await changeStatus({ participationId: r.id, to: 'INTERESTED', source: 'STAFF_ON_BEHALF', actor: { id: ctx.userId, name: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent }, note: 'Registration deleted' });
  }
  await audit(
    { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' },
    { action: 'registration.delete', entityType: 'placement_registration', entityId: r.id, summary: `deleted the placement registration of ${r.user.name}`, before: { reviewStatus: r.registration.reviewStatus, documents: keys.length } },
  );
  return { ok: true };
}
