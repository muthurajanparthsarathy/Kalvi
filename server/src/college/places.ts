/**
 * Academic structure "places" of one person — set on the person in People (Add / Edit → Permissions → Institution →
 * Academic structure → Where): the hierarchy (degree › department › batch › section) with View only / Edit on each.
 * Someone with places sees only those places — their role's wider reach doesn't apply to the structure — and changes
 * them where it's Edit (each level allows what it allows, see structure-access.ts). No places = their role's scope.
 */
import { z } from 'zod';
import { forTenant } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { notify } from '../core/notifications.js';
import { errors } from '../lib/errors.js';

export const placeInput = z.object({
  degreeId: z.string().min(1),
  departmentId: z.string().min(1).nullish(),
  batchId: z.string().min(1).nullish(),
  sectionId: z.string().min(1).nullish(),
  /** View only, or Edit (add / change / remove what that level allows). */
  access: z.enum(['MANAGE', 'VIEW']).default('MANAGE'),
});
export const placesInput = z.array(placeInput).max(80);
export type Place = { degreeId: string; departmentId: string | null; batchId: string | null; sectionId: string | null; access: 'MANAGE' | 'VIEW' };

const keyOf = (p: Omit<Place, 'access'>) => [p.degreeId, p.departmentId, p.batchId, p.sectionId].join('|');
const bad = (message: string) => errors.validation(message, [{ path: 'places', message }]);

/** "B.E. › CSE › 2024–2028 › Section A" */
async function labelOf(collegeId: string, a: Omit<Place, 'access'>) {
  const db = forTenant(collegeId);
  const [degree, dept, batch, section] = await Promise.all([
    db.degree.findUnique({ where: { id: a.degreeId }, select: { shortName: true } }),
    a.departmentId ? db.department.findUnique({ where: { id: a.departmentId }, select: { code: true } }) : null,
    a.batchId ? db.batch.findUnique({ where: { id: a.batchId }, select: { label: true } }) : null,
    a.sectionId ? db.section.findUnique({ where: { id: a.sectionId }, select: { name: true } }) : null,
  ]);
  return [degree?.shortName, dept?.code, batch?.label, section && `Section ${section.name}`].filter(Boolean).join(' › ');
}

/** Each place must hang together (the department in the degree, the batch run by the department, the section in that batch). */
export async function checkPlaces(collegeId: string, input: z.infer<typeof placesInput>): Promise<Place[]> {
  const db = forTenant(collegeId);
  const out: Place[] = [];
  for (const raw of input) {
    const p: Place = { degreeId: raw.degreeId, departmentId: raw.departmentId ?? null, batchId: raw.batchId ?? null, sectionId: raw.sectionId ?? null, access: raw.access };
    if (p.batchId && !p.departmentId) throw bad('Pick the department the batch is in');
    if (p.sectionId && !p.batchId) throw bad('Pick the batch the section is in');
    if (!(await db.degree.findUnique({ where: { id: p.degreeId } }))) throw bad('That degree isn’t here any more');
    if (p.departmentId && !(await db.department.findFirst({ where: { id: p.departmentId, degreeId: p.degreeId } }))) throw bad('That department isn’t in this degree');
    if (p.batchId && !(await db.departmentBatch.findFirst({ where: { departmentId: p.departmentId!, batchId: p.batchId } }))) throw bad('That department doesn’t run this batch');
    if (p.sectionId && !(await db.section.findFirst({ where: { id: p.sectionId, departmentId: p.departmentId!, batchId: p.batchId! } }))) throw bad('That section isn’t in this batch');
    if (!out.some((x) => keyOf(x) === keyOf(p))) out.push(p);
  }
  return out;
}

/** A person's places, with labels (People → their details and the edit form). */
export async function placesOf(collegeId: string, userId: string) {
  const db = forTenant(collegeId);
  const rows = await db.areaAccess.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
  return Promise.all(
    rows.map(async (r) => ({ degreeId: r.degreeId, departmentId: r.departmentId, batchId: r.batchId, sectionId: r.sectionId, access: r.access === 'VIEW' ? ('VIEW' as const) : ('MANAGE' as const), label: await labelOf(collegeId, r) })),
  );
}

/** Replace a person's places (already checked). New ones are told to them in their notifications. */
export async function setPlaces(collegeId: string, person: { id: string; name: string }, places: Place[], actor: AuditActor) {
  const db = forTenant(collegeId);
  const before = await db.areaAccess.findMany({ where: { userId: person.id } });
  const keep = new Set(places.map(keyOf));
  const gone = before.filter((b) => !keep.has(keyOf(b)));
  const added = places.filter((p) => !before.some((b) => keyOf(b) === keyOf(p)));
  const changed = places.flatMap((p) => before.filter((b) => keyOf(b) === keyOf(p) && b.access !== p.access).map((b) => ({ id: b.id, access: p.access })));
  if (!gone.length && !added.length && !changed.length) return { added: 0, removed: 0 };
  await db.$transaction([
    db.areaAccess.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } }),
    ...changed.map((c) => db.areaAccess.update({ where: { id: c.id }, data: { access: c.access } })),
    db.areaAccess.createMany({ data: added.map((p) => ({ collegeId, userId: person.id, ...p, createdById: actor.actorId ?? null })) }),
  ]);
  const labels = await Promise.all(places.map(async (p) => `${await labelOf(collegeId, p)}${p.access === 'VIEW' ? ' (view only)' : ''}`));
  await audit(
    { ...actor, collegeId },
    {
      action: 'update',
      entityType: 'user',
      entityId: person.id,
      summary: places.length ? `set ${person.name}’s Academic structure places: ${labels.join(', ')}` : `took ${person.name}’s Academic structure places away (back to their role)`,
      before: { places: before.map((b) => ({ degreeId: b.degreeId, departmentId: b.departmentId, batchId: b.batchId, sectionId: b.sectionId, access: b.access })) },
      after: { places },
    },
  );
  for (const p of added) {
    const label = await labelOf(collegeId, p);
    await notify({
      collegeId,
      userIds: [person.id],
      eventKey: 'core.area.granted',
      title: p.access === 'VIEW' ? `You can now view ${label}` : `You can now work on ${label}`,
      body: 'Open Academic structure — only this part shows for you.',
      href: `/structure${p.departmentId ? `?dept=${p.departmentId}${p.batchId ? `&batch=${p.batchId}` : ''}` : ''}`,
    });
  }
  return { added: added.length, removed: gone.length };
}
