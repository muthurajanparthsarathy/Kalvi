/**
 * A person's own notes, as SmartCliff LMS keeps them (the Notes panel in its resource viewer): a title, rich text (HTML)
 * and pinned or not. One taken in the viewer is tied to that resource and the slide or page it was on. Only its writer
 * ever sees it.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';
import type { Ctx } from './common.js';

/** Pictures go in as data (LMS: up to 5 MB each), so a note can be large; the route takes up to 12 MB. */
const MAX_CONTENT = 10 * 1024 * 1024;

export const noteInput = z.object({
  title: z.string().trim().min(1, 'Give the note a title').max(200, 'Keep the title to 200 characters'),
  content: z.string().max(MAX_CONTENT, 'This note is too large — take out a picture or two').default(''),
  pinned: z.boolean().optional(),
  resourceId: z.string().max(40).nullish(),
  resourceType: z.enum(['pdf', 'ppt', 'doc']).nullish(),
  page: z.number().int().min(1).max(100_000).nullish(),
});
export const notePatch = z.object({ title: noteInput.shape.title.optional(), content: noteInput.shape.content.optional(), pinned: z.boolean().optional() });
export const notesDelete = z.object({ ids: z.array(z.string().max(40)).min(1).max(500) });

const NOTE = { id: true, title: true, content: true, pinned: true, resourceId: true, resourceType: true, page: true, createdAt: true, updatedAt: true } as const;

/**
 * What can't be in a note: scripts, frames, handlers and script links. The panel keeps to its own tags when it shows a
 * note; this keeps the stored copy clean as well.
 */
function clean(html: string) {
  return html
    .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript):[^"']*\2/gi, '$1=$2#$2');
}

/** Their notes, the latest first (the panel puts pinned ones on top). */
export async function listNotes(ctx: Ctx) {
  const items = await prisma.lmsNote.findMany({ where: { userId: ctx.userId }, select: NOTE, orderBy: { updatedAt: 'desc' }, take: 500 });
  return { items };
}

export async function createNote(ctx: Ctx, v: z.infer<typeof noteInput>) {
  if (!ctx.collegeId) throw errors.forbidden('Notes are kept for people in a college');
  return prisma.lmsNote.create({
    data: { collegeId: ctx.collegeId, userId: ctx.userId, title: v.title, content: clean(v.content), pinned: v.pinned ?? false, resourceId: v.resourceId ?? null, resourceType: v.resourceType ?? null, page: v.page ?? null },
    select: NOTE,
  });
}

async function mine(ctx: Ctx, id: string) {
  const n = await prisma.lmsNote.findFirst({ where: { id, userId: ctx.userId }, select: { id: true } });
  if (!n) throw errors.notFound('Note');
}

export async function updateNote(ctx: Ctx, id: string, v: z.infer<typeof notePatch>) {
  await mine(ctx, id);
  return prisma.lmsNote.update({ where: { id }, data: { ...(v.title !== undefined && { title: v.title }), ...(v.content !== undefined && { content: clean(v.content) }), ...(v.pinned !== undefined && { pinned: v.pinned }) }, select: NOTE });
}

/** One or several at once (the panel's Select). Only their own. */
export async function deleteNotes(ctx: Ctx, ids: string[]) {
  const { count } = await prisma.lmsNote.deleteMany({ where: { id: { in: ids }, userId: ctx.userId } });
  return { deleted: count };
}
