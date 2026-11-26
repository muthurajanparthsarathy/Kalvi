/**
 * Duplicate a course (LMS → Courses → ⋮ → Duplicate): the same course for another degree, department or batch, without
 * uploading anything again.
 *  - Its content comes across: the outline, written pages, files and links in their folders, exercises and their
 *    questions, Test your skill questions, feedback forms, animations, the calendar's daily sessions. Files aren't
 *    copied — the copy points at the very same stored files, and files.ts removes one only when nothing uses it.
 *  - Its people don't, nor anything they did: no enrolments or bulk-enrolment rules, hand-ins, marks, progress,
 *    attendance or feedback answers — the copy starts with fresh candidates.
 *  - It isn't placed: degree, department, batch, section, semester, subject and dates are for whoever manages it to
 *    assign (the list marks it Not assigned). A creator who may make courses only in their degree or department keeps
 *    those, so the copy stays in their reach.
 * It starts as a draft named "<title> (copy)", with the next free code. Its exercises keep their settings and questions
 * but not their dates — those were the old run's (one that had closed opens again).
 */
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { errors } from '../../lib/errors.js';
import { actor, courseAccess, type Ctx } from './common.js';
import { suggestCode } from './courses.js';

/** A new row id in cuid's shape — made here, so the copies can point at one another before they're written. */
const newId = () => `c${Date.now().toString(36)}${randomBytes(12).toString('hex')}`.slice(0, 25);

/** Every id in a JSON value swapped for its copy's: ids are unique tokens, so swapping them as text is safe. */
function swapIds<T>(value: T, ids: Map<string, string>): T {
  if (value == null || !ids.size) return value;
  return JSON.parse(JSON.stringify(value).replace(/c[a-z0-9]{20,30}/g, (m) => ids.get(m) ?? m)) as T;
}
/** A nullable JSON column's value for a write. */
const json = (v: Prisma.JsonValue | null) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));
/** Rows in the order they can be written: parents before the rows inside them. */
const byDepth = <T>(rows: T[], depth: (r: T) => number) => {
  const groups = new Map<number, T[]>();
  for (const r of rows) groups.set(depth(r), [...(groups.get(depth(r)) ?? []), r]);
  return [...groups].sort((a, b) => a[0] - b[0]).map(([, g]) => g);
};

export async function duplicateCourse(ctx: Ctx, id: string) {
  if (!ctx.access.perms.has('lms.courses.create')) throw errors.forbidden('You can’t make courses');
  const a = await courseAccess(ctx, id);
  if (!a.can.staff) throw errors.forbidden('You can’t copy this course');
  const src = await prisma.lmsCourse.findFirstOrThrow({ where: { id, collegeId: ctx.collegeId } });
  // Someone who makes courses only in their degree or department: the copy stays there, or it would leave their reach.
  const scope = ctx.access.perms.get('lms.courses.create');
  const { departmentIds, degreeIds } = ctx.access.anchors;
  if (scope === 'DEPARTMENT' && !(src.departmentId && departmentIds.includes(src.departmentId))) throw errors.forbidden('You make courses only for your departments — this course isn’t in them');
  if (scope === 'DEGREE' && !(src.degreeId && degreeIds.includes(src.degreeId))) throw errors.forbidden('You make courses only for your degrees — this course isn’t in them');
  const keep = scope === 'DEPARTMENT' || scope === 'DEGREE';

  const where = { courseId: id };
  const [nodes, folders, resources, pages, activities, skills, forms, calendar, animations] = await Promise.all([
    prisma.lmsOutlineNode.findMany({ where }),
    prisma.lmsResourceFolder.findMany({ where }),
    prisma.lmsResource.findMany({ where }),
    prisma.lmsTabPage.findMany({ where }),
    prisma.lmsActivity.findMany({ where, include: { questions: true } }),
    prisma.lmsSkillQuestion.findMany({ where }),
    prisma.lmsFeedbackForm.findMany({ where }),
    prisma.lmsCalendar.findUnique({ where }),
    prisma.lmsAnimation.findMany({ where, include: { assets: true } }),
  ]);

  // Every row's copy has its id from the start; JSON that names a row (merged structure cells, a page's animations, an
  // animation's assets) is pointed at the copies.
  const ids = new Map<string, string>();
  for (const x of [...nodes, ...folders, ...resources, ...activities, ...animations, ...animations.flatMap((m) => m.assets)]) ids.set(x.id, newId());
  const to = (old: string | null) => (old ? (ids.get(old) ?? null) : null);
  const collegeId = ctx.collegeId;
  const courseId = newId();
  const title = `${src.title} (copy)`.slice(0, 140);

  const folderOf = new Map(folders.map((f) => [f.id, f]));
  const folderDepth = (f: (typeof folders)[number]) => {
    let d = 0;
    for (let p = f.parentId; p && d < 100; p = folderOf.get(p)?.parentId ?? null) d++;
    return d;
  };
  const write = async (code: string) =>
    prisma.$transaction(
      async (tx) => {
        await tx.lmsCourse.create({
          data: {
            id: courseId,
            collegeId,
            code,
            title,
            description: src.description,
            category: src.category,
            // Not placed yet — assigned by whoever manages it.
            degreeId: keep ? src.degreeId : null,
            departmentId: keep ? src.departmentId : null,
            degreeName: keep ? src.degreeName : null,
            departmentName: keep ? src.departmentName : null,
            levelNames: src.levelNames,
            layout: src.layout,
            tabs: src.tabs,
            level: src.level,
            imageKey: src.imageKey,
            imageName: src.imageName,
            followsCurriculum: src.followsCurriculum,
            syllabus: json(src.syllabus),
            pedagogy: json(src.pedagogy),
            resourceTypes: json(src.resourceTypes),
            languages: src.languages,
            structureMerges: json(swapIds(src.structureMerges, ids)),
            status: 'DRAFT',
            createdById: ctx.userId,
          },
        });
        for (const level of byDepth(nodes, (n) => n.level))
          await tx.lmsOutlineNode.createMany({
            data: level.map((n) => ({ id: ids.get(n.id)!, collegeId, courseId, parentId: to(n.parentId), level: n.level, title: n.title, summary: n.summary, difficulty: n.difficulty, skills: n.skills, hours: json(n.hours), sortOrder: n.sortOrder })),
          });
        for (const depth of byDepth(folders, folderDepth))
          await tx.lmsResourceFolder.createMany({ data: depth.map((f) => ({ id: ids.get(f.id)!, collegeId, courseId, nodeId: to(f.nodeId), element: f.element, parentId: to(f.parentId), name: f.name, createdById: f.createdById })) });
        if (resources.length)
          await tx.lmsResource.createMany({
            data: resources.map((r) => ({
              id: ids.get(r.id)!,
              collegeId,
              courseId,
              nodeId: to(r.nodeId),
              kind: r.kind,
              title: r.title,
              description: r.description,
              url: r.url,
              body: r.body,
              // The same stored file and its preview — not uploaded again.
              fileKey: r.fileKey,
              fileName: r.fileName,
              fileSize: r.fileSize,
              mimeType: r.mimeType,
              previewKey: r.previewKey,
              animated: r.animated,
              visible: r.visible,
              download: r.download,
              folder: r.folder,
              folderId: to(r.folderId),
              element: r.element,
              tags: r.tags,
              sortOrder: r.sortOrder,
              createdById: r.createdById,
            })),
          });
        if (animations.length) {
          await tx.lmsAnimation.createMany({
            data: animations.map((m) => ({
              id: ids.get(m.id)!,
              collegeId,
              courseId,
              nodeId: to(m.nodeId),
              element: m.element,
              folderId: to(m.folderId),
              title: m.title,
              method: m.method,
              // A render still running belongs to the source; the copy has the last finished video, if any.
              status: m.status === 'RENDERING' ? (m.outputKey ? 'READY' : 'DRAFT') : m.status,
              aspect: m.aspect,
              schemaVersion: m.schemaVersion,
              doc: swapIds(m.doc, ids) as Prisma.InputJsonValue,
              durationMs: m.durationMs,
              revision: m.revision,
              resourceId: to(m.resourceId),
              outputKey: m.outputKey,
              outputSize: m.outputSize,
              outputRevision: m.outputRevision,
              publishedDoc: json(swapIds(m.publishedDoc, ids)),
              publishedAt: m.publishedAt,
              generator: json(m.generator),
              sourceId: m.id,
              createdById: m.createdById,
              updatedById: ctx.userId,
            })),
          });
          const assets = animations.flatMap((m) => m.assets.map((x) => ({ ...x, animationId: ids.get(m.id)! })));
          if (assets.length)
            await tx.lmsAnimationAsset.createMany({
              data: assets.map((x) => ({ id: ids.get(x.id)!, collegeId, animationId: x.animationId, kind: x.kind, fileKey: x.fileKey, fileName: x.fileName, mimeType: x.mimeType, size: x.size, durationMs: x.durationMs, width: x.width, height: x.height, source: x.source, createdById: x.createdById })),
            });
        }
        // A page on an item this course doesn't have (none should be) would clash with the whole course's own page.
        const keptPages = pages.filter((p) => !p.nodeId || ids.has(p.nodeId));
        if (keptPages.length)
          await tx.lmsTabPage.createMany({ data: keptPages.map((p) => ({ collegeId, courseId, nodeId: to(p.nodeId), tab: p.tab, content: swapIds(p.content, ids) as Prisma.InputJsonValue, updatedById: p.updatedById })) });
        if (activities.length) {
          await tx.lmsActivity.createMany({
            data: activities.map((x) => ({
              id: ids.get(x.id)!,
              collegeId,
              courseId,
              nodeId: to(x.nodeId),
              phase: x.phase,
              kind: x.kind,
              content: x.content,
              title: x.title,
              instructions: x.instructions,
              // The old run's dates go; one that had closed opens again for the new run.
              status: x.status === 'CLOSED' ? 'PUBLISHED' : x.status,
              opensAt: null,
              dueAt: null,
              cutOffAt: null,
              gradeBy: null,
              allowLate: x.allowLate,
              answerText: x.answerText,
              answerFile: x.answerFile,
              maxMarks: x.maxMarks,
              attempts: x.attempts,
              timeLimit: x.timeLimit,
              showResults: x.showResults,
              code: x.code,
              description: x.description,
              level: x.level,
              skills: x.skills,
              element: x.element,
              graded: x.graded,
              testType: x.testType,
              totalMarks: x.totalMarks,
              quizMarks: x.quizMarks,
              programMarks: x.programMarks,
              plan: json(x.plan),
              notify: json(x.notify),
              grading: json(x.grading),
              security: json(x.security),
              sortOrder: x.sortOrder,
              createdById: x.createdById,
            })),
          });
          const questions = activities.flatMap((x) => x.questions.map((q) => ({ ...q, activityId: ids.get(x.id)! })));
          if (questions.length)
            await tx.lmsQuestion.createMany({
              data: questions.map((q) => ({ collegeId, activityId: q.activityId, type: q.type, prompt: q.prompt, options: json(q.options), answer: json(q.answer), marks: q.marks, difficulty: q.difficulty, explanation: q.explanation, config: json(q.config), required: q.required, imageKey: q.imageKey, imageName: q.imageName, sortOrder: q.sortOrder })),
            });
        }
        const keptSkills = skills.filter((q) => ids.has(q.nodeId));
        if (keptSkills.length)
          await tx.lmsSkillQuestion.createMany({
            data: keptSkills.map((q) => ({ collegeId, courseId, nodeId: ids.get(q.nodeId)!, type: q.type, prompt: q.prompt, options: json(q.options), answer: json(q.answer), marks: q.marks, difficulty: q.difficulty, explanation: q.explanation, config: json(q.config), required: q.required, imageKey: q.imageKey, imageName: q.imageName, sortOrder: q.sortOrder, createdById: q.createdById })),
          });
        // Feedback forms as drafts, without the old run's dates; nobody's answers.
        if (forms.length)
          await tx.lmsFeedbackForm.createMany({ data: forms.map((f) => ({ collegeId, courseId, title: f.title, term: f.term, description: f.description, status: 'DRAFT', scale: json(f.scale), questions: json(f.questions), graceDays: f.graceDays, anonymous: f.anonymous, createdById: f.createdById })) });
        // The calendar's day — its sessions and working days; its start date and what happened are the new run's.
        if (calendar) await tx.lmsCalendar.create({ data: { collegeId, courseId, sessions: json(calendar.sessions), workingDays: calendar.workingDays, updatedById: ctx.userId } });
      },
      { maxWait: 15_000, timeout: 120_000 },
    );

  // The next free code after the course's own (PF101 → PF102); one taken in the meantime gets the one after it.
  let code = await suggestCode(collegeId, src.title);
  try {
    await write(code);
  } catch (e) {
    if ((e as { code?: string })?.code !== 'P2002') throw e;
    code = await suggestCode(collegeId, src.title);
    await write(code);
  }
  await audit(actor(ctx), { action: 'create', entityType: 'lms_course', entityId: courseId, summary: `duplicated ${src.code} · ${src.title} as ${code} — not assigned yet` });
  return { id: courseId, code, title };
}
