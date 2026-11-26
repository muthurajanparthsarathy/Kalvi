import { z } from 'zod';
import { forTenant, prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { defaultTerms, GLOSSARY, PRESETS } from '../core/terminology/terms.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';

/** Glossary with published + draft values. Modules' keys appear under the core glossary. */
export async function getTerminology(collegeId: string) {
  const db = forTenant(collegeId);
  const [college, rows] = await Promise.all([prisma.college.findUniqueOrThrow({ where: { id: collegeId }, select: { terminologyPreset: true, name: true } }), db.terminology.findMany()]);
  const defaults = defaultTerms();
  const keys = [...GLOSSARY.map((g) => g.key), ...Object.keys(defaults).filter((k) => !GLOSSARY.some((g) => g.key === k))];
  const items = keys.map((key) => {
    const r = rows.find((x) => x.key === key);
    const published = r ? { singular: r.singular, plural: r.plural } : defaults[key]!;
    const draft = r?.draftSingular != null && r?.draftPlural != null ? { singular: r.draftSingular, plural: r.draftPlural } : null;
    return { key, system: GLOSSARY.find((g) => g.key === key)?.system ?? key.replace('label.', '').replace(/_/g, ' '), core: GLOSSARY.some((g) => g.key === key), published, draft };
  });
  return {
    preset: college.terminologyPreset,
    presets: Object.entries(PRESETS).map(([id, p]) => ({ id, name: p.name, terms: p.terms })),
    items,
    unpublished: items.filter((i) => i.draft).length,
    lastPublishedAt: rows.reduce<Date | null>((a, r) => (r.publishedAt && (!a || r.publishedAt > a) ? r.publishedAt : a), null),
  };
}

const termValue = z.object({ singular: z.string().trim().min(1).max(40), plural: z.string().trim().min(1).max(40) });
export const draftInput = z.object({ preset: z.enum(['default', 'university', 'arts', 'intl']).optional(), terms: z.record(z.string().regex(/^label\.[a-z_]+$/), termValue) });

/** Save unpublished edits. A draft equal to the published value is cleared. */
export async function saveDraft(collegeId: string, input: z.infer<typeof draftInput>) {
  const db = forTenant(collegeId);
  const defaults = defaultTerms();
  const rows = await db.terminology.findMany();
  for (const [key, v] of Object.entries(input.terms)) {
    if (!defaults[key]) throw errors.badRequest(`Unknown label ${key}`);
    const r = rows.find((x) => x.key === key);
    const published = r ? { singular: r.singular, plural: r.plural } : defaults[key]!;
    const same = published.singular === v.singular && published.plural === v.plural;
    if (r) await db.terminology.update({ where: { id: r.id }, data: { draftSingular: same ? null : v.singular, draftPlural: same ? null : v.plural } });
    else if (!same) await db.terminology.create({ data: { collegeId, key, singular: published.singular, plural: published.plural, draftSingular: v.singular, draftPlural: v.plural } });
  }
  if (input.preset) await prisma.college.update({ where: { id: collegeId }, data: { terminologyPreset: input.preset } });
  return getTerminology(collegeId);
}

export async function publish(collegeId: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const drafts = await db.terminology.findMany({ where: { draftSingular: { not: null } } });
  const now = clock.now();
  await db.$transaction(async (tx) => {
    for (const r of drafts) {
      await tx.terminology.update({ where: { id: r.id }, data: { singular: r.draftSingular!, plural: r.draftPlural!, draftSingular: null, draftPlural: null, publishedAt: now } });
    }
    // Mark the glossary reviewed even with no changes (Setup step 3).
    const defaults = defaultTerms();
    const existing = new Set((await tx.terminology.findMany({ select: { key: true } })).map((r) => r.key));
    const missing = Object.entries(defaults).filter(([k]) => !existing.has(k));
    if (missing.length) await tx.terminology.createMany({ data: missing.map(([key, v]) => ({ collegeId, key, singular: v.singular, plural: v.plural, publishedAt: now })) });
    await tx.terminology.updateMany({ where: { publishedAt: null }, data: { publishedAt: now } });
    await audit(
      { ...actor, collegeId },
      {
        action: 'terminology.publish',
        entityType: 'terminology',
        summary: drafts.length ? `published ${drafts.length} label change${drafts.length > 1 ? 's' : ''}` : 'reviewed terminology',
        before: Object.fromEntries(drafts.map((r) => [r.key, { singular: r.singular, plural: r.plural }])),
        after: Object.fromEntries(drafts.map((r) => [r.key, { singular: r.draftSingular, plural: r.draftPlural }])),
      },
      tx,
    );
  });
  return getTerminology(collegeId);
}

export async function discardDraft(collegeId: string) {
  await forTenant(collegeId).terminology.updateMany({ data: { draftSingular: null, draftPlural: null } });
  return getTerminology(collegeId);
}
