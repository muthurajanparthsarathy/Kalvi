import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import { forTenant, prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { estimateQuantity, quote, type Quote } from '../core/billing.js';
import { registry } from '../core/modules/registry.js';
import { COLLEGE_ADMIN, provisionSystemRoles } from '../core/permissions/engine.js';
import { defaultTerms, PRESETS } from '../core/terminology/terms.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { issueToken, inviteUrl } from '../services/invites.js';
import { sendCollegeAdminInviteEmail } from '../services/emails.js';
import { addDays, fromYmd, termEnd, today, ymd } from '../lib/businessDate.js';
import { billing, firstInvoicePreview } from './invoices.js';
import { featuresOf, listPlans } from './plans.js';

// ───────────────────────────── Draft schema ─────────────────────────────

export const COLLEGE_TYPES = ['Engineering', 'Arts & Science', 'Polytechnic', 'Pharmacy', 'Management', 'Commerce', 'University', 'Medical'] as const;
export const DISCOUNT_LIMIT = 15;
/** Autonomous / affiliated college, or a university itself. Kept in the college's `draft` JSON (no column), so older colleges read null. */
export const INSTITUTION_KINDS = ['AUTONOMOUS', 'AFFILIATED', 'UNIVERSITY'] as const;
export type InstitutionKind = (typeof INSTITUTION_KINDS)[number];
export const institutionOf = (json: Prisma.JsonValue | null): InstitutionKind | null => {
  const v = (json as { institution?: unknown } | null)?.institution;
  return INSTITUTION_KINDS.includes(v as InstitutionKind) ? (v as InstitutionKind) : null;
};

export const collegeSection = z.object({
  name: z.string().trim().min(3, 'Enter the full college name').max(120),
  shortName: z.string().trim().min(2).max(60),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/, '2–8 letters or digits'),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, '3–40 lowercase letters, digits or dashes'),
  type: z.enum(COLLEGE_TYPES),
  institution: z.enum(INSTITUTION_KINDS).nullable().optional(),
  affiliation: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().min(2, 'Enter the city').max(60),
  // Required: the place of supply on every invoice, and whether GST is CGST + SGST or IGST.
  state: z.string().trim().min(2, 'Pick the state').max(60),
  students: z.coerce.number().int().min(50, 'At least 50 users').max(200_000),
  emailDomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Like meridian.edu.in')
    .optional()
    .or(z.literal('')),
});

const email = z.string().trim().toLowerCase().email('Enter a valid email');
export const adminSection = z.object({
  name: z.string().trim().min(2, 'Enter the administrator’s name').max(80),
  title: z.string().trim().max(80).optional().default(''),
  email,
  /** Step 3: the temporary password they first sign in with (kept only as a hash; they choose their own after). */
  password: z.string().min(8, 'At least 8 characters').max(72).optional(),
  backup: z.object({ name: z.string().trim().min(2).max(80), email }).nullable().optional().default(null),
});
type AdminState = { name: string; title: string; email: string; backup: { name: string; email: string } | null; passwordHash?: string };

export const modulesSection = z
  .array(
    z.object({
      key: z.string(),
      on: z.boolean(),
      pricingModel: z.enum(['PER_STUDENT', 'PER_PERSON', 'PER_RESIDENT', 'FLAT']),
      unitPrice: z.coerce.number().int().min(0).max(10_000_000),
      /** Features (resource keys) of the module switched off for this college. */
      disabled: z.array(z.string().max(40)).max(100).optional().default([]),
    }),
  )
  .refine((a) => a.every((m) => registry.get(m.key) && !registry.get(m.key)!.core), 'Unknown module')
  .refine((a) => a.every((m) => !m.on || registry.released(m.key)), 'A “coming soon” module can’t be sold yet');

export const commercialsSection = z.object({
  cycle: z.enum(['ANNUAL', 'SEMESTER', 'MONTHLY']),
  trialDays: z.union([z.literal(0), z.literal(14), z.literal(30)]),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a start date'),
  termMonths: z.union([z.literal(12), z.literal(24), z.literal(36)]),
  discountPct: z.coerce.number().min(0).max(50),
  poNumber: z.string().trim().max(60).optional().default(''),
  /** The platform fee a year — the plan's, or the core list price; set like Edit college → Pricing. */
  platformFee: z.coerce.number().int().min(0).max(10_000_000).optional(),
});

export type DraftState = {
  institution: InstitutionKind | null;
  /** The plan picked in Step 2 (null = modules priced one by one). */
  planKey: string | null;
  admin: AdminState;
  modules: z.infer<typeof modulesSection>;
  commercials: z.infer<typeof commercialsSection>;
  savedAt: string;
};

/** The platform fee from the core module's list price — what a college pays when no plan says otherwise. */
const listPlatformFee = () => registry.must('core').pricing.unitPrice;

function defaultDraft(): DraftState {
  return {
    institution: null,
    planKey: null,
    admin: { name: '', title: '', email: '', backup: null },
    modules: registry.modules().map((m) => ({ key: m.key, on: m.key === 'placement' || m.key === 'lms', pricingModel: m.pricing.model, unitPrice: m.pricing.unitPrice, disabled: [] })),
    // No discount and no trial until someone chooses them: picking a plan brings the plan's trial (onboarding Step 2).
    commercials: { cycle: 'ANNUAL', trialDays: 0, startsOn: ymd(today()), termMonths: 12, discountPct: 0, poNumber: '', platformFee: listPlatformFee() },
    savedAt: clock.now().toISOString(),
  };
}

function readDraft(json: Prisma.JsonValue | null): DraftState {
  const d = defaultDraft();
  const j = (json ?? {}) as Partial<DraftState>;
  // Merge in modules registered after the draft was saved.
  const mods = registry.modules().map((m) => {
    const x = j.modules?.find((y) => y.key === m.key);
    return x ? { ...x, disabled: x.disabled ?? [] } : { key: m.key, on: false, pricingModel: m.pricing.model, unitPrice: m.pricing.unitPrice, disabled: [] };
  });
  return { institution: institutionOf(json), planKey: j.planKey ?? null, admin: { ...d.admin, ...(j.admin ?? {}) }, modules: mods, commercials: { ...d.commercials, ...(j.commercials ?? {}) }, savedAt: j.savedAt ?? d.savedAt };
}

/** The modules a draft sells — on, and released (a "coming soon" one is never sold, even if an old draft has it on). */
const sold = (d: DraftState) => d.modules.filter((m) => m.on && registry.released(m.key));

export function draftQuote(students: number, d: DraftState): Quote {
  return quote({
    platformFee: d.commercials.platformFee ?? listPlatformFee(),
    discountPct: d.commercials.discountPct,
    gstPct: 18,
    cycle: d.commercials.cycle,
    lines: sold(d).map((m) => ({ moduleKey: m.key, pricingModel: m.pricingModel, unitPrice: m.unitPrice, quantity: estimateQuantity(m.pricingModel, students) })),
  });
}

/** The first invoice the draft will become — the invoice code's own rules (trial, billing cycle, rounding, GST split). */
async function draftFirstInvoice(c: { studentsLicensed: number; state: string | null }, d: DraftState) {
  const start = fromYmd(d.commercials.startsOn);
  const trialEndsOn = d.commercials.trialDays ? addDays(start, d.commercials.trialDays) : null;
  return firstInvoicePreview({
    startsOn: start,
    renewsOn: termEnd(start, d.commercials.termMonths),
    trialEndsOn,
    cycle: d.commercials.cycle,
    platformFee: d.commercials.platformFee ?? listPlatformFee(),
    discountPct: d.commercials.discountPct,
    gstPct: 18,
    buyerState: c.state,
    items: sold(d).map((m) => ({ moduleKey: m.key, pricingModel: m.pricingModel, unitPrice: m.unitPrice, quantity: estimateQuantity(m.pricingModel, c.studentsLicensed) })),
  });
}

function checks(c: { emailDomain: string | null; slug: string }, d: DraftState) {
  const domain = d.admin.email.split('@')[1] ?? '';
  const adminOk = adminSection.safeParse({ ...d.admin, password: undefined }).success;
  return [
    { key: 'slug', ok: true, label: 'Workspace address reserved', blocking: true },
    { key: 'admin', ok: adminOk, label: adminOk ? 'Administrator details complete' : 'Add the College Admin’s name and email', blocking: true },
    { key: 'password', ok: !!d.admin.passwordHash, label: d.admin.passwordHash ? 'Temporary password set for the admin' : 'Set the admin’s temporary password (Step 3)', blocking: true },
    {
      key: 'domain',
      ok: !!c.emailDomain && domain === c.emailDomain,
      label: !c.emailDomain ? 'No college email domain to verify against' : domain === c.emailDomain ? 'Admin email matches college domain' : `Admin email isn’t on ${c.emailDomain}`,
      blocking: false,
    },
    { key: 'modules', ok: d.modules.some((m) => m.on), label: 'At least one module', blocking: true },
    { key: 'discount', ok: d.commercials.discountPct <= DISCOUNT_LIMIT, label: d.commercials.discountPct <= DISCOUNT_LIMIT ? 'Discount within your limit' : `Discount above ${DISCOUNT_LIMIT}% — needs Finance approval`, blocking: true },
    { key: 'backup', ok: !!d.admin.backup, label: d.admin.backup ? 'Backup administrator added' : 'No backup administrator. You can add one later from the college page.', blocking: false, recommendation: true },
  ];
}

export async function getDraft(id: string) {
  const c = await prisma.college.findUnique({ where: { id } });
  if (!c) throw errors.notFound('College');
  const d = readDraft(c.draft);
  const q = draftQuote(c.studentsLicensed, d);
  const { passwordHash, ...admin } = d.admin;
  const [plans, first, seller] = await Promise.all([listPlans({ activeOnly: true }), draftFirstInvoice(c, d), billing()]);
  return {
    id: c.id,
    stage: c.stage,
    college: { name: c.name, shortName: c.shortName, code: c.code, slug: c.slug, type: c.type, institution: institutionOf(c.draft), affiliation: c.affiliation ?? '', city: c.city ?? '', state: c.state ?? '', students: c.studentsLicensed, emailDomain: c.emailDomain ?? '' },
    // The temporary password never leaves the server — only whether one is set.
    draft: { ...d, admin: { ...admin, hasPassword: !!passwordHash } },
    plans: plans.items,
    quote: q,
    /** Exactly what will be invoiced first: its date, period, amount and GST split (null = nothing billable). */
    firstInvoice: first,
    /** Kalvi's state — GST is CGST + SGST when the college is in it, IGST otherwise. */
    sellerState: seller.state || null,
    catalog: registry.modules().map((m) => ({ key: m.key, name: m.name, description: m.description, color: m.color, icon: m.icon, pricing: m.pricing, quantity: estimateQuantity(m.pricing.model, c.studentsLicensed), built: m.built, features: featuresOf(m.key) })),
    checks: checks(c, d),
    /** The core list price — what "Platform fee" starts at when no plan sets one. */
    platformFee: listPlatformFee(),
    discountLimit: DISCOUNT_LIMIT,
  };
}

export async function availability(code?: string, slug?: string, excludeId?: string) {
  const [byCode, bySlug] = await Promise.all([
    code ? prisma.college.findFirst({ where: { code: code.toUpperCase(), NOT: excludeId ? { id: excludeId } : undefined }, select: { id: true } }) : null,
    slug ? prisma.college.findFirst({ where: { slug: slug.toLowerCase(), NOT: excludeId ? { id: excludeId } : undefined }, select: { id: true } }) : null,
  ]);
  return { code: code ? !byCode : null, slug: slug ? !bySlug : null };
}

export async function createDraft(input: z.infer<typeof collegeSection>, actor: AuditActor) {
  const a = await availability(input.code, input.slug);
  if (a.code === false) throw errors.conflict('That college code is taken', { field: 'code' });
  if (a.slug === false) throw errors.conflict('That workspace address is taken', { field: 'slug' });
  const now = clock.now();
  const c = await prisma.college.create({
    data: {
      name: input.name,
      shortName: input.shortName,
      code: input.code,
      slug: input.slug,
      type: input.type,
      affiliation: input.institution === 'UNIVERSITY' ? null : input.affiliation || null,
      city: input.city,
      state: input.state || null,
      studentsLicensed: input.students,
      emailDomain: input.emailDomain || null,
      stage: 'DRAFT',
      stageChangedAt: now,
      accountOwner: actor.actorName ?? null,
      createdById: actor.actorId ?? null,
      draft: { ...defaultDraft(), institution: input.institution ?? null } as unknown as Prisma.InputJsonValue,
      createdAt: now,
    },
  });
  await audit({ ...actor, collegeId: c.id }, { action: 'create', entityType: 'college', entityId: c.id, summary: `started a draft for ${c.name}`, after: input });
  return getDraft(c.id);
}

export async function updateDraft(
  id: string,
  patch: { college?: z.infer<typeof collegeSection>; admin?: z.infer<typeof adminSection>; modules?: z.infer<typeof modulesSection>; commercials?: z.infer<typeof commercialsSection>; planKey?: string | null },
) {
  const c = await prisma.college.findUnique({ where: { id } });
  if (!c) throw errors.notFound('College');
  if (c.stage !== 'DRAFT') throw errors.conflict('This college is already activated');
  const d = readDraft(c.draft);
  if (patch.college) {
    const a = await availability(patch.college.code, patch.college.slug, id);
    if (a.code === false) throw errors.conflict('That college code is taken', { field: 'code' });
    if (a.slug === false) throw errors.conflict('That workspace address is taken', { field: 'slug' });
  }
  let admin: AdminState = d.admin;
  if (patch.admin) {
    const taken = await prisma.user.findUnique({ where: { email: patch.admin.email }, select: { id: true } });
    if (taken) throw errors.conflict('That email already has a Kalvi account', { field: 'admin.email' });
    const { password, ...rest } = patch.admin;
    // A new password is hashed here; none sent keeps the one set before (unless the email changed).
    const keep = !password && d.admin.email === rest.email ? d.admin.passwordHash : undefined;
    admin = { ...rest, backup: rest.backup ?? null, ...(password ? { passwordHash: await hashPassword(password) } : keep ? { passwordHash: keep } : {}) };
  }
  if (patch.modules) {
    for (const m of patch.modules) {
      const known = new Set(featuresOf(m.key).map((f) => f.key));
      m.disabled = (m.disabled ?? []).filter((f) => known.has(f));
    }
  }
  const next: DraftState = {
    institution: patch.college && patch.college.institution !== undefined ? patch.college.institution : d.institution,
    planKey: patch.planKey !== undefined ? patch.planKey : d.planKey,
    admin,
    modules: patch.modules ?? d.modules,
    commercials: patch.commercials ?? d.commercials,
    savedAt: clock.now().toISOString(),
  };
  await prisma.college.update({
    where: { id },
    data: {
      ...(patch.college
        ? {
            name: patch.college.name,
            shortName: patch.college.shortName,
            code: patch.college.code,
            slug: patch.college.slug,
            type: patch.college.type,
            affiliation: patch.college.institution === 'UNIVERSITY' ? null : patch.college.affiliation || null,
            city: patch.college.city,
            state: patch.college.state || null,
            studentsLicensed: patch.college.students,
            emailDomain: patch.college.emailDomain || null,
          }
        : {}),
      draft: next as unknown as Prisma.InputJsonValue,
    },
  });
  return getDraft(id);
}

export async function discardDraft(id: string, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id }, select: { stage: true, name: true } });
  if (!c) throw errors.notFound('College');
  if (c.stage !== 'DRAFT') throw errors.conflict('Only drafts can be discarded');
  await prisma.college.delete({ where: { id } });
  await audit({ ...actor, collegeId: null }, { action: 'delete', entityType: 'college', entityId: id, summary: `discarded the draft for ${c.name}` });
  return { ok: true };
}

// ───────────────────────────── Activation ─────────────────────────────

/** One-time results (invite link) kept in memory for the activating admin only. */
const results = new Map<string, { inviteUrl: string; expiresAt: string; at: number }>();
const STEP_MIN_MS = 450;

function presetFor(type: string): keyof typeof PRESETS {
  if (type === 'Arts & Science' || type === 'Commerce') return 'arts';
  if (type === 'University') return 'university';
  return 'default';
}

export async function activate(id: string, confirm: string, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id } });
  if (!c) throw errors.notFound('College');
  if (c.stage !== 'DRAFT') throw errors.conflict('This college is already activated');
  if (confirm.trim().toUpperCase() !== c.code) throw errors.validation('Type the college code to confirm', [{ path: 'confirm', message: `Type ${c.code} to confirm` }]);
  const d = readDraft(c.draft);
  const failing = checks(c, d).filter((x) => x.blocking && !x.ok);
  if (failing.length) throw errors.validation('Fix these before activating', failing.map((f) => ({ path: f.key, message: f.label })));
  const running = await prisma.provisioningRun.findFirst({ where: { collegeId: id, status: 'RUNNING' } });
  if (running) return { runId: running.id };

  const run = await prisma.provisioningRun.create({ data: { collegeId: id, step: 0, status: 'RUNNING', actorId: actor.actorId ?? null, startedAt: clock.now() } });
  void provision(run.id, c.id, d, actor).catch(async (err) => {
    logger.error({ err, collegeId: id }, 'provisioning failed');
    await prisma.provisioningRun.update({ where: { id: run.id }, data: { status: 'FAILED', error: err instanceof Error ? err.message.slice(0, 500) : 'Provisioning failed', finishedAt: clock.now() } });
  });
  return { runId: run.id };
}

async function provision(runId: string, collegeId: string, d: DraftState, actor: AuditActor) {
  const tick = async (step: number, startedAt: number) => {
    const wait = STEP_MIN_MS - (Date.now() - startedAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await prisma.provisioningRun.update({ where: { id: runId }, data: { step } });
  };
  const db = forTenant(collegeId);
  const now = clock.now();
  const enabled = sold(d);
  const start = fromYmd(d.commercials.startsOn);
  const trialEnds = d.commercials.trialDays ? addDays(start, d.commercials.trialDays) : null;
  const renewsOn = termEnd(start, d.commercials.termMonths);

  const adminIds = await db.$transaction(
    async (tx) => {
      // 1. Create the tenant
      let t = Date.now();
      const college = await tx.college.update({
        where: { id: collegeId },
        data: { stage: 'INVITED', stageChangedAt: now, activatedAt: now, terminologyPreset: presetFor((await tx.college.findUniqueOrThrow({ where: { id: collegeId } })).type) },
      });
      await tick(1, t);

      // 2. College Admin (the college creates every other role) + default terminology
      t = Date.now();
      await provisionSystemRoles(tx, collegeId, [COLLEGE_ADMIN]);
      const terms = defaultTerms(college.terminologyPreset);
      await tx.terminology.createMany({ data: Object.entries(terms).map(([key, v]) => ({ collegeId, key, singular: v.singular, plural: v.plural, publishedAt: now })), skipDuplicates: true });
      await tick(2, t);

      // 3. Register enabled modules (permissions are global; settings + widgets per college)
      t = Date.now();
      for (const m of enabled) {
        const man = registry.must(m.key);
        await tx.moduleSetting.create({ data: { collegeId, moduleKey: m.key, settings: man.defaultSettings as Prisma.InputJsonValue } });
      }
      await tick(3, t);

      // 4. Subscription + trial
      t = Date.now();
      const sub = await tx.subscription.create({
        data: {
          collegeId,
          status: trialEnds ? 'TRIAL' : 'ACTIVE',
          billingCycle: d.commercials.cycle,
          studentCount: college.studentsLicensed,
          platformFee: d.commercials.platformFee ?? listPlatformFee(),
          discountPct: d.commercials.discountPct,
          gstPct: 18,
          startsOn: start,
          renewsOn,
          trialEndsOn: trialEnds,
          poNumber: d.commercials.poNumber || null,
          planKey: d.planKey,
          createdAt: now,
        },
      });
      await tx.subscriptionItem.createMany({
        data: enabled.map((m) => ({
          collegeId,
          subscriptionId: sub.id,
          moduleKey: m.key,
          status: trialEnds ? 'TRIAL' : 'ACTIVE',
          pricingModel: m.pricingModel,
          unitPrice: m.unitPrice,
          quantity: estimateQuantity(m.pricingModel, college.studentsLicensed),
          trialEndsOn: trialEnds,
          enabledAt: now,
          disabledFeatures: m.disabled ?? [],
        })),
      });
      await tick(4, t);

      // 5a. College Admin account(s) — invite email goes out after commit
      const role = await tx.role.findFirstOrThrow({ where: { collegeId, key: COLLEGE_ADMIN } });
      const people: Array<{ name: string; email: string; title: string }> = [
        { name: d.admin.name, email: d.admin.email, title: d.admin.title || 'College Admin' },
        ...(d.admin.backup ? [{ name: d.admin.backup.name, email: d.admin.backup.email, title: 'College Admin' }] : []),
      ];
      const ids: string[] = [];
      for (const [i, p] of people.entries()) {
        // The main admin signs in with the temporary password set in Step 3 (and must change it); a backup is invited.
        const withPassword = i === 0 && !!d.admin.passwordHash;
        const u = await tx.user.create({
          data: {
            collegeId, name: p.name, email: p.email, kind: 'STAFF', designation: p.title, createdAt: now,
            ...(withPassword ? { status: 'ACTIVE' as const, emailVerified: true, mustChangePassword: true, activatedAt: now } : { status: 'NOT_INVITED' as const }),
          },
        });
        if (withPassword) await tx.account.create({ data: { id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: d.admin.passwordHash! } });
        await tx.userRole.create({ data: { collegeId, userId: u.id, roleId: role.id } });
        if (!withPassword) ids.push(u.id);
      }
      await audit({ ...actor, collegeId }, { action: 'college.activated', entityType: 'college', entityId: collegeId, summary: `activated ${college.name}`, after: { modules: enabled.map((m) => m.key), trialDays: d.commercials.trialDays } }, tx);
      return ids;
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  // The admin signs in with the temporary password — nothing to wait for: the college is setting up.
  if (d.admin.passwordHash) await prisma.college.update({ where: { id: collegeId }, data: { stage: 'SETTING_UP', stageChangedAt: clock.now() } });

  // 5b. Invite the administrator(s) — a backup admin, or the main one when no temporary password was set
  const t = Date.now();
  let first: { inviteUrl: string; expiresAt: string } | null = null;
  for (const userId of adminIds) {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { token, expiresAt } = await issueToken(userId, collegeId, 'COLLEGE_ADMIN_INVITE', 3);
    const url = inviteUrl(token);
    const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId } });
    const res = await sendCollegeAdminInviteEmail({ collegeId, userId, email: u.email, name: u.name, collegeName: college.name, url, expiresAt, trialDays: d.commercials.trialDays });
    await prisma.user.update({ where: { id: userId }, data: { status: res.status === 'BOUNCED' || res.status === 'FAILED' ? 'BOUNCED' : 'INVITED', invitedAt: clock.now() } });
    first ??= { inviteUrl: url, expiresAt: expiresAt.toISOString() };
  }
  if (first) results.set(runId, { ...first, at: Date.now() });
  await tick(5, t);
  await prisma.provisioningRun.update({ where: { id: runId }, data: { status: 'DONE', finishedAt: clock.now() } });
  for (const m of enabled) await registry.get(m.key)?.hooks?.onModuleEnabled?.({ collegeId, actorId: actor.actorId ?? null, source: 'platform' });
}

export async function provisioningStatus(collegeId: string, actorId: string) {
  const run = await prisma.provisioningRun.findFirst({ where: { collegeId }, orderBy: { startedAt: 'desc' } });
  if (!run) return { status: 'NONE' as const, step: 0 };
  const r = results.get(run.id);
  // The raw invite link is only ever shown to the person who activated, for 15 minutes.
  const reveal = r && run.actorId === actorId && Date.now() - r.at < 15 * 60_000;
  return {
    status: run.status as 'RUNNING' | 'DONE' | 'FAILED',
    step: run.step,
    error: run.error,
    inviteUrl: reveal ? r!.inviteUrl : null,
    inviteExpiresAt: r?.expiresAt ?? null,
  };
}
