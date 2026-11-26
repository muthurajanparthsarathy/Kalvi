/**
 * A course's tab pages: for each outline item (or the whole course), what its tabs hold — a Learning tabs course's
 * Learn, Why, Deep, Visual, Try, Challenge, Project, Recall, Time and Practice, or a structure-grid course's teaching
 * elements (Learn, Practical, Practice, Test your skills …). Each tab has its own format (the sections the
 * client's lib/tabFormats.ts lays out: text, points, code, tables, questions …); a page is stored as those sections'
 * values, as JSON. Staff who may add resources write them; everyone in the course reads them. Questions in them are
 * self-checks: nothing a student answers is kept.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';
import { courseAccess, needCourse, type Ctx } from './common.js';
import { courseTabs, tabTakes, USUAL_TABS } from './setup.js';

/** The usual tabs, in order (setup.ts; the client keeps the same list, lib/lms.ts LEARNING_TABS). */
export const LEARNING_TABS = USUAL_TABS;
const MAX_PAGE = 400_000;

export const pageInput = z.object({ content: z.record(z.string(), z.unknown()) }).refine((v) => JSON.stringify(v.content).length <= MAX_PAGE, { message: 'This page is too long — split it over more topics', path: ['content'] });

/** A tab of this course: one of the usual ones, one of its own (its course form), or a teaching element of its grid. */
const tabOf = (tab: string, course: { layout: string; tabs: string[]; pedagogy: unknown }) => {
  const all = course.layout === 'GRID' ? courseTabs(course) : [...LEARNING_TABS, ...course.tabs];
  const t = all.find((x) => x === tab);
  if (!t) throw errors.notFound('Tab');
  return t;
};

/** "course" is the whole course; anything else an outline item of this course. */
async function nodeOf(courseId: string, key: string) {
  if (key === 'course') return null;
  const n = await prisma.lmsOutlineNode.findFirst({ where: { id: key, courseId }, select: { id: true } });
  if (!n) throw errors.notFound('Outline item');
  return n.id;
}

/** Which tabs have a page, course-wide (for the sidebar's counts and the first tab with something in it). */
export async function filledTabs(ctx: Ctx, courseId: string) {
  await courseAccess(ctx, courseId);
  const rows = await prisma.lmsTabPage.findMany({ where: { courseId }, select: { nodeId: true, tab: true, updatedAt: true } });
  return { filled: rows.map((r) => ({ nodeId: r.nodeId, tab: r.tab, updatedAt: r.updatedAt.toISOString() })) };
}

/** One item's pages, by tab. */
export async function tabPages(ctx: Ctx, courseId: string, key: string) {
  await courseAccess(ctx, courseId);
  const nodeId = await nodeOf(courseId, key);
  const rows = await prisma.lmsTabPage.findMany({ where: { courseId, nodeId }, select: { tab: true, content: true, updatedAt: true } });
  return { pages: Object.fromEntries(rows.map((r) => [r.tab, { content: r.content, updatedAt: r.updatedAt.toISOString() }])) };
}

export async function saveTabPage(ctx: Ctx, courseId: string, key: string, tab: string, v: z.infer<typeof pageInput>) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t change this course’s content');
  const t = tabOf(tab, a.course);
  if (!tabTakes(a.course, t, 'parts')) throw errors.badRequest(`The ${t} tab doesn’t take Notion — change what it takes in the course’s details (Course hierarchy)`);
  const nodeId = await nodeOf(courseId, key);
  const content = v.content as object;
  // The whole course has no item, and a null never clashes in a unique key: find it first.
  const had = await prisma.lmsTabPage.findFirst({ where: { courseId, nodeId, tab: t }, select: { id: true } });
  const row = had
    ? await prisma.lmsTabPage.update({ where: { id: had.id }, data: { content, updatedById: ctx.userId } })
    : await prisma.lmsTabPage.create({ data: { collegeId: ctx.collegeId, courseId, nodeId, tab: t, content, updatedById: ctx.userId } });
  return { tab: row.tab, updatedAt: row.updatedAt.toISOString() };
}

/** The keys a page gives its animation blocks: "animation", "animation2" … (client: components/lms/TabPage.tsx). */
const ANIM_BLOCK = /^animation\d*$/;

/**
 * Puts a studio animation on a Notion page (the studio's Publish to page): under one of its parts — that part's "View
 * animation" — or as a block of its own. A block it already is stays where it is; a new one goes after the part it was
 * added under (in the page's own order), else last. Students play the copy published with it.
 */
export async function placeAnimation(ctx: Ctx, courseId: string, nodeId: string | null, tab: string, ref: { id: string; title: string }, at: { part?: string | null; after?: string | null }) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t change this course’s content');
  const t = tabOf(tab, a.course);
  if (!tabTakes(a.course, t, 'parts')) throw errors.badRequest(`The ${t} tab doesn’t take Notion — change what it takes in the course’s details (Course hierarchy)`);
  const had = await prisma.lmsTabPage.findFirst({ where: { courseId, nodeId, tab: t }, select: { id: true, content: true } });
  const content: Record<string, unknown> = { ...((had?.content ?? {}) as Record<string, unknown>) };
  let key: string;
  if (at.part) {
    const under = content._anim && typeof content._anim === 'object' && !Array.isArray(content._anim) ? { ...(content._anim as Record<string, unknown>) } : {};
    under[at.part] = ref;
    content._anim = under;
    key = at.part;
  } else {
    const same = Object.keys(content).find((k) => ANIM_BLOCK.test(k) && (content[k] as { id?: unknown } | null)?.id === ref.id);
    let n = 1;
    if (!same) while (`animation${n === 1 ? '' : n}` in content) n++;
    key = same ?? `animation${n === 1 ? '' : n}`;
    content[key] = ref;
    if (!same && Array.isArray(content._order)) {
      const order = (content._order as unknown[]).filter((k): k is string => typeof k === 'string' && k !== key);
      const i = at.after ? order.indexOf(at.after) : -1;
      order.splice(i >= 0 ? i + 1 : order.length, 0, key);
      content._order = order;
    }
  }
  if (JSON.stringify(content).length > MAX_PAGE) throw errors.badRequest('This page is too long — split it over more topics');
  if (had) await prisma.lmsTabPage.update({ where: { id: had.id }, data: { content: content as object, updatedById: ctx.userId } });
  else await prisma.lmsTabPage.create({ data: { collegeId: ctx.collegeId, courseId, nodeId, tab: t, content: content as object, updatedById: ctx.userId } });
  return { key };
}

export async function clearTabPage(ctx: Ctx, courseId: string, key: string, tab: string) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t change this course’s content');
  const t = tabOf(tab, a.course);
  const nodeId = await nodeOf(courseId, key);
  const r = await prisma.lmsTabPage.deleteMany({ where: { courseId, nodeId, tab: t } });
  return { removed: r.count };
}
