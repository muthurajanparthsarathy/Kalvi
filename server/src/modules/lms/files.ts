/**
 * The LMS's stored files, shared: a duplicated course points at the very files of the course it came from (nothing is
 * uploaded again — duplicate.ts), and an animation's copy at its source's. So a file is removed from storage only when
 * no row anywhere still uses it — call these after the rows that used it are gone or changed, never before.
 */
import { prisma } from '../../db/prisma.js';
import { storage } from '../../services/storage.js';
import { previewKeys } from './preview.js';

/** Which of these stored files some row still uses: a resource (its file or preview), a question's or skill question's
 * picture, a bank question's, a course's picture, an animation's asset or video. */
export async function stillUsed(keys: string[]): Promise<Set<string>> {
  const used = new Set<string>();
  if (!keys.length) return used;
  const any = { in: keys };
  const [resources, questions, skills, bank, courses, assets, animations, renders] = await Promise.all([
    prisma.lmsResource.findMany({ where: { OR: [{ fileKey: any }, { previewKey: any }] }, select: { fileKey: true, previewKey: true } }),
    prisma.lmsQuestion.findMany({ where: { imageKey: any }, select: { imageKey: true } }),
    prisma.lmsSkillQuestion.findMany({ where: { imageKey: any }, select: { imageKey: true } }),
    prisma.lmsBankQuestion.findMany({ where: { imageKey: any }, select: { imageKey: true } }),
    prisma.lmsCourse.findMany({ where: { imageKey: any }, select: { imageKey: true } }),
    prisma.lmsAnimationAsset.findMany({ where: { fileKey: any }, select: { fileKey: true } }),
    prisma.lmsAnimation.findMany({ where: { outputKey: any }, select: { outputKey: true } }),
    prisma.lmsAnimationRender.findMany({ where: { outputKey: any }, select: { outputKey: true } }),
  ]);
  for (const r of resources) for (const k of [r.fileKey, r.previewKey]) if (k) used.add(k);
  for (const k of [
    ...questions.map((x) => x.imageKey),
    ...skills.map((x) => x.imageKey),
    ...bank.map((x) => x.imageKey),
    ...courses.map((x) => x.imageKey),
    ...assets.map((x) => x.fileKey),
    ...animations.map((x) => x.outputKey),
    ...renders.map((x) => x.outputKey),
  ])
    if (k) used.add(k);
  return used;
}

/** Removes the stored files nothing uses any more (the others stay: another course or copy still shows them). */
export async function removeUnused(keys: Array<string | null | undefined>) {
  const all = [...new Set(keys.filter((k): k is string => !!k))];
  if (!all.length) return;
  const used = await stillUsed(all);
  for (const k of all) if (!used.has(k)) await storage.remove(k).catch(() => null);
}

/** A slide deck's or document's preview — its PDF and the slide show beside it — removed the same way: the PDF's key is
 * what a resource keeps, so whether it's still used decides for both. */
export async function removeUnusedPreviews(previews: Array<string | null | undefined>) {
  const all = [...new Set(previews.filter((k): k is string => !!k))];
  if (!all.length) return;
  const used = await stillUsed(all);
  for (const k of all) if (!used.has(k)) for (const x of previewKeys({ previewKey: k })) await storage.remove(x).catch(() => null);
}
