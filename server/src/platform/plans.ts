/**
 * Platform → Plans & pricing: the plans the Super Admin sells. A plan is its modules — each with a pricing model, a
 * unit price and any of its features switched off — plus the platform fee, the free trial and a student limit.
 * Onboarding picks a plan for a new college (Step 2), then its modules, prices and features can still be adjusted.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { registry } from '../core/modules/registry.js';
import { errors } from '../lib/errors.js';

const planModule = z.object({
  key: z.string().trim().min(1).max(40),
  pricingModel: z.enum(['PER_STUDENT', 'PER_PERSON', 'PER_RESIDENT', 'FLAT']),
  unitPrice: z.coerce.number().int().min(0).max(10_000_000),
  /** Feature (resource) keys switched off in this module. */
  disabled: z.array(z.string().trim().min(1).max(40)).max(100).default([]),
});
export type PlanModule = z.infer<typeof planModule>;

export const planInput = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, '3–40 lowercase letters, digits or dashes'),
  name: z.string().trim().min(2, 'Name the plan').max(60),
  description: z.string().trim().max(240).optional().default(''),
  modules: z.array(planModule).min(1, 'Add at least one module').max(40),
  platformFee: z.coerce.number().int().min(0).max(10_000_000),
  trialDays: z.union([z.literal(0), z.literal(14), z.literal(30)]),
  maxStudents: z.coerce.number().int().min(50).max(500_000).nullable().optional().default(null),
  featured: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
});
export const planPatch = planInput.partial().omit({ key: true });

/** A module's features — what can be switched off. */
export function featuresOf(moduleKey: string) {
  return (registry.get(moduleKey)?.resources ?? []).map((r) => ({ key: r.key, label: r.label, hint: r.hint ?? '' }));
}

/** `had`: the plan's modules before this change — a "coming soon" one already in it may stay (never billed). */
function checkModules(mods: PlanModule[], had: string[] = []) {
  const seen = new Set<string>();
  for (const m of mods) {
    const man = registry.get(m.key);
    if (!man || man.core) throw errors.validation(`Unknown module “${m.key}”`, [{ path: 'modules', message: 'Unknown module' }]);
    if (!registry.released(m.key) && !had.includes(m.key)) throw errors.validation(`${man.name} is coming soon — it can’t be added to a plan yet`, [{ path: 'modules', message: 'Coming soon' }]);
    if (seen.has(m.key)) throw errors.validation(`${man.name} is in the plan twice`, [{ path: 'modules', message: 'Twice' }]);
    seen.add(m.key);
    const known = new Set(featuresOf(m.key).map((f) => f.key));
    const odd = m.disabled.find((f) => !known.has(f));
    if (odd) throw errors.validation(`${man.name} has no feature “${odd}”`, [{ path: 'modules', message: 'Unknown feature' }]);
  }
}

const readModules = (v: Prisma.JsonValue): PlanModule[] => {
  const r = z.array(planModule).safeParse(v);
  return r.success ? r.data.filter((m) => registry.get(m.key)) : [];
};

/** A plan as the console shows it: its modules named, and the yearly price per student of its per-student modules. */
function view(p: Awaited<ReturnType<typeof prisma.plan.findFirstOrThrow>>) {
  const modules = readModules(p.modules).map((m) => {
    const man = registry.must(m.key);
    const features = featuresOf(m.key);
    // released: false — "coming soon": shown on the plan, never switched on or billed.
    return { ...m, name: man.name, color: man.color, icon: man.icon, features: features.length, featuresOn: features.length - m.disabled.length, released: registry.released(m.key) };
  });
  return {
    id: p.id,
    key: p.key,
    name: p.name,
    description: p.description ?? '',
    modules,
    platformFee: p.platformFee,
    trialDays: p.trialDays as 0 | 14 | 30,
    maxStudents: p.maxStudents,
    featured: p.featured,
    active: p.active,
    sortOrder: p.sortOrder,
    perStudent: modules.filter((m) => m.released && m.pricingModel === 'PER_STUDENT').reduce((n, m) => n + m.unitPrice, 0),
    updatedAt: p.updatedAt.toISOString(),
  };
}
export type PlanView = ReturnType<typeof view>;

/** The plans — with three to start from the first time (Starter, Standard, Premium) from the modules' list prices. */
export async function listPlans(opts: { activeOnly?: boolean } = {}) {
  if (!(await prisma.plan.count())) await seedPlans();
  const rows = await prisma.plan.findMany({ where: opts.activeOnly ? { active: true } : {}, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  const used = await prisma.subscription.groupBy({ by: ['planKey'], where: { planKey: { not: null } }, _count: { _all: true } });
  return {
    items: rows.map((p) => ({ ...view(p), colleges: used.find((u) => u.planKey === p.key)?._count._all ?? 0 })),
    catalog: registry.modules().map((m) => ({ key: m.key, name: m.name, description: m.description, color: m.color, icon: m.icon, pricing: m.pricing, built: m.built, features: featuresOf(m.key) })),
    platformFee: registry.must('core').pricing.unitPrice,
  };
}

async function seedPlans() {
  const price = (key: string) => {
    const m = registry.get(key);
    return m ? { key, pricingModel: m.pricing.model, unitPrice: m.pricing.unitPrice, disabled: [] as string[] } : null;
  };
  const pick = (keys: string[]) => keys.map(price).filter((m): m is PlanModule => !!m);
  const all = registry.modules().map((m) => m.key);
  const fee = registry.must('core').pricing.unitPrice;
  const plans = [
    { key: 'starter', name: 'Starter', description: 'Placement for a college getting started — one module, the essentials.', modules: pick(['placement']), platformFee: fee, trialDays: 30, maxStudents: 2000, featured: false, sortOrder: 0 },
    { key: 'standard', name: 'Standard', description: 'Placement and Hall booking — the most chosen plan.', modules: pick(['placement', 'hall']), platformFee: fee, trialDays: 30, maxStudents: 5000, featured: true, sortOrder: 1 },
    { key: 'premium', name: 'Premium', description: 'Every module, every feature — no limit on students.', modules: pick(all), platformFee: fee, trialDays: 30, maxStudents: null, featured: false, sortOrder: 2 },
  ];
  const rows: Prisma.PlanCreateManyInput[] = plans.map((p) => ({ key: p.key, name: p.name, description: p.description, modules: p.modules as unknown as Prisma.InputJsonValue, platformFee: p.platformFee, trialDays: p.trialDays, maxStudents: p.maxStudents, featured: p.featured, sortOrder: p.sortOrder }));
  await prisma.plan.createMany({ data: rows, skipDuplicates: true });
}

export async function createPlan(input: z.infer<typeof planInput>, actor: AuditActor) {
  checkModules(input.modules);
  if (await prisma.plan.findUnique({ where: { key: input.key }, select: { id: true } })) throw errors.conflict('A plan already uses that key', { field: 'key' });
  const last = await prisma.plan.aggregate({ _max: { sortOrder: true } });
  const data: Prisma.PlanCreateInput = {
    key: input.key,
    name: input.name,
    description: input.description || null,
    modules: input.modules as unknown as Prisma.InputJsonValue,
    platformFee: input.platformFee,
    trialDays: input.trialDays,
    maxStudents: input.maxStudents ?? null,
    featured: input.featured,
    active: input.active,
    sortOrder: (last._max.sortOrder ?? 0) + 1,
  };
  const p = await prisma.plan.create({ data });
  await audit({ ...actor, collegeId: null }, { action: 'create', entityType: 'plan', entityId: p.id, summary: `added the plan ${p.name}` });
  return view(p);
}

export async function updatePlan(id: string, input: z.infer<typeof planPatch>, actor: AuditActor) {
  const cur = await prisma.plan.findUnique({ where: { id } });
  if (!cur) throw errors.notFound('Plan');
  if (input.modules) checkModules(input.modules, readModules(cur.modules).map((m) => m.key));
  const data: Prisma.PlanUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description || null;
  if (input.modules) data.modules = input.modules as unknown as Prisma.InputJsonValue;
  if (input.platformFee !== undefined) data.platformFee = input.platformFee;
  if (input.trialDays !== undefined) data.trialDays = input.trialDays;
  if (input.maxStudents !== undefined) data.maxStudents = input.maxStudents;
  if (input.featured !== undefined) data.featured = input.featured;
  if (input.active !== undefined) data.active = input.active;
  const p = await prisma.plan.update({ where: { id }, data });
  await audit({ ...actor, collegeId: null }, { action: 'update', entityType: 'plan', entityId: id, summary: `changed the plan ${p.name}` });
  return view(p);
}

/** Delete a plan no college was sold on; one in use can only be switched off (it stays on those colleges). */
export async function deletePlan(id: string, actor: AuditActor) {
  const p = await prisma.plan.findUnique({ where: { id } });
  if (!p) throw errors.notFound('Plan');
  const used = await prisma.subscription.count({ where: { planKey: p.key } });
  if (used) throw errors.conflict(`${used} college${used === 1 ? ' is' : 's are'} on ${p.name} — switch it off instead`);
  await prisma.plan.delete({ where: { id } });
  await audit({ ...actor, collegeId: null }, { action: 'delete', entityType: 'plan', entityId: id, summary: `deleted the plan ${p.name}` });
  return { ok: true };
}
