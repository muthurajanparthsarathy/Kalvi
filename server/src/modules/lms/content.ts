/**
 * LMS course content — I Do resources, and We Do / You Do activities with their questions.
 *
 * I Do: the teacher's material — an uploaded file, a video or web link, or a note — on the course or any outline item.
 * Hidden ones are for staff only (still being prepared).
 *
 * We Do (guided practice, done together in class) is an ASSIGNMENT (handed in once, changed until it's marked; students
 * may also write an answer and / or upload a file; graded, or practice without marks); You Do (on their own) is an
 * ASSESSMENT (a mock or final test: tries and a time limit). What it holds — its `content` — is MCQ (QUIZ: single /
 * multiple choice, true / false, short and long answers; objective ones marked automatically), a PROGRAM (coding problems:
 * students write code in the browser and run it against the test cases — Python and JavaScript run there — then hand it
 * in; the teacher marks it, or the tests passed do), COMBINED (both) or OTHER (written answers, files). Its plan, grading
 * and notifications are in plan.ts. Draft → Published (students see and answer it; they're told) → Closed.
 *
 * Who: LMS → I Do resources / We Do & You Do in their reach, or a course role allowed "resources" / "activities".
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { storage, tenantKey } from '../../services/storage.js';
import { actor, ANSWERING, bad, COURSE_HEAD, courseAccess, HANDED_IN, IN_COURSE, LIVE_ACTIVITY, MAX_FILE, needCourse, optText, settingsOf, type CourseHead, type Ctx, type UploadedFile } from './common.js';
import { bankForCourse, promptKey, promptWords } from './bank.js';
import { DIFFICULTIES, gradingInput, gradingOf, securityInput, securityOf, noRoom, notifyInput, notifyOf, partMarks, partsOf, planInput, planOf, plannedMarks, shortOfPlan, storedPlan } from './plan.js';
import { filesView, questionData, questionInput, questionView, type QuestionInput, type StoredFile } from './questions.js';
import { resultsForStudent, type Results } from './results.js';
import { dropUpload, finishedUpload, openUpload, PIECE_BYTES, uploadOf, writePiece } from './pieces.js';
import { officeView, preparePreview, previewSoon } from './preview.js';
import { removeUnused, removeUnusedPreviews } from './files.js';
import { activityNamer, codeLanguages, fileKindOf, MAX_RESOURCE_MB, mcqRule, resourceTypesOf, tabTakes } from './setup.js';
import { answeringOf, finishOver, rescore } from './work.js';

export { questionInput, QUESTION_TYPES, LANGUAGES } from './questions.js';

// ───────────── I Do — resources ─────────────
//
// Each sits on the course or an outline item, optionally in a folder there, with tags. Folders are real things: they can
// be empty, sit in folders to any depth, and a resource in one always sits where its folder does. Files can be
// view-only for students (no download button — a browser can still save what it shows, so it's a nudge). A NOTE is a
// simple page: headings, lists, bold / italic, code and links, written in plain text (# Heading, - item, **bold**).
// Students' progress is kept per resource — when they first and last opened it, and opening it is what finishes it — and the
// course's staff see how many have (and who).

export const RESOURCE_KINDS = ['FILE', 'VIDEO', 'LINK', 'NOTE'] as const;
/** Students whose I Do progress counts. */
const LEARNING = ['ACTIVE', 'COMPLETED'];

const tagsInput = z
  .array(z.string().trim().min(1).max(30))
  .max(10, 'Up to 10 tags')
  .default([])
  .transform((v) => [...new Set(v)]);
const folderIdInput = z.string().min(1).nullish();
/** The pedagogy element a resource (I Do) or exercise (We Do / You Do) serves. */
const elementInput = optText(60);

const url = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => /^https?:\/\/\S+$/i.test(v), 'Paste a full link, starting with https://');

export const resourceInput = z
  .object({
    kind: z.enum(['VIDEO', 'LINK', 'NOTE']),
    title: z.string().trim().min(1, 'Give it a title').max(200),
    description: optText(2000),
    url: url.nullish(),
    body: optText(20000),
    nodeId: z.string().min(1).nullish(),
    visible: z.boolean().default(true),
    folderId: folderIdInput,
    tags: tagsInput,
    element: elementInput,
  })
  .superRefine((v, c) => {
    if (v.kind !== 'NOTE' && !v.url) c.addIssue({ code: 'custom', path: ['url'], message: 'Paste the link' });
    if (v.kind === 'NOTE' && !v.body) c.addIssue({ code: 'custom', path: ['body'], message: 'Write the note' });
  });

const formBool = z.preprocess((v) => (v === undefined ? true : v === true || v === 'true'), z.boolean());
/** A file's fields come as form text (tags as JSON). */
export const fileResourceInput = z.object({
  title: z.string().trim().max(200).optional(),
  description: optText(2000),
  nodeId: z.string().min(1).nullish(),
  visible: formBool,
  download: formBool,
  folderId: folderIdInput,
  element: elementInput,
  tags: z.preprocess((v) => {
    if (typeof v !== 'string' || !v) return [];
    try {
      return JSON.parse(v);
    } catch {
      return v.split(',');
    }
  }, tagsInput),
  /** A reference, as in SmartCliff LMS: any kind of file, whatever the course's Resource types — tagged so. */
  reference: z.preprocess((v) => v === true || v === 'true', z.boolean()),
});
/** The tag a reference gets. */
const REFERENCE_TAG = 'Reference';

export const resourceUpdate = z.object({
  title: z.string().trim().min(1, 'Give it a title').max(200),
  description: optText(2000),
  url: url.nullish(),
  body: optText(20000),
  nodeId: z.string().min(1).nullish(),
  visible: z.boolean(),
  download: z.boolean().default(true),
  folderId: folderIdInput,
  tags: tagsInput,
  element: elementInput,
});

async function checkNode(courseId: string, nodeId: string | null | undefined) {
  if (!nodeId) return null;
  if (!(await prisma.lmsOutlineNode.count({ where: { id: nodeId, courseId } }))) throw bad('nodeId', 'Pick an item of this course’s outline');
  return nodeId;
}

/** A resource in a folder sits where the folder does, so it can't go missing from the tab the folder is on. */
export async function placeOf(courseId: string, v: { folderId?: string | null; nodeId?: string | null; element?: string | null }) {
  if (!v.folderId) return { folderId: null, nodeId: await checkNode(courseId, v.nodeId), element: v.element ?? null };
  const f = await prisma.lmsResourceFolder.findFirst({ where: { id: v.folderId, courseId } });
  if (!f) throw bad('folderId', 'That folder has gone — pick another');
  return { folderId: f.id, nodeId: f.nodeId, element: f.element };
}

/** Each folder's path, "Week 1 / Day 2". */
function folderPaths(all: Array<{ id: string; name: string; parentId: string | null }>) {
  const byId = new Map(all.map((f) => [f.id, f]));
  const pathOf = (id: string) => {
    const parts: string[] = [];
    for (let f = byId.get(id); f; f = f.parentId ? byId.get(f.parentId) : undefined) parts.unshift(f.name);
    return parts.join(' / ');
  };
  return new Map(all.map((f) => [f.id, pathOf(f.id)]));
}

async function fileUrl(key: string | null, name?: string | null) {
  return key ? storage.signedUrl(key, 2 * 3600, name ?? undefined).catch(() => null) : null;
}

export async function listResources(ctx: Ctx, courseId: string) {
  const [a, all, allFolders] = await Promise.all([
    courseAccess(ctx, courseId),
    prisma.lmsResource.findMany({ where: { courseId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], include: { animation: { select: { id: true, publishedAt: true } }, _count: { select: { mcqs: true } } } }),
    prisma.lmsResourceFolder.findMany({ where: { courseId }, orderBy: { name: 'asc' } }),
  ]);
  const rows = a.can.staff ? all : all.filter((r) => r.visible);
  // Students see a folder only when something they can open is in it, however deep.
  const shown = new Set<string>();
  if (!a.can.staff) {
    const byId = new Map(allFolders.map((f) => [f.id, f]));
    for (const r of rows) for (let f = r.folderId ? byId.get(r.folderId) : undefined; f && !shown.has(f.id); f = f.parentId ? byId.get(f.parentId) : undefined) shown.add(f.id);
  }
  const folders = a.can.staff ? allFolders : allFolders.filter((f) => shown.has(f.id));
  const paths = folderPaths(allFolders);
  const ids = rows.map((r) => r.id);
  // Staff: how many students opened / finished each. Students: their own progress.
  const [people, counts, expected, mine] = await Promise.all([
    namesOf(rows.map((r) => r.createdById)),
    a.can.staff && ids.length ? prisma.lmsResourceProgress.groupBy({ by: ['resourceId'], where: { resourceId: { in: ids }, user: { lmsEnrolments: { some: { courseId, role: 'STUDENT', status: { in: LEARNING } } } } }, _count: { openedAt: true, doneAt: true } }) : [],
    a.can.staff ? prisma.lmsEnrolment.count({ where: { courseId, role: 'STUDENT', status: { in: LEARNING } } }) : 0,
    a.role === 'STUDENT' && ids.length ? prisma.lmsResourceProgress.findMany({ where: { userId: ctx.userId, resourceId: { in: ids } }, select: { resourceId: true, openedAt: true, doneAt: true } }) : [],
  ]);
  const seen = new Map(counts.map((c) => [c.resourceId, { opened: c._count.openedAt, done: c._count.doneAt }]));
  // Which have MCQs: their tab ticked for them in the course's details (setup.ts mcqRule).
  const mcqHere = mcqRule(a.course);
  const own = new Map(mine.map((m) => [m.resourceId, { openedAt: m.openedAt?.toISOString() ?? null, doneAt: m.doneAt?.toISOString() ?? null }]));
  return {
    expected,
    tracked: a.role === 'STUDENT',
    folders: folders.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, nodeId: f.nodeId, element: f.element, updatedAt: f.updatedAt.toISOString() })),
    items: await Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        description: r.description,
        url: r.url,
        body: r.body,
        nodeId: r.nodeId,
        visible: r.visible,
        fileName: r.fileName,
        fileSize: r.fileSize,
        mimeType: r.mimeType,
        download: r.download,
        /** It has MCQs: its tab is ticked for them in the course's details. */
        mcqOn: mcqHere(r.element),
        folderId: r.folderId,
        folder: r.folderId ? (paths.get(r.folderId) ?? null) : null,
        tags: r.tags,
        element: r.element,
        /** How many MCQs it has (resourceMcq.ts). */
        mcqs: r._count.mcqs,
        // Published from the animation studio: staff can open its project to edit it.
        animationId: a.can.staff ? (r.animation?.id ?? null) : null,
        // Its published animation can be stepped through (the step-through player), not only watched.
        stepPlayer: !!r.animation?.publishedAt,
        updatedAt: r.updatedAt.toISOString(),
        fileUrl: await fileUrl(r.fileKey),
        // View-only files: no download link for students.
        downloadUrl: a.can.staff || r.download ? await fileUrl(r.fileKey, r.fileName) : null,
        by: r.createdById ? (people.get(r.createdById) ?? null) : null,
        createdAt: r.createdAt.toISOString(),
        seen: a.can.staff ? (seen.get(r.id) ?? { opened: 0, done: 0 }) : null,
        mine: a.role === 'STUDENT' ? (own.get(r.id) ?? { openedAt: null, doneAt: null }) : null,
      })),
    ),
  };
}

async function namesOf(ids: Array<string | null>) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = list.length ? await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }) : [];
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function nextResourceOrder(courseId: string) {
  const last = await prisma.lmsResource.findFirst({ where: { courseId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  return (last?.sortOrder ?? -1) + 1;
}

const KIND_WORD = { video: 'videos', ppt: 'slides', pdf: 'PDFs', image: 'images', zip: 'ZIP files', document: 'documents', audio: 'audio files' } as const;

export async function addResource(ctx: Ctx, courseId: string, v: z.infer<typeof resourceInput>) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t add resources to this course');
  const rules = resourceTypesOf(a.course.resourceTypes);
  // A Learning tabs course has no course-wide switch: its tabs say what they take (tabTakes, below).
  const tabs = a.course.layout === 'TABS';
  if (!tabs && v.kind !== 'NOTE' && !rules.url.on) throw bad('url', 'This course doesn’t take links — change Resource types in its details');
  // A page written here counts as a document.
  if (!tabs && v.kind === 'NOTE' && !rules.document.on) throw bad('body', 'This course doesn’t take pages — turn on Document in Resource types, in its details');
  const place = await placeOf(courseId, v);
  if (!tabTakes(a.course, place.element, v.kind === 'NOTE' ? 'page' : v.kind === 'VIDEO' ? 'videoLink' : 'webLink')) throw bad('element', NOT_IN_TAB(place.element));
  const r = await prisma.lmsResource.create({
    data: {
      collegeId: ctx.collegeId,
      courseId,
      ...place,
      kind: v.kind,
      title: v.title,
      description: v.description,
      url: v.kind === 'NOTE' ? null : (v.url ?? null),
      body: v.kind === 'NOTE' ? v.body : null,
      visible: v.visible,
      tags: v.tags,
      sortOrder: await nextResourceOrder(courseId),
      createdById: ctx.userId,
    },
  });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_resource', entityId: r.id, summary: `added the ${v.kind.toLowerCase()} “${r.title}” to ${a.course.code}` });
  return { id: r.id };
}

type Course = Awaited<ReturnType<typeof needCourse>>;
/** A Learning tabs course's tab that doesn't take what was added. */
const NOT_IN_TAB = (tab: string | null | undefined) => `The ${tab ?? 'this'} tab doesn’t take that — change what it takes in the course’s details (Course hierarchy)`;

/**
 * The course's I Do resource types: the kind must be on, and the file within its size. A Learning tabs course takes every
 * kind (its tabs say which goes where — tabTakes), each within its size. A reference: any file, within the server's cap.
 */
function checkFile(a: Course, name: string, size: number, reference = false) {
  if (reference) {
    if (size > MAX_RESOURCE_MB * 1024 * 1024) throw errors.badRequest(`Keep a reference under ${MAX_RESOURCE_MB} MB`);
    return fileKindOf(name);
  }
  const kind = fileKindOf(name);
  const rules = resourceTypesOf(a.course.resourceTypes);
  if (!kind) throw errors.badRequest('That kind of file isn’t taken — videos, audio, slides, PDFs, images, documents and ZIPs are');
  if (a.course.layout !== 'TABS' && !rules[kind].on) throw errors.badRequest(`This course doesn’t take ${KIND_WORD[kind]} — change Resource types in its details`);
  if (size > rules[kind].maxMB * 1024 * 1024) throw errors.badRequest(`Keep ${KIND_WORD[kind]} under ${rules[kind].maxMB} MB in this course — for a longer video, add its link instead`);
  return kind;
}

/** The resource for a file now in storage. */
async function fileResource(ctx: Ctx, a: Course, courseId: string, f: { key: string; name: string; size: number; type: string | null; place: Awaited<ReturnType<typeof placeOf>> }, v: z.infer<typeof fileResourceInput>) {
  // A reference goes where its tab takes references, whatever the file.
  const kind = v.reference ? 'reference' : fileKindOf(f.name);
  if (kind && !tabTakes(a.course, f.place.element, kind)) {
    await storage.remove(f.key).catch(() => null);
    throw bad('element', NOT_IN_TAB(f.place.element));
  }
  const r = await prisma.lmsResource.create({
    data: {
      collegeId: ctx.collegeId,
      courseId,
      ...f.place,
      kind: 'FILE',
      title: (v.title || f.name.replace(/\.[^.]+$/, '')).slice(0, 200),
      description: v.description,
      fileKey: f.key,
      fileName: f.name.slice(0, 200),
      fileSize: f.size,
      mimeType: f.type,
      visible: v.visible,
      download: v.download,
      tags: v.reference && !v.tags.includes(REFERENCE_TAG) && v.tags.length < 10 ? [...v.tags, REFERENCE_TAG] : v.tags,
      sortOrder: await nextResourceOrder(courseId),
      createdById: ctx.userId,
    },
  });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_resource', entityId: r.id, summary: `uploaded ${v.reference ? 'the reference ' : ''}“${r.fileName}” to ${a.course.code}` });
  preparePreview(r);
  return { id: r.id };
}

export async function uploadResource(ctx: Ctx, courseId: string, file: UploadedFile | undefined, v: z.infer<typeof fileResourceInput>) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t add resources to this course');
  if (!file) throw errors.badRequest('Choose a file');
  checkFile(a, file.originalname, file.size, v.reference);
  const place = await placeOf(courseId, v);
  const key = tenantKey(ctx.collegeId, 'lms', file.originalname);
  await storage.put(key, file.buffer, file.mimetype || 'application/octet-stream');
  return fileResource(ctx, a, courseId, { key, name: file.originalname, size: file.size, type: file.mimetype || null, place }, v);
}

// A big file comes in pieces (pieces.ts): start, each piece, finish.

export const uploadStart = z.object({ name: z.string().trim().min(1).max(200), size: z.coerce.number().int().positive(), type: z.string().max(120).optional(), reference: z.boolean().optional() });

/** Says no before any of the file is sent. */
export async function startUpload(ctx: Ctx, courseId: string, v: z.infer<typeof uploadStart>) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t add resources to this course');
  checkFile(a, v.name, v.size, v.reference);
  return { id: await openUpload({ userId: ctx.userId, courseId, name: v.name, size: v.size, type: v.type ?? '' }), piece: PIECE_BYTES };
}

export const pieceInput = z.object({ offset: z.coerce.number().int().min(0) });

export async function uploadPiece(ctx: Ctx, courseId: string, id: string, piece: UploadedFile | undefined, v: z.infer<typeof pieceInput>) {
  if (!piece) throw errors.badRequest('Send a piece of the file');
  return writePiece(id, ctx.userId, courseId, v.offset, piece.buffer);
}

export async function finishUpload(ctx: Ctx, courseId: string, id: string, v: z.infer<typeof fileResourceInput>) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t add resources to this course');
  const u = finishedUpload(id, ctx.userId, courseId);
  checkFile(a, u.name, u.size, v.reference);
  const place = await placeOf(courseId, v);
  const key = tenantKey(ctx.collegeId, 'lms', u.name);
  await storage.putFile(key, u.path, u.type || 'application/octet-stream');
  const done = await fileResource(ctx, a, courseId, { key, name: u.name, size: u.size, type: u.type || null, place }, v);
  await dropUpload(id);
  return done;
}

export async function cancelUpload(ctx: Ctx, courseId: string, id: string) {
  uploadOf(id, ctx.userId, courseId);
  await dropUpload(id);
  return { ok: true };
}

async function resourceOr404(courseId: string, id: string) {
  const r = await prisma.lmsResource.findFirst({ where: { id, courseId } });
  if (!r) throw errors.notFound('Resource');
  return r;
}

export async function updateResource(ctx: Ctx, courseId: string, id: string, v: z.infer<typeof resourceUpdate>) {
  await needCourse(ctx, courseId, 'editResources', 'You can’t change this course’s resources');
  const r = await resourceOr404(courseId, id);
  if ((r.kind === 'VIDEO' || r.kind === 'LINK') && !v.url) throw bad('url', 'Paste the link');
  if (r.kind === 'NOTE' && !v.body) throw bad('body', 'Write the note');
  await prisma.lmsResource.update({
    where: { id },
    data: { title: v.title, description: v.description, ...(await placeOf(courseId, v)), visible: v.visible, download: v.download, tags: v.tags, ...(r.kind === 'VIDEO' || r.kind === 'LINK' ? { url: v.url } : {}), ...(r.kind === 'NOTE' ? { body: v.body } : {}) },
  });
  return { ok: true };
}

// ───────────── I Do — folders ─────────────

const folderName = z
  .string()
  .trim()
  .min(1, 'Name the folder')
  .max(80)
  .refine((v) => !/[\\/]/.test(v), 'A folder name can’t have / or \\ in it');

/** `reuse`: hand back the folder of that name if there is one (uploading a folder from a computer). */
export const folderInput = z.object({ name: folderName, parentId: z.string().min(1).nullish(), nodeId: z.string().min(1).nullish(), element: elementInput, reuse: z.boolean().default(false) });
export const folderRename = z.object({ name: folderName });

async function folderOr404(courseId: string, id: string) {
  const f = await prisma.lmsResourceFolder.findFirst({ where: { id, courseId } });
  if (!f) throw errors.notFound('Folder');
  return f;
}

/** The folder of that name beside this one, if any. */
const sameName = (courseId: string, at: { nodeId: string | null; element: string | null; parentId: string | null }, name: string) =>
  prisma.lmsResourceFolder.findFirst({ where: { courseId, ...at, name: { equals: name, mode: 'insensitive' } } });

export async function addFolder(ctx: Ctx, courseId: string, v: z.infer<typeof folderInput>) {
  const a = await needCourse(ctx, courseId, 'addResources', 'You can’t add resources to this course');
  const parent = v.parentId ? await folderOr404(courseId, v.parentId) : null;
  // A folder in a folder sits where its parent does.
  const at = { nodeId: parent ? parent.nodeId : await checkNode(courseId, v.nodeId), element: parent ? parent.element : (v.element ?? null), parentId: parent?.id ?? null };
  const same = await sameName(courseId, at, v.name);
  if (same && v.reuse) return { id: same.id };
  if (same) throw bad('name', 'There’s a folder with this name here already');
  const f = await prisma.lmsResourceFolder.create({ data: { collegeId: ctx.collegeId, courseId, ...at, name: v.name, createdById: ctx.userId } });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_course', entityId: courseId, summary: `added the resource folder “${v.name}” to ${a.course.code}` });
  return { id: f.id };
}

export async function renameFolder(ctx: Ctx, courseId: string, id: string, v: z.infer<typeof folderRename>) {
  const a = await needCourse(ctx, courseId, 'editResources', 'You can’t change this course’s resources');
  const f = await folderOr404(courseId, id);
  const same = await sameName(courseId, { nodeId: f.nodeId, element: f.element, parentId: f.parentId }, v.name);
  if (same && same.id !== id) throw bad('name', 'There’s a folder with this name here already');
  await prisma.lmsResourceFolder.update({ where: { id }, data: { name: v.name } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `renamed the resource folder “${f.name}” to “${v.name}” in ${a.course.code}` });
  return { ok: true };
}

/** A folder goes with everything in it: its folders, and their resources and files. */
export async function deleteFolder(ctx: Ctx, courseId: string, id: string) {
  const a = await needCourse(ctx, courseId, 'deleteResources', 'You can’t remove this course’s resources');
  const f = await folderOr404(courseId, id);
  const all = await prisma.lmsResourceFolder.findMany({ where: { courseId }, select: { id: true, parentId: true } });
  const inside = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const x of all) {
      if (x.parentId && inside.has(x.parentId) && !inside.has(x.id)) {
        inside.add(x.id);
        grew = true;
      }
    }
  }
  const gone = await prisma.lmsResource.findMany({ where: { courseId, folderId: { in: [...inside] } }, select: { fileKey: true, previewKey: true } });
  await prisma.lmsResource.deleteMany({ where: { courseId, folderId: { in: [...inside] } } });
  await prisma.lmsResourceFolder.delete({ where: { id } });
  // A file another course (a duplicate) or an animation's video still uses stays (files.ts).
  await removeUnused(gone.map((r) => r.fileKey));
  await removeUnusedPreviews(gone.map((r) => r.previewKey));
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_course', entityId: courseId, summary: `removed the resource folder “${f.name}” and ${gone.length} resource${gone.length === 1 ? '' : 's'} in it from ${a.course.code}` });
  return { removed: gone.length };
}

// ───────────── I Do — students' progress ─────────────

/** A visible resource of the course, for a student (anyone else: null — nothing is recorded for staff). */
async function forLearner(ctx: Ctx, courseId: string, id: string) {
  const [a, r] = await Promise.all([courseAccess(ctx, courseId), prisma.lmsResource.findFirst({ where: { id, courseId }, select: { id: true, visible: true } })]);
  if (!r || (!r.visible && !a.can.staff)) throw errors.notFound('Resource');
  return a.role === 'STUDENT' && a.status && LEARNING.includes(a.status) ? r : null;
}

/**
 * An Office file for the viewer (preview.ts): slides — a PDF, and a slide show when the deck has animations — or the pages
 * of a Word document or spreadsheet, a PDF.
 */
export async function resourcePreview(ctx: Ctx, courseId: string, id: string) {
  await forLearner(ctx, courseId, id);
  const r = await resourceOr404(courseId, id);
  if (!r.fileKey || !officeView(r.fileName)) throw errors.badRequest('Only slides, Word documents and spreadsheets open this way');
  // Still being made after a short wait: "not yet", and the viewer asks again (preview.ts previewSoon).
  const made = await previewSoon(r);
  if (!made) return { pending: true as const, url: null, show: null };
  return { pending: false as const, url: await storage.signedUrl(made.pdf, 2 * 3600), show: made.show ? await storage.signedUrl(made.show, 2 * 3600) : null };
}

/** A student opened it (viewer, link or download), which finishes it. Opening it again within a minute is the same visit. */
export async function openedResource(ctx: Ctx, courseId: string, id: string) {
  const [r, had] = await Promise.all([forLearner(ctx, courseId, id), prisma.lmsResourceProgress.findUnique({ where: { resourceId_userId: { resourceId: id, userId: ctx.userId } }, select: { lastAt: true, doneAt: true } })]);
  if (!r) return { tracked: false };
  const now = clock.now();
  const again = !!had?.lastAt && now.getTime() - had.lastAt.getTime() < 60_000;
  await prisma.lmsResourceProgress.upsert({
    where: { resourceId_userId: { resourceId: id, userId: ctx.userId } },
    create: { collegeId: ctx.collegeId, resourceId: id, userId: ctx.userId, openedAt: now, lastAt: now, opens: 1, doneAt: now },
    update: { lastAt: now, ...(again ? {} : { opens: { increment: 1 } }), ...(had?.lastAt ? {} : { openedAt: now }), ...(had?.doneAt ? {} : { doneAt: now }) },
  });
  return { tracked: true };
}

export const doneInput = z.object({ done: z.boolean() });

/** A student marks it done (or not done after all). */
export async function markResourceDone(ctx: Ctx, courseId: string, id: string, done: boolean) {
  const r = await forLearner(ctx, courseId, id);
  if (!r) throw errors.forbidden('Only the course’s students mark resources done');
  const now = clock.now();
  await prisma.lmsResourceProgress.upsert({
    where: { resourceId_userId: { resourceId: id, userId: ctx.userId } },
    create: { collegeId: ctx.collegeId, resourceId: id, userId: ctx.userId, openedAt: now, lastAt: now, opens: 0, doneAt: done ? now : null },
    update: { doneAt: done ? now : null },
  });
  return { done };
}

/** Who has opened and finished one resource — for its staff. */
export async function resourceProgress(ctx: Ctx, courseId: string, id: string) {
  const [, r, students, rows] = await Promise.all([
    needCourse(ctx, courseId, 'staff', 'You can’t see this course’s progress'),
    resourceOr404(courseId, id),
    prisma.lmsEnrolment.findMany({ where: { courseId, role: 'STUDENT', status: { in: LEARNING } }, select: { user: { select: { id: true, name: true, rollNumber: true, section: { select: { name: true } } } } } }),
    prisma.lmsResourceProgress.findMany({ where: { resourceId: id }, select: { userId: true, openedAt: true, lastAt: true, opens: true, doneAt: true } }),
  ]);
  const by = new Map(rows.map((x) => [x.userId, x]));
  return {
    resource: { id: r.id, title: r.title, kind: r.kind },
    items: students
      .map(({ user: u }) => {
        const p = by.get(u.id);
        return { id: u.id, name: u.name, number: u.rollNumber, section: u.section?.name ?? null, openedAt: p?.openedAt?.toISOString() ?? null, lastAt: p?.lastAt?.toISOString() ?? null, opens: p?.opens ?? 0, doneAt: p?.doneAt?.toISOString() ?? null };
      })
      .sort((x, y) => (x.number ?? '~').localeCompare(y.number ?? '~') || x.name.localeCompare(y.name)),
  };
}

/** Whether a course takes a published animation video at that place (its Resource types and, for Learning tabs, the tab). */
export function videoAllowed(course: CourseHead, element: string | null, bytes: number) {
  const rules = resourceTypesOf(course.resourceTypes);
  if (course.layout !== 'TABS' && !rules.video.on) throw errors.badRequest('This course doesn’t take videos — turn on Video in Resource types, in the course’s details');
  if (bytes > rules.video.maxMB * 1024 * 1024) throw errors.badRequest(`Videos in this course are limited to ${rules.video.maxMB} MB — this one is ${Math.ceil(bytes / 1048576)} MB`);
  if (!tabTakes(course, element, 'video')) throw bad('element', NOT_IN_TAB(element));
}

export async function deleteResource(ctx: Ctx, courseId: string, id: string) {
  const a = await needCourse(ctx, courseId, 'deleteResources', 'You can’t remove this course’s resources');
  const r = await resourceOr404(courseId, id);
  await prisma.lmsResource.delete({ where: { id } });
  // A video published from the animation studio is its project's render, and a duplicated course shares its source's
  // files: either stays while anything still uses it (files.ts).
  await removeUnused([r.fileKey]);
  await removeUnusedPreviews([r.previewKey]);
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_resource', entityId: id, summary: `removed “${r.title}” from ${a.course.code}` });
  return { ok: true };
}

// ───────────── We Do / You Do — activities ─────────────

const when = z
  .string()
  .datetime({ offset: true, message: 'Pick a date and time' })
  .nullish()
  .transform((v) => (v ? new Date(v) : null));

export const CONTENTS = ['QUIZ', 'PROGRAM', 'COMBINED', 'OTHER'] as const;
type Content = (typeof CONTENTS)[number];
/** Which question types an activity's contents take. */
const fits = (content: string, type: string) =>
  content === 'PROGRAM' ? type === 'CODE' : content === 'OTHER' ? type === 'LONG' || type === 'FILE' : content === 'QUIZ' ? type !== 'CODE' && type !== 'FILE' : type !== 'FILE';
const CONTENT_WORD: Record<Content, string> = { QUIZ: 'MCQ', PROGRAM: 'program', COMBINED: 'combined', OTHER: 'other' };
const close = (a: number, b: number) => Math.abs(a - b) < 0.01;

export const activityInput = z
  .object({
    phase: z.enum(['WE_DO', 'YOU_DO']),
    kind: z.enum(['ASSIGNMENT', 'ASSESSMENT']),
    /** What its questions are: QUIZ | PROGRAM (code) | COMBINED. */
    content: z.enum(CONTENTS).default('QUIZ'),
    title: z.string().trim().min(2, 'Give it a title').max(200),
    instructions: optText(10000),
    nodeId: z.string().min(1).nullish(),
    opensAt: when,
    dueAt: when,
    allowLate: z.boolean().default(true),
    answerText: z.boolean().default(true),
    answerFile: z.boolean().default(false),
    maxMarks: z.coerce.number().min(0).max(1000).nullish(),
    /** Assessment: tries allowed (0 = no limit). */
    attempts: z.coerce.number().int().min(0).max(10).default(1),
    /** Minutes — an assessment's countdown; an assignment's expected time. */
    timeLimit: z.coerce.number().int().min(1).max(600).nullish(),
    showResults: z.enum(['AFTER_MARKING', 'AFTER_DUE']).default('AFTER_MARKING'),
    // Written with a toolbar — see questions.ts `prompt`.
    description: optText(40000),
    level: z.enum(['BEGINNER', 'INTERMEDIATE', 'EXPERT']).nullish(),
    /** The skills it practises — values from the course's test configuration ("python", "react" …). */
    skills: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    element: elementInput,
    graded: z.boolean().default(true),
    testType: z.enum(['MOCK', 'FINAL']).nullish(),
    totalMarks: z.coerce.number().min(0).max(10000).nullish(),
    quizMarks: z.coerce.number().min(0).max(10000).nullish(),
    programMarks: z.coerce.number().min(0).max(10000).nullish(),
    cutOffAt: when,
    gradeBy: when,
    plan: planInput.nullish(),
    notify: notifyInput.nullish(),
    grading: gradingInput.nullish(),
    security: securityInput.nullish(),
  })
  .superRefine((v, c) => {
    if (v.security?.autoSubmit && !v.timeLimit) c.addIssue({ code: 'custom', path: ['security', 'autoSubmit'], message: 'Give a duration first — it’s handed in when that time is up' });
    if (v.opensAt && v.dueAt && v.dueAt <= v.opensAt) c.addIssue({ code: 'custom', path: ['dueAt'], message: 'End after it starts' });
    if (v.showResults === 'AFTER_DUE' && !v.dueAt) c.addIssue({ code: 'custom', path: ['showResults'], message: 'Set an end time, or show results once marked' });
    if (v.cutOffAt && (!v.dueAt || v.cutOffAt <= v.dueAt)) c.addIssue({ code: 'custom', path: ['cutOffAt'], message: v.dueAt ? 'Cut-off after the end time' : 'Set the end time first' });
    if (v.gradeBy && v.dueAt && v.gradeBy < (v.cutOffAt ?? v.dueAt)) c.addIssue({ code: 'custom', path: ['gradeBy'], message: v.cutOffAt ? 'Mark-by on or after the cut-off' : 'Mark-by on or after the end time' });
    const graded = v.graded || v.phase === 'YOU_DO';
    // The exercise form's plan: the marks it's planned for, and each part's questions.
    if (v.plan && graded) {
      const marks = { content: v.content, totalMarks: v.totalMarks ?? null, quizMarks: v.quizMarks ?? null, programMarks: v.programMarks ?? null };
      if (v.content === 'COMBINED') {
        if (!v.quizMarks) c.addIssue({ code: 'custom', path: ['quizMarks'], message: 'Give the MCQ marks' });
        if (!v.programMarks) c.addIssue({ code: 'custom', path: ['programMarks'], message: 'Give the programming marks' });
      } else if (!v.totalMarks) c.addIssue({ code: 'custom', path: ['totalMarks'], message: 'Give the total marks' });
      for (const part of partsOf(v.content)) {
        const p = v.plan[part];
        if (!p) continue;
        if (part !== 'quiz' && p.strategy === 'LEVEL') {
          const l = p.levels;
          const sum = l ? DIFFICULTIES.reduce((n, d) => n + l[d].count * l[d].marks, 0) : 0;
          const want = partMarks(marks, part) ?? 0;
          if (!l || !DIFFICULTIES.some((d) => l[d].count > 0)) c.addIssue({ code: 'custom', path: ['plan', part, 'levels'], message: 'Give how many questions each level has' });
          else if (want && !close(sum, want)) c.addIssue({ code: 'custom', path: ['plan', part, 'levels'], message: `The levels add up to ${sum} marks — make them ${want}` });
        } else if (!p.questions) c.addIssue({ code: 'custom', path: ['plan', part, 'questions'], message: 'Give how many questions' });
      }
    }
    const g = v.grading;
    if (g) {
      g.bands.forEach((b, i) => {
        if (b.from >= b.to) c.addIssue({ code: 'custom', path: ['grading', 'bands', i, 'to'], message: 'To above From' });
      });
      const total = v.content === 'COMBINED' ? (v.quizMarks ?? 0) + (v.programMarks ?? 0) : (v.totalMarks ?? 0);
      if (g.pass != null && total && g.pass > total) c.addIssue({ code: 'custom', path: ['grading', 'pass'], message: `Up to ${total}` });
      if (g.quizPass != null && v.quizMarks && g.quizPass > v.quizMarks) c.addIssue({ code: 'custom', path: ['grading', 'quizPass'], message: `Up to ${v.quizMarks}` });
      if (g.programPass != null && v.programMarks && g.programPass > v.programMarks) c.addIssue({ code: 'custom', path: ['grading', 'programPass'], message: `Up to ${v.programMarks}` });
    }
  });

/** An exercise's settings as stored (`undefined` leaves one as it is). */
function settingsData(v: z.infer<typeof activityInput>) {
  const json = (x: unknown) => (x === undefined ? undefined : x === null ? Prisma.DbNull : (x as Prisma.InputJsonValue));
  return {
    description: v.description,
    level: v.level ?? null,
    skills: [...new Set(v.skills ?? [])],
    element: v.element,
    graded: v.phase === 'YOU_DO' ? true : v.graded,
    testType: v.phase === 'YOU_DO' ? (v.testType ?? null) : null,
    totalMarks: v.content === 'COMBINED' ? null : (v.totalMarks ?? null),
    quizMarks: v.content === 'COMBINED' ? (v.quizMarks ?? null) : null,
    programMarks: v.content === 'COMBINED' ? (v.programMarks ?? null) : null,
    cutOffAt: v.allowLate ? v.cutOffAt : null,
    gradeBy: v.gradeBy,
    plan: json(v.plan ? storedPlan(v.plan) : v.plan),
    notify: json(v.notify),
    grading: json(v.grading),
    security: json(v.security),
  };
}

/** After the plan changes: questions get their planned marks, and work is marked again. */
async function applyPlan(activityId: string) {
  const act = await prisma.lmsActivity.findUnique({ where: { id: activityId }, include: { questions: true } });
  if (!act) return;
  for (const q of act.questions) {
    const m = plannedMarks(act, q);
    if (m !== null && m !== q.marks) await prisma.lmsQuestion.update({ where: { id: q.id }, data: { marks: m } });
  }
  await rescore(activityId);
}

const ACTIVITY_LIST = {
  id: true,
  showResults: true,
  courseId: true,
  nodeId: true,
  phase: true,
  kind: true,
  content: true,
  title: true,
  status: true,
  opensAt: true,
  dueAt: true,
  allowLate: true,
  cutOffAt: true,
  gradeBy: true,
  maxMarks: true,
  attempts: true,
  timeLimit: true,
  code: true,
  level: true,
  skills: true,
  element: true,
  graded: true,
  testType: true,
  security: true,
  createdAt: true,
  // The plan and its marks: what the list needs to say whether every planned question is in (shortOfPlan).
  plan: true,
  totalMarks: true,
  quizMarks: true,
  programMarks: true,
  questions: { select: { marks: true, type: true, difficulty: true } },
} satisfies Prisma.LmsActivitySelect;

export const totalOf = (a: { maxMarks: number | null; questions: Array<{ marks: number }> }) => (a.questions.length ? Math.round(a.questions.reduce((n, q) => n + q.marks, 0) * 100) / 100 : (a.maxMarks ?? 0));

/** A tab that teaches rather than sets work — its exercises aren't numbered. */
const UNNUMBERED_TABS = /^learn$/i;

/**
 * What an exercise is called by number in its course: every assessment Assessment 1, 2 … (whichever tab holds it); any
 * other exercise by its tab — Practice 1, Practice 2, Practical 1 … (the tab it's listed under, activityNamer). Learn
 * isn't numbered. Counted in the order they were made, drafts too, so ones made before this was shown are numbered as
 * well and a new one takes the next. Worked out, not stored: removing one moves those after it up a number.
 */
function numberer(course: CourseHead) {
  const named = activityNamer(course);
  return (act: { kind: string; element: string | null }) => (act.kind === 'ASSESSMENT' ? 'Assessment' : named.name(act));
}
export async function exerciseNumbers(courseId: string, course?: CourseHead) {
  const [rows, c] = await Promise.all([
    prisma.lmsActivity.findMany({ where: { courseId }, select: { id: true, kind: true, element: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    course ?? prisma.lmsCourse.findUniqueOrThrow({ where: { id: courseId }, select: COURSE_HEAD }),
  ]);
  const series = numberer(c as CourseHead);
  const count = new Map<string, number>();
  const out = new Map<string, string>();
  for (const r of rows) {
    const key = series(r);
    if (UNNUMBERED_TABS.test(key.trim())) continue;
    const n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    out.set(r.id, `${key} ${n}`);
  }
  return out;
}

export async function listActivities(ctx: Ctx, courseId: string, phase?: 'WE_DO' | 'YOU_DO') {
  const a = await courseAccess(ctx, courseId);
  // Drafts that are ready (their questions in) go out to students first.
  await publishReady({ courseId });
  const rows = await prisma.lmsActivity.findMany({
    where: { courseId, ...(phase ? { phase } : {}), ...(a.can.staff ? {} : { status: LIVE_ACTIVITY }) },
    select: ACTIVITY_LIST,
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  const ids = rows.map((r) => r.id);
  // A student's tries that are over are handed in first (work.ts → Answering).
  if (!a.can.staff && ids.length) await finishOver({ userId: ctx.userId, activityId: { in: ids } });
  // Staff: how many handed in / wait to be marked. Students: their own latest, and a try they're answering.
  const [counts, own, students, numbers] = await Promise.all([
    a.can.staff && ids.length ? prisma.lmsSubmission.groupBy({ by: ['activityId', 'status'], where: { activityId: { in: ids }, ...HANDED_IN }, _count: { _all: true } }) : [],
    !a.can.staff && ids.length ? prisma.lmsSubmission.findMany({ where: { activityId: { in: ids }, userId: ctx.userId }, select: { id: true, activityId: true, status: true, score: true, attempt: true, submittedAt: true, createdAt: true, proctor: true }, orderBy: { attempt: 'desc' } }) : [],
    a.can.staff ? prisma.lmsEnrolment.count({ where: { courseId, role: 'STUDENT', ...IN_COURSE } }) : 0,
    exerciseNumbers(courseId, a.course),
  ]);
  const mine = own.filter((m) => m.status !== ANSWERING);
  return {
    students,
    items: rows.map((r) => {
      const my = mine.find((m) => m.activityId === r.id);
      const live = own.find((m) => m.activityId === r.id && m.status === ANSWERING);
      const c = counts.filter((x) => x.activityId === r.id);
      return {
        id: r.id,
        nodeId: r.nodeId,
        phase: r.phase,
        kind: r.kind,
        content: r.content,
        title: r.title,
        /** Its number in the course: Assessment 1 … or Practice 1, Practical 2 … (exerciseNumbers). */
        seq: numbers.get(r.id) ?? null,
        status: r.status,
        opensAt: r.opensAt?.toISOString() ?? null,
        dueAt: r.dueAt?.toISOString() ?? null,
        allowLate: r.allowLate,
        cutOffAt: r.cutOffAt?.toISOString() ?? null,
        gradeBy: a.can.staff ? (r.gradeBy?.toISOString() ?? null) : null,
        code: r.code,
        level: r.level,
        skills: r.skills ?? [],
        element: r.element,
        graded: r.graded,
        testType: r.testType,
        questions: r.questions.length,
        total: totalOf(r),
        attempts: r.attempts,
        timeLimit: r.timeLimit,
        createdAt: r.createdAt.toISOString(),
        ...(a.can.staff
          ? {
              handedIn: c.reduce((n, x) => n + x._count._all, 0),
              toMark: c.filter((x) => x.status === 'SUBMITTED').reduce((n, x) => n + x._count._all, 0),
              // What it still needs before anyone can answer it — null once every planned question is in.
              short: shortOfPlan(r),
            }
          : // Their marks only once its results are out (an exercise may keep them until it ends).
            { mine: my ? { status: my.status, score: my.status === 'GRADED' && resultsOpen(r, my) ? my.score : null, attempt: my.attempt, submittedAt: my.submittedAt.toISOString() } : null, answering: live ? answeringOf(r, live) : null }),
      };
    }),
  };
}

export async function activityOr404(ctx: Ctx, id: string) {
  const act = await prisma.lmsActivity.findFirst({ where: { id, collegeId: ctx.collegeId }, include: { questions: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } } });
  if (!act) throw errors.notFound('Activity');
  return act;
}
export type ActivityRow = Awaited<ReturnType<typeof activityOr404>>;

/** Students see marks and right answers once marked — or, set so, after the due time. */
export function resultsOpen(act: { showResults: string; dueAt: Date | null; status: string }, sub: { status: string } | null) {
  if (!sub || sub.status !== 'GRADED') return false;
  if (act.showResults === 'AFTER_DUE') return act.status === 'CLOSED' || (!!act.dueAt && act.dueAt.getTime() <= clock.nowMs());
  return true;
}


/** One activity: staff get the questions with answers; students the questions (from its start time), and their own answers and marks. */
/** An outline item's titles from the top — its module, then its topic … — for breadcrumbs. */
async function trailOf(courseId: string, nodeId: string | null) {
  if (!nodeId) return [];
  const nodes = await prisma.lmsOutlineNode.findMany({ where: { courseId }, select: { id: true, parentId: true, title: true } });
  const by = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  for (let n = by.get(nodeId), i = 0; n && i < 20; n = n.parentId ? by.get(n.parentId) : undefined, i++) out.unshift(n.title);
  return out;
}

export async function getActivity(ctx: Ctx, id: string) {
  const act = await activityOr404(ctx, id);
  const a = await courseAccess(ctx, act.courseId);
  if (!a.can.staff && (act.status === 'DRAFT' || act.status === 'INACTIVE')) throw errors.notFound('Activity');
  // A student's try that's over is handed in first (work.ts → Answering); one still being answered isn't a hand-in.
  if (!a.can.staff) await finishOver({ activityId: id, userId: ctx.userId });
  const own = a.can.staff ? [] : await prisma.lmsSubmission.findMany({ where: { activityId: id, userId: ctx.userId }, orderBy: { attempt: 'desc' } });
  const mine = own.filter((s) => s.status !== ANSWERING);
  const live = own.find((s) => s.status === ANSWERING) ?? null;
  const latest = mine[0] ?? null;
  const open = resultsOpen(act, latest);
  const now = clock.nowMs();
  const notYet = !!act.opensAt && act.opensAt.getTime() > now;
  const pastDue = !!act.dueAt && act.dueAt.getTime() < now;
  const pastCutOff = !!act.cutOffAt && act.cutOffAt.getTime() < now;
  const used = mine.length;
  // A quiz has its tries; an assignment or program is handed in once and can be changed until it's marked.
  // A try being answered carries on while it's open (one that's over was handed in above).
  const canAnswer =
    a.can.submit &&
    act.status === 'PUBLISHED' &&
    (!!live ||
      (!notYet &&
        (!pastDue || (act.allowLate && !pastCutOff)) &&
        (act.kind === 'ASSESSMENT' ? act.attempts === 0 || used < act.attempts : !latest || latest.status !== 'GRADED')));
  return {
    activity: {
      id: act.id,
      courseId: act.courseId,
      course: { id: a.course.id, code: a.course.code, title: a.course.title, levelNames: a.course.levelNames, languages: a.course.languages, layout: a.course.layout },
      nodeId: act.nodeId,
      // Where it sits: its module, topic … from the top (the pages' breadcrumbs).
      trail: await trailOf(act.courseId, act.nodeId),
      phase: act.phase,
      kind: act.kind,
      content: act.content,
      title: act.title,
      /** Its number in the course: Assessment 1 … or Practice 1, Practical 2 … (exerciseNumbers). */
      seq: (await exerciseNumbers(act.courseId, a.course)).get(act.id) ?? null,
      instructions: act.instructions,
      status: act.status,
      opensAt: act.opensAt?.toISOString() ?? null,
      dueAt: act.dueAt?.toISOString() ?? null,
      allowLate: act.allowLate,
      answerText: act.answerText,
      answerFile: act.answerFile,
      maxMarks: act.maxMarks,
      attempts: act.attempts,
      timeLimit: act.timeLimit,
      showResults: act.showResults,
      total: totalOf(act),
      code: act.code,
      description: act.description,
      level: act.level,
      skills: act.skills ?? [],
      element: act.element,
      graded: act.graded,
      testType: act.testType,
      totalMarks: act.totalMarks,
      quizMarks: act.quizMarks,
      programMarks: act.programMarks,
      cutOffAt: act.cutOffAt?.toISOString() ?? null,
      gradeBy: a.can.staff ? (act.gradeBy?.toISOString() ?? null) : null,
      plan: planOf(act.plan),
      notify: a.can.staff ? notifyOf(act.notify) : null,
      grading: gradingOf(act.grading),
      security: securityOf(act.security),
    },
    // Before its start time students see that it's coming, not its questions.
    questions: a.can.staff || !notYet ? await Promise.all(act.questions.map((q) => questionView(q, { withAnswers: a.can.staff || open, staff: a.can.staff }))) : [],
    can: a.can,
    role: a.role,
    student: a.can.staff
      ? null
      : {
          canAnswer,
          notYet,
          pastDue,
          pastCutOff,
          attemptsLeft: act.kind === 'ASSESSMENT' && act.attempts > 0 ? Math.max(0, act.attempts - used) : null,
          resultsOpen: open,
          answering: live ? answeringOf(act, live) : null,
          submissions: await Promise.all(
            mine.map(async (s) => ({
              id: s.id,
              attempt: s.attempt,
              status: s.status,
              answers: (s.answers as Record<string, string | string[]> | null) ?? {},
              // Hidden test cases emptied: a student sees only whether each passed.
              results: resultsForStudent(s.results as Results | null),
              text: s.text,
              fileName: s.fileName,
              fileUrl: await fileUrl(s.fileKey, s.fileName),
              files: await filesView(s.files),
              late: s.late,
              submittedAt: s.submittedAt.toISOString(),
              score: resultsOpen(act, s) ? s.score : null,
              marks: resultsOpen(act, s) ? ((s.marks as Record<string, number> | null) ?? null) : null,
              feedback: s.status === 'GRADED' || s.status === 'RETURNED' ? s.feedback : null,
            })),
          ),
        },
  };
}

async function nextActivityOrder(courseId: string) {
  const last = await prisma.lmsActivity.findFirst({ where: { courseId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  return (last?.sortOrder ?? -1) + 1;
}

/** The next exercise code in a course: EX101, EX102 … (unique in the course — the database holds it to that). */
async function codeFor(courseId: string) {
  const codes = await prisma.lmsActivity.findMany({ where: { courseId }, select: { code: true } });
  return `EX${Math.max(100, ...codes.map((x) => Number(/^EX(\d+)$/.exec(x.code ?? '')?.[1] ?? 0))) + 1}`;
}

/** The code a new exercise will get — shown in its form (it's given when saved, so another one saved first takes it). */
export async function nextCode(ctx: Ctx, courseId: string, v: { kind?: string; element?: string | null } = {}) {
  const a = await needCourse(ctx, courseId, 'addActivities', 'You can’t add activities to this course');
  const [code, numbers] = await Promise.all([codeFor(courseId), exerciseNumbers(courseId, a.course)]);
  // A new exercise's number: the one after the last of its series (exerciseNumbers) — Assessment 4, Practice 3 …
  let seq: string | null = null;
  if (v.kind) {
    const key = numberer(a.course)({ kind: v.kind, element: v.element ?? null });
    if (!UNNUMBERED_TABS.test(key.trim())) seq = `${key} ${[...numbers.values()].filter((s) => s.slice(0, s.lastIndexOf(' ')) === key).length + 1}`;
  }
  return { code, seq };
}

export async function addActivity(ctx: Ctx, courseId: string, v: z.infer<typeof activityInput>) {
  const a = await needCourse(ctx, courseId, 'addActivities', 'You can’t add activities to this course');
  if (!tabTakes(a.course, v.element, v.kind === 'ASSIGNMENT' ? 'assignment' : 'assessment')) throw bad('element', NOT_IN_TAB(v.element));
  // Its code is the course's next; two saved at once — the second tries the one after.
  for (let tries = 0; ; tries++) {
    try {
      return await createActivity(ctx, courseId, v, a.course.code, await codeFor(courseId));
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || tries >= 4) throw e;
    }
  }
}

async function createActivity(ctx: Ctx, courseId: string, v: z.infer<typeof activityInput>, courseCode: string, code: string) {
  const act = await prisma.lmsActivity.create({
    data: {
      collegeId: ctx.collegeId,
      courseId,
      nodeId: await checkNode(courseId, v.nodeId),
      phase: v.phase,
      kind: v.kind,
      content: v.content,
      title: v.title,
      instructions: v.instructions,
      opensAt: v.opensAt,
      dueAt: v.dueAt,
      allowLate: v.allowLate,
      answerText: v.kind === 'ASSIGNMENT' ? v.answerText : false,
      answerFile: v.kind === 'ASSIGNMENT' ? v.answerFile : false,
      maxMarks: v.maxMarks ?? null,
      attempts: v.kind === 'ASSESSMENT' ? v.attempts : 1,
      timeLimit: v.timeLimit ?? null,
      showResults: v.showResults,
      code,
      ...settingsData(v),
      sortOrder: await nextActivityOrder(courseId),
      createdById: ctx.userId,
    },
  });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_activity', entityId: act.id, summary: `added the ${v.phase === 'WE_DO' ? 'assignment' : 'assessment'} ${v.kind.toLowerCase()} (${CONTENT_WORD[v.content]}) ${code} “${act.title}” to ${courseCode}` });
  return { id: act.id, code };
}

async function forActivity(ctx: Ctx, id: string, what: 'editActivities' | 'deleteActivities' | 'addActivities') {
  const act = await activityOr404(ctx, id);
  const a = await needCourse(ctx, act.courseId, what, 'You can’t change this course’s activities');
  return { act, a };
}

export async function updateActivity(ctx: Ctx, id: string, v: z.infer<typeof activityInput>) {
  const { act } = await forActivity(ctx, id, 'editActivities');
  // Its kind stays once someone has answered (their answers were made for it); what each kind takes, as when added.
  const kind = (await prisma.lmsSubmission.count({ where: { activityId: id } })) ? act.kind : v.kind;
  // Its questions must still fit what it holds.
  const misfit = act.questions.find((q) => !fits(v.content, q.type));
  if (misfit) throw bad('content', misfit.type === 'CODE' ? 'It has program questions — remove them, or make it Combined' : 'It has quiz questions — remove them, or make it Combined');
  await prisma.lmsActivity.update({
    where: { id },
    data: {
      phase: v.phase,
      kind,
      content: v.content,
      title: v.title,
      instructions: v.instructions,
      nodeId: await checkNode(act.courseId, v.nodeId),
      opensAt: v.opensAt,
      dueAt: v.dueAt,
      allowLate: v.allowLate,
      answerText: kind === 'ASSIGNMENT' ? v.answerText : false,
      answerFile: kind === 'ASSIGNMENT' ? v.answerFile : false,
      maxMarks: v.maxMarks ?? null,
      attempts: kind === 'ASSESSMENT' ? v.attempts : 1,
      timeLimit: v.timeLimit ?? null,
      showResults: v.showResults,
      ...settingsData(v),
    },
  });
  await applyPlan(id);
  await publishReady({ id });
  return { ok: true };
}

/** What keeps an exercise from students — null: it can be published (the Publish button's checks; `plan`: its plan filled too, as for a draft). */
function notReady(act: Pick<ActivityRow, 'kind' | 'content' | 'answerText' | 'answerFile' | 'questions' | 'plan' | 'graded' | 'totalMarks' | 'quizMarks' | 'programMarks'>, plan = true) {
  if (!act.questions.length && (act.kind === 'ASSESSMENT' || act.content !== 'QUIZ')) return `Add the ${act.content === 'PROGRAM' ? 'programs' : 'questions'} before publishing the ${act.kind === 'ASSESSMENT' ? 'assessment' : 'assignment'}`;
  if (act.kind === 'ASSIGNMENT' && !act.questions.length && !act.answerText && !act.answerFile) return 'Add questions, or let students write or upload an answer';
  return plan ? shortOfPlan(act) : null;
}

/** First time out: its course's students are told (LMS → Settings). */
async function announce(collegeId: string, act: Pick<ActivityRow, 'id' | 'courseId' | 'phase' | 'title' | 'dueAt' | 'notify'>, course: { code: string; title: string; status: string; layout: string }) {
  if (course.status !== 'PUBLISHED' || !notifyOf(act.notify).students || !(await settingsOf(collegeId)).notifyStudents) return;
  const students = await prisma.lmsEnrolment.findMany({ where: { courseId: act.courseId, role: 'STUDENT', status: 'ACTIVE' }, select: { userId: true } });
  await notify({
    collegeId,
    moduleKey: 'lms',
    eventKey: 'lms.published',
    userIds: students.map((s) => s.userId),
    // Only a structure-grid course says We Do / You Do; a Tree or Learning tabs course, assignment / assessment.
    title: `${act.phase === 'WE_DO' ? 'Assignment' : 'Assessment'}: ${act.title}`,
    body: `${course.code} · ${course.title}${act.dueAt ? ` — due ${act.dueAt.toISOString().slice(0, 10)}` : ''}`,
    href: `/lms/courses/${act.courseId}/activities/${act.id}`,
  }).catch(() => null);
}

/**
 * A draft goes out to students by itself once it's ready — as in SmartCliff LMS, where an exercise shows as soon as its
 * questions are in: at least one question, and everything else Publish asks for. (Kept from students on purpose: switch
 * it off — Inactive.) After a question or its settings change, and for a course's drafts whenever its work is listed.
 */
export async function publishReady(where: { id: string } | { courseId: string }) {
  const drafts = await prisma.lmsActivity.findMany({ where: { ...where, status: 'DRAFT', questions: { some: {} } }, include: { questions: true, course: { select: { code: true, title: true, status: true, layout: true } } } });
  for (const act of drafts) {
    if (notReady(act)) continue;
    const { count } = await prisma.lmsActivity.updateMany({ where: { id: act.id, status: 'DRAFT' }, data: { status: 'PUBLISHED' } });
    if (!count) continue;
    await audit({ collegeId: act.collegeId, actorId: null, actorName: 'LMS', source: 'system' }, { action: 'update', entityType: 'lms_activity', entityId: act.id, summary: `published “${act.title}” in ${act.course.code} — its questions are in` });
    await announce(act.collegeId, act, act.course);
  }
}

export async function setActivityStatus(ctx: Ctx, id: string, status: 'DRAFT' | 'PUBLISHED' | 'INACTIVE' | 'CLOSED') {
  const { act, a } = await forActivity(ctx, id, 'editActivities');
  if (status === 'INACTIVE' && act.status === 'DRAFT') throw errors.badRequest('Publish it first — a draft isn’t shown to students anyway');
  const problem = status === 'PUBLISHED' ? notReady(act, act.status === 'DRAFT') : null;
  if (problem) throw errors.badRequest(problem);
  if (status === 'DRAFT' && (await prisma.lmsSubmission.count({ where: { activityId: id } }))) throw errors.badRequest('Students have answered it — close it instead');
  await prisma.lmsActivity.update({ where: { id }, data: { status } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_activity', entityId: id, summary: `${status === 'PUBLISHED' ? (act.status === 'INACTIVE' ? 'activated' : act.status === 'CLOSED' ? 'reopened' : 'published') : status === 'CLOSED' ? 'closed' : status === 'INACTIVE' ? 'deactivated' : 'unpublished'} “${act.title}” in ${a.course.code}` });
  if (status === 'PUBLISHED' && act.status === 'DRAFT') await announce(ctx.collegeId, act, a.course);
  return { ok: true, status };
}

export async function deleteActivity(ctx: Ctx, id: string) {
  const { act, a } = await forActivity(ctx, id, 'deleteActivities');
  const subs = await prisma.lmsSubmission.findMany({ where: { activityId: id }, select: { fileKey: true, files: true } });
  const keys = [
    ...subs.flatMap((x) => [x.fileKey, ...Object.values((x.files ?? {}) as Record<string, StoredFile[]>).flat().map((f) => f.key)]),
    ...act.questions.map((q) => q.imageKey),
  ].filter((k): k is string => !!k);
  await prisma.lmsActivity.delete({ where: { id } });
  await removeUnused(keys);
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_activity', entityId: id, summary: `removed “${act.title}” from ${a.course.code}` });
  return { ok: true };
}

// ───────────── Questions ─────────────

function checkFits(act: { content: string; kind: string }, type: string) {
  if (fits(act.content, type)) return;
  const what = act.kind === 'ASSESSMENT' ? 'assessment' : 'assignment';
  if (act.content === 'OTHER') throw bad('type', `This ${what} is Other — it takes written answers and files; make it MCQ, Programming or Combined for other questions`);
  if (type === 'FILE') throw bad('type', `File uploads go in an Other ${what}`);
  throw bad('type', type === 'CODE' ? `This ${what} is MCQ — make it Programming or Combined to add programs` : `This ${what} is a program — make it MCQ or Combined to add quiz questions`);
}

/** A program in a language the course's test configuration takes (no Core programming language ticked: any). */
/** Frontend in a course's test configuration: its program questions may be web pages. */
const FRONTEND = ['html', 'css', 'bootstrap', 'react', 'nextjs'];
function checkLanguage(course: { languages: string[] }, v: QuestionInput) {
  const lang = v.type === 'CODE' ? (v.config as { language?: string } | null)?.language : null;
  const allowed = [...codeLanguages(course.languages), ...(course.languages.some((x) => FRONTEND.includes(x)) ? ['web'] : [])];
  if (lang && allowed.length && !allowed.includes(lang)) throw bad('config.language', `This course’s programs are in ${allowed.join(', ')} — change Test configuration (Core programming) in its details to use ${lang}`);
}

/**
 * Add Questions → Question bank — the two places an exercise's questions can be picked from, in one answer:
 *
 *  · `items`: **this course's own** — its other exercises' questions.
 *  · `bank`: the **college's question bank** (bank.ts) — the active questions written for this course's degree and
 *    department, and the General ones. They belong to no course, so the same question serves every course that wants it.
 *
 * Both are of the kinds this exercise takes and come in full (answers, test cases …) to fill the question form with.
 * Copies of one question are listed once within each place; one this exercise has already (the same words, the same
 * type) is marked rather than hidden.
 */
export async function questionBank(ctx: Ctx, activityId: string) {
  const { act, a } = await forActivity(ctx, activityId, 'editActivities');
  const rows = await prisma.lmsQuestion.findMany({
    where: { collegeId: ctx.collegeId, activity: { courseId: act.courseId }, activityId: { not: activityId } },
    orderBy: [{ activity: { createdAt: 'asc' } }, { sortOrder: 'asc' }],
    take: 2000,
    include: { activity: { select: { id: true, title: true, code: true } } },
  });
  const have = new Set(act.questions.map(promptKey));
  const takes = (type: string) => fits(act.content, type);
  const seen = new Set<string>();
  const unique = rows.filter((q) => {
    const k = promptKey(q);
    if (!takes(q.type) || !promptWords(q.prompt) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const [items, bank] = await Promise.all([
    Promise.all(
      unique.map(async (q) => ({
        // Its picture stays with its own exercise.
        ...(await questionView({ ...q, imageKey: null, imageName: null }, { withAnswers: true, staff: true })),
        exercise: { id: q.activity.id, title: q.activity.title, code: q.activity.code },
        already: have.has(promptKey(q)),
      })),
    ),
    bankForCourse(ctx, a.course, takes, have),
  ]);
  return { items, bank };
}

export async function addQuestion(ctx: Ctx, activityId: string, v: QuestionInput) {
  const { act, a } = await forActivity(ctx, activityId, 'editActivities');
  checkFits(act, v.type);
  checkLanguage(a.course, v);
  // The plan caps each part's questions and sets their marks.
  const full = noRoom(act, v);
  if (full) throw bad(full.startsWith('Pick its difficulty') ? 'difficulty' : 'type', full);
  const marks = plannedMarks(act, { type: v.type, difficulty: v.difficulty ?? null }) ?? v.marks;
  const q = await prisma.lmsQuestion.create({ data: { collegeId: ctx.collegeId, activityId, ...questionData(v), marks, sortOrder: (act.questions.at(-1)?.sortOrder ?? -1) + 1 } });
  await rescore(activityId);
  // Its questions in: a draft goes out to students.
  await publishReady({ id: activityId });
  return { id: q.id };
}

export async function updateQuestion(ctx: Ctx, activityId: string, id: string, v: QuestionInput) {
  const { act, a } = await forActivity(ctx, activityId, 'editActivities');
  checkLanguage(a.course, v);
  const was = act.questions.find((q) => q.id === id);
  if (!was) throw errors.notFound('Question');
  checkFits(act, v.type);
  // Moved to another part or level: it needs room there.
  const full = was.type !== v.type || was.difficulty !== (v.difficulty ?? null) ? noRoom(act, v, id) : null;
  if (full) throw bad(full.startsWith('Pick its difficulty') ? 'difficulty' : 'type', full);
  const marks = plannedMarks(act, { type: v.type, difficulty: v.difficulty ?? null }) ?? v.marks;
  await prisma.lmsQuestion.update({ where: { id }, data: { ...questionData(v), marks } });
  await rescore(activityId);
  await publishReady({ id: activityId });
  return { ok: true };
}

export async function deleteQuestion(ctx: Ctx, activityId: string, id: string) {
  const { act } = await forActivity(ctx, activityId, 'editActivities');
  const q = act.questions.find((x) => x.id === id);
  if (!q) throw errors.notFound('Question');
  await prisma.lmsQuestion.delete({ where: { id } });
  await removeUnused([q.imageKey]);
  await rescore(activityId);
  return { ok: true };
}

const PICTURE = /^image\/(png|jpe?g|gif|webp)$/;
/** A question's picture (PNG, JPG, GIF or WebP, up to 5 MB) — put in, or replaced. */
export async function setQuestionImage(ctx: Ctx, activityId: string, id: string, file: UploadedFile | undefined) {
  const { act } = await forActivity(ctx, activityId, 'editActivities');
  const q = act.questions.find((x) => x.id === id);
  if (!q) throw errors.notFound('Question');
  if (!file) throw bad('image', 'Choose a picture');
  if (!PICTURE.test(file.mimetype)) throw bad('image', 'A PNG, JPG, GIF or WebP picture');
  if (file.size > 5 * 1024 * 1024) throw bad('image', 'Keep the picture under 5 MB');
  const key = tenantKey(ctx.collegeId, 'lms', file.originalname);
  await storage.put(key, file.buffer, file.mimetype);
  await prisma.lmsQuestion.update({ where: { id }, data: { imageKey: key, imageName: file.originalname.slice(0, 200) } });
  // The old picture goes once nothing uses it — a duplicated course's question may still.
  await removeUnused([q.imageKey]);
  return { ok: true };
}

export async function removeQuestionImage(ctx: Ctx, activityId: string, id: string) {
  const { act } = await forActivity(ctx, activityId, 'editActivities');
  const q = act.questions.find((x) => x.id === id);
  if (!q) throw errors.notFound('Question');
  await prisma.lmsQuestion.update({ where: { id }, data: { imageKey: null, imageName: null } });
  await removeUnused([q.imageKey]);
  return { ok: true };
}

export const questionOrder = z.object({ ids: z.array(z.string().min(1)).min(1).max(500) });
export async function orderQuestions(ctx: Ctx, activityId: string, v: z.infer<typeof questionOrder>) {
  const { act } = await forActivity(ctx, activityId, 'editActivities');
  const ids = new Set(act.questions.map((q) => q.id));
  if (v.ids.length !== ids.size || v.ids.some((id) => !ids.has(id))) throw errors.badRequest('The questions changed — reload and try again');
  await prisma.$transaction(v.ids.map((id, i) => prisma.lmsQuestion.update({ where: { id }, data: { sortOrder: i } })));
  return { ok: true };
}

