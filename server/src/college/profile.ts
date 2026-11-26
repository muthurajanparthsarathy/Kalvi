import { z } from 'zod';
import { forTenant, prisma } from '../db/prisma.js';
import { audit, diff, type AuditActor } from '../core/audit.js';
import { COLLEGE_ADMIN } from '../core/permissions/engine.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';
import { sendInvite } from '../services/invites.js';
import { storage, tenantKey } from '../services/storage.js';
import { computeSetup } from './setup.js';

export const profileInput = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  shortName: z.string().trim().min(2).max(60).optional(),
  affiliation: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  academicYear: z.string().trim().regex(/^\d{4}–\d{2}$/, 'Like 2026–27').optional(),
  emailDomain: z.union([z.literal(''), z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)]).optional(),
  brandColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  timezone: z.string().max(60).optional(),
});

export async function getProfile(collegeId: string) {
  const c = await prisma.college.findUniqueOrThrow({
    where: { id: collegeId },
    select: { id: true, name: true, shortName: true, code: true, slug: true, type: true, affiliation: true, city: true, state: true, academicYear: true, emailDomain: true, brandColor: true, timezone: true, logoKey: true },
  });
  return { ...c, logoUrl: c.logoKey ? await storage.signedUrl(c.logoKey, 3600) : null };
}

export async function updateProfile(collegeId: string, input: z.infer<typeof profileInput>, actor: AuditActor) {
  const before = await prisma.college.findUniqueOrThrow({ where: { id: collegeId } });
  const data = { ...input, emailDomain: input.emailDomain === '' ? null : input.emailDomain };
  await prisma.college.update({ where: { id: collegeId }, data });
  const ch = diff(before as unknown as Record<string, unknown>, data as Record<string, unknown>);
  if (ch.changed) await audit({ ...actor, collegeId }, { action: 'update', entityType: 'college', entityId: collegeId, summary: 'updated the college profile', before: ch.before, after: ch.after });
  return getProfile(collegeId);
}

export async function uploadLogo(collegeId: string, file: { buffer: Buffer; originalname: string; mimetype: string }, actor: AuditActor) {
  if (!['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'].includes(file.mimetype)) throw errors.badRequest('Upload a PNG, JPG, SVG or WebP image');
  const key = tenantKey(collegeId, 'logos', file.originalname);
  await storage.put(key, file.buffer, file.mimetype);
  const before = await prisma.college.findUniqueOrThrow({ where: { id: collegeId }, select: { logoKey: true } });
  await prisma.college.update({ where: { id: collegeId }, data: { logoKey: key } });
  if (before.logoKey) await storage.remove(before.logoKey).catch(() => undefined);
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'college', entityId: collegeId, summary: 'uploaded a new logo' });
  return getProfile(collegeId);
}

export const coAdminInput = z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email(), title: z.string().trim().max(80).optional() });

/** Invite another College Admin (so the college is never locked out). */
export async function inviteCoAdmin(collegeId: string, input: z.infer<typeof coAdminInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  if (await prisma.user.findUnique({ where: { email: input.email } })) throw errors.conflict('That email already has an account', { field: 'email' });
  const role = await db.role.findFirstOrThrow({ where: { key: COLLEGE_ADMIN } });
  const user = await db.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { collegeId, name: input.name, email: input.email, kind: 'STAFF', designation: input.title || 'College Admin', status: 'NOT_INVITED', createdAt: clock.now() } });
    await tx.userRole.create({ data: { collegeId, userId: u.id, roleId: role.id } });
    await audit({ ...actor, collegeId }, { action: 'create', entityType: 'user', entityId: u.id, summary: `added ${u.name} as College Admin`, after: input }, tx);
    return u;
  });
  await sendInvite(collegeId, user.id, actor, { roleLabel: 'College Admin' });
  return { id: user.id };
}

export async function goLive(collegeId: string, actor: AuditActor) {
  const setup = await computeSetup(collegeId);
  // Steps 1–7 — the same ones that make a college Ready — modules set up and opened included.
  const before = setup.steps.slice(0, 7);
  if (!before.every((s) => s.done)) {
    const missing = before.filter((s) => !s.done).map((s) => s.title);
    throw errors.conflict(`Finish ${missing.join(', ')} before going live`);
  }
  const now = clock.now();
  await prisma.college.update({ where: { id: collegeId }, data: { stage: 'LIVE', liveAt: now, stageChangedAt: now } });
  await audit({ ...actor, collegeId }, { action: 'college.live', entityType: 'college', entityId: collegeId, summary: 'took the college live' });
  return computeSetup(collegeId);
}
