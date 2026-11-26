/**
 * Placement → Companies. A company is created once (name, about, logo, website, one or more contact persons
 * — each with primary / secondary email and phone, one marked primary — and address); every drive is added
 * under a company. The contact_name / primary_* / secondary_* columns mirror the primary contact.
 * Numbers per company — drives held, students invited / attended / placed — count only students in the
 * viewer's scope (Placement → Companies → View).
 */
import { randomUUID } from 'node:crypto';
import type { PlacementCompany, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { userScopeWhere } from '../../core/permissions/scope.js';
import { errors } from '../../lib/errors.js';
import { storage, tenantKey } from '../../services/storage.js';
import { CATALOG } from './catalog.js';
import { shapeDrive } from './drives.js';
import { checkFile, type Ctx } from './hub.js';
import { finalOutcome, roundsOf } from './workspace.js';

// ───────────────────────────── Input ─────────────────────────────

const text = (max: number) => z.preprocess((v) => (v == null ? '' : v), z.string().trim().max(max, `Up to ${max} characters`));
const optional = (max: number) => text(max).transform((v) => v || null);
const digits = (v: string) => v.replace(/\D/g, '').length;
const phoneOk = (v: string) => /^\+?[0-9][0-9\s()-]{5,20}$/.test(v) && digits(v) >= 7 && digits(v) <= 15;
const emailOk = (v: string) => z.email().safeParse(v).success;

const contactInput = z.object({
  uid: z.preprocess((v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(v) ? v : randomUUID().slice(0, 12)), z.string()),
  name: z.string().trim().min(2, 'Add the contact person’s name').max(120),
  designation: text(80),
  primaryEmail: z.string().trim().min(1, 'Add the primary email').max(200),
  primaryPhone: z.string().trim().min(1, 'Add the primary phone number').max(24),
  secondaryEmail: text(200),
  secondaryPhone: text(24),
  isPrimary: z.boolean().default(false),
});
export type Contact = z.infer<typeof contactInput>;

export const companyInput = z
  .object({
    name: z.string().trim().min(2, 'Add the company name').max(120),
    about: text(3000),
    /** From Settings → Dynamic fields → Industries, or custom names. */
    industries: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.string().trim().min(1).max(80)).max(10, 'Up to 10 industries')).transform((a) => a.filter((x, i) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)),
    website: optional(300).transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v)),
    contacts: z.array(contactInput).min(1, 'Add at least one contact person').max(10, 'Up to 10 contact persons'),
    addressLine: optional(300),
    city: optional(80),
    state: optional(80),
    pincode: optional(10),
    country: optional(80),
    removeLogo: z.boolean().optional(),
  })
  .superRefine((v, c) => {
    const add = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message });
    if (v.website) {
      try {
        const u = new URL(v.website);
        if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) add('website', 'Enter a website like https://company.com');
      } catch {
        add('website', 'Enter a website like https://company.com');
      }
    }
    v.contacts.forEach((x, i) => {
      const at = (f: string, m: string) => c.addIssue({ code: 'custom', path: ['contacts', i, f], message: m });
      if (!emailOk(x.primaryEmail)) at('primaryEmail', 'Enter a valid email');
      if (!phoneOk(x.primaryPhone)) at('primaryPhone', 'Enter a valid phone number (7–15 digits)');
      if (x.secondaryEmail && !emailOk(x.secondaryEmail)) at('secondaryEmail', 'Enter a valid email');
      if (x.secondaryPhone && !phoneOk(x.secondaryPhone)) at('secondaryPhone', 'Enter a valid phone number (7–15 digits)');
      if (x.secondaryEmail && x.secondaryEmail.toLowerCase() === x.primaryEmail.toLowerCase()) at('secondaryEmail', 'Use a different email from the primary one');
    });
    if (v.pincode && !/^[A-Za-z0-9 -]{3,10}$/.test(v.pincode)) add('pincode', 'Enter a valid PIN / postal code');
  });
export type CompanyInput = z.infer<typeof companyInput>;
type Upload = { buffer: Buffer; originalname: string; mimetype: string; size: number };

export const listInput = z.object({ q: z.string().trim().max(80).optional() });

// ───────────────────────────── Helpers ─────────────────────────────

/** Stored contacts (older rows: built from the mirrored columns). Exactly one is primary, listed first. */
function contactsOf(c: Pick<PlacementCompany, 'contacts' | 'contactName' | 'primaryEmail' | 'primaryPhone' | 'secondaryEmail' | 'secondaryPhone' | 'id'>): Contact[] {
  const raw = Array.isArray(c.contacts) ? (c.contacts as unknown[]) : [];
  let list = raw.map((x) => contactInput.safeParse(x)).filter((r) => r.success).map((r) => r.data);
  if (!list.length && c.contactName) list = [{ uid: `${c.id.slice(-8)}c`, name: c.contactName, designation: '', primaryEmail: c.primaryEmail ?? '', primaryPhone: c.primaryPhone ?? '', secondaryEmail: c.secondaryEmail ?? '', secondaryPhone: c.secondaryPhone ?? '', isPrimary: true }];
  return withPrimary(list);
}
function withPrimary(list: Contact[]): Contact[] {
  if (!list.length) return list;
  const i = Math.max(0, list.findIndex((x) => x.isPrimary));
  return [list[i]!, ...list.filter((_, j) => j !== i)].map((x, j) => ({ ...x, isPrimary: j === 0 }));
}

const auditActor = (ctx: Ctx) => ({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' as const });
const logoUrl = async (c: Pick<PlacementCompany, 'logoKey'>) => (c.logoKey ? storage.signedUrl(c.logoKey, 12 * 3600).catch(() => null) : null);

async function companyOr404(ctx: Ctx, id: string) {
  const c = await prisma.placementCompany.findFirst({ where: { id, collegeId: ctx.collegeId } });
  if (!c) throw errors.notFound('Company');
  return c;
}

async function storeLogo(ctx: Ctx, file: Upload) {
  checkFile(file, CATALOG.logo);
  const key = tenantKey(ctx.collegeId, 'placement', `company-logo-${Date.now()}-${file.originalname}`);
  await storage.put(key, file.buffer, file.mimetype);
  return { logoKey: key, logoName: file.originalname.slice(-120) };
}

async function nameTaken(ctx: Ctx, name: string, exceptId?: string) {
  const hit = await prisma.placementCompany.findFirst({ where: { collegeId: ctx.collegeId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (hit) throw errors.validation('A company with this name already exists', [{ path: 'name', message: 'A company with this name already exists' }]);
}

/** Drives, invited / attended / placed students (unique, in the viewer's scope) and offers — per company. */
async function statsFor(ctx: Ctx, companyIds: string[]) {
  const drives = await prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId, companyId: { in: companyIds } }, orderBy: { driveDate: 'desc' } });
  const cands = drives.length ? await prisma.placementDriveCandidate.findMany({ where: { driveId: { in: drives.map((d) => d.id) } } }) : [];
  const inScope = new Set(
    cands.length ? (await prisma.user.findMany({ where: { AND: [{ id: { in: [...new Set(cands.map((c) => c.userId))] } }, userScopeWhere(ctx, 'placement.companies.view')] }, select: { id: true } })).map((u) => u.id) : [],
  );
  const roundsBy = new Map(drives.map((d) => [d.id, roundsOf(d)]));
  type Driv = { invited: number; attended: number; selected: number };
  const perDrive = new Map<string, Driv>();
  const perCompany = new Map<string, { invited: Set<string>; attended: Set<string>; placed: Set<string>; offers: number }>();
  const placedRows: Array<{ userId: string; driveId: string }> = [];
  for (const d of drives) {
    perDrive.set(d.id, { invited: 0, attended: 0, selected: 0 });
    if (!perCompany.has(d.companyId!)) perCompany.set(d.companyId!, { invited: new Set(), attended: new Set(), placed: new Set(), offers: 0 });
  }
  for (const c of cands) {
    if (!inScope.has(c.userId)) continue;
    const d = drives.find((x) => x.id === c.driveId)!;
    const pd = perDrive.get(d.id)!;
    const pc = perCompany.get(d.companyId!)!;
    if (c.inviteStatus !== 'NOT_INVITED') {
      pd.invited++;
      pc.invited.add(c.userId);
    }
    if (c.response === 'ACCEPTED' && c.staffStatus === 'APPROVED' && !c.flagged) {
      pd.attended++;
      pc.attended.add(c.userId);
      if (finalOutcome(roundsBy.get(d.id)!, c) === 'FINAL_SELECTED') {
        pd.selected++;
        pc.placed.add(c.userId);
        pc.offers++;
        placedRows.push({ userId: c.userId, driveId: d.id });
      }
    }
  }
  return { drives, perDrive, perCompany, placedRows };
}

function shapeCompany(c: PlacementCompany) {
  return {
    id: c.id,
    name: c.name,
    about: c.about,
    industries: c.industries.length ? c.industries : c.industry ? [c.industry] : [],
    industry: c.industry ?? '',
    website: c.website ?? '',
    logoName: c.logoName,
    contacts: contactsOf(c),
    contactName: c.contactName ?? '',
    primaryEmail: c.primaryEmail ?? '',
    primaryPhone: c.primaryPhone ?? '',
    secondaryEmail: c.secondaryEmail ?? '',
    secondaryPhone: c.secondaryPhone ?? '',
    addressLine: c.addressLine ?? '',
    city: c.city ?? '',
    state: c.state ?? '',
    pincode: c.pincode ?? '',
    country: c.country ?? '',
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

// ───────────────────────────── Read ─────────────────────────────

export async function list(ctx: Ctx, q: z.infer<typeof listInput>) {
  const rows = await prisma.placementCompany.findMany({
    where: { collegeId: ctx.collegeId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { industry: { contains: q.q, mode: 'insensitive' } }, { city: { contains: q.q, mode: 'insensitive' } }] } : {}) },
    orderBy: { name: 'asc' },
  });
  const s = await statsFor(ctx, rows.map((r) => r.id));
  const p = ctx.access.perms;
  return {
    items: await Promise.all(
      rows.map(async (c) => {
        const ds = s.drives.filter((d) => d.companyId === c.id);
        const pc = s.perCompany.get(c.id);
        return {
          ...shapeCompany(c),
          logoUrl: await logoUrl(c),
          contactsCount: contactsOf(c).length,
          drives: ds.length,
          lastDrive: ds[0] ? shapeDrive(ds[0]).duration : null,
          upcoming: ds.filter((d) => shapeDrive(d).status !== 'COMPLETED').length,
          invited: pc?.invited.size ?? 0,
          attended: pc?.attended.size ?? 0,
          placed: pc?.placed.size ?? 0,
          offers: pc?.offers ?? 0,
        };
      }),
    ),
    can: { create: p.has('placement.companies.create'), edit: p.has('placement.companies.edit'), delete: p.has('placement.companies.delete'), addDrive: p.has('placement.drives.create') },
  };
}

export async function detail(ctx: Ctx, id: string) {
  const c = await companyOr404(ctx, id);
  const s = await statsFor(ctx, [id]);
  const pc = s.perCompany.get(id);
  const users = s.placedRows.length
    ? await prisma.user.findMany({ where: { id: { in: [...new Set(s.placedRows.map((r) => r.userId))] } }, select: { id: true, name: true, rollNumber: true, degree: { select: { shortName: true } }, department: { select: { code: true, name: true } }, section: { select: { name: true } }, batch: { select: { label: true } } } })
    : [];
  const p = ctx.access.perms;
  return {
    ...shapeCompany(c),
    logoUrl: await logoUrl(c),
    stats: { drives: s.drives.length, invited: pc?.invited.size ?? 0, attended: pc?.attended.size ?? 0, placed: pc?.placed.size ?? 0, offers: pc?.offers ?? 0 },
    drives: s.drives.map((d) => ({ ...shapeDrive(d), ...(s.perDrive.get(d.id) ?? { invited: 0, attended: 0, selected: 0 }) })),
    placed: s.placedRows
      .map((r) => {
        const u = users.find((x) => x.id === r.userId);
        const d = s.drives.find((x) => x.id === r.driveId)!;
        return { userId: r.userId, name: u?.name ?? '', roll: u?.rollNumber ?? '', degree: u?.degree?.shortName ?? '', department: u?.department?.name ?? '', section: u?.section?.name ?? '', batch: u?.batch?.label ?? '', driveId: d.id, role: d.role ?? '', date: shapeDrive(d).duration };
      })
      .sort((a, b) => a.roll.localeCompare(b.roll)),
    can: { edit: p.has('placement.companies.edit'), delete: p.has('placement.companies.delete') && !s.drives.length, addDrive: p.has('placement.drives.create') },
  };
}

/** For the drive form's company picker. */
export async function options(ctx: Ctx) {
  const rows = await prisma.placementCompany.findMany({ where: { collegeId: ctx.collegeId }, orderBy: { name: 'asc' } });
  return Promise.all(rows.map(async (c) => ({ id: c.id, name: c.name, about: c.about, industry: c.industry ?? '', industries: c.industries.length ? c.industries : c.industry ? [c.industry] : [], website: c.website ?? '', contactName: c.contactName ?? '', primaryEmail: c.primaryEmail ?? '', primaryPhone: c.primaryPhone ?? '', city: c.city ?? '', logoUrl: await logoUrl(c), createdAt: c.createdAt.toISOString() })));
}

// ───────────────────────────── Write ─────────────────────────────

const columns = (v: CompanyInput) => {
  const contacts = withPrimary(v.contacts);
  const p = contacts[0]!;
  return {
    name: v.name,
    about: v.about,
    industries: v.industries,
    industry: v.industries.join(', ') || null,
    website: v.website,
    contacts: contacts as unknown as Prisma.InputJsonValue,
    contactName: p.name,
    primaryEmail: p.primaryEmail,
    primaryPhone: p.primaryPhone,
    secondaryEmail: p.secondaryEmail || null,
    secondaryPhone: p.secondaryPhone || null,
    addressLine: v.addressLine,
    city: v.city,
    state: v.state,
    pincode: v.pincode,
    country: v.country,
  };
};

export async function create(ctx: Ctx, input: CompanyInput, logo?: Upload) {
  await nameTaken(ctx, input.name);
  const file = logo ? await storeLogo(ctx, logo) : null;
  const c = await prisma.placementCompany.create({ data: { collegeId: ctx.collegeId, ...columns(input), ...(file ?? {}), createdById: ctx.userId } });
  await audit(auditActor(ctx), { action: 'company.create', entityType: 'placement_company', entityId: c.id, summary: `added the company ${c.name}`, after: columns(input) });
  return detail(ctx, c.id);
}

export async function update(ctx: Ctx, id: string, input: CompanyInput, logo?: Upload) {
  const before = await companyOr404(ctx, id);
  await nameTaken(ctx, input.name, id);
  const file = logo ? await storeLogo(ctx, logo) : null;
  const clearLogo = !file && input.removeLogo;
  await prisma.placementCompany.update({ where: { id }, data: { ...columns(input), ...(file ?? {}), ...(clearLogo ? { logoKey: null, logoName: null } : {}) } });
  if ((file || clearLogo) && before.logoKey) await storage.remove(before.logoKey).catch(() => undefined);
  // Drives keep the company's name for older screens and history.
  if (before.name !== input.name) await prisma.placementDrive.updateMany({ where: { companyId: id }, data: { company: input.name } });
  await audit(auditActor(ctx), { action: 'company.update', entityType: 'placement_company', entityId: id, summary: `updated the company ${input.name}`, after: columns(input) });
  return detail(ctx, id);
}

export async function remove(ctx: Ctx, id: string) {
  const c = await companyOr404(ctx, id);
  const n = await prisma.placementDrive.count({ where: { companyId: id } });
  if (n) throw errors.conflict(`${c.name} has ${n} drive${n === 1 ? '' : 's'} — delete ${n === 1 ? 'it' : 'them'} first`);
  await prisma.placementCompany.delete({ where: { id } });
  if (c.logoKey) await storage.remove(c.logoKey).catch(() => undefined);
  await audit(auditActor(ctx), { action: 'company.delete', entityType: 'placement_company', entityId: id, summary: `deleted the company ${c.name}` });
  return { ok: true };
}
