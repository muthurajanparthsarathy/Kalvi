/**
 * DPC / PC reviewers — who verifies (DPC.Verification) and who confirms (PC.Confirmation) placement registrations,
 * and for which classes. Each assignment is one person + one step + what they cover: any mix of whole departments,
 * one batch of a department, or single sections (from any department). For a student, the most specific assignment
 * that covers them wins, per step: section > batch > department; people at the same level share it.
 * DPC and PC must be different people for a student. Assigned people do exactly their step — nothing more, whatever
 * their role (a College Admin made DPC only verifies). A Placement Officer who isn't a reviewer can do either step for
 * anyone (someone away, or nobody assigned). The page and the list need Placement → DPC & PC reviewers: College Admin
 * has it; others only when the admin grants it (View to see, Edit to change).
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { COLLEGE_ADMIN } from '../../core/permissions/engine.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { activeSeason } from './engine.js';
import type { Ctx } from './hub.js';

export type Stage = 'DPC' | 'PC';
export const STAGES = ['DPC', 'PC'] as const;
export const STAGE_LABEL: Record<Stage, string> = { DPC: 'DPC verification', PC: 'PC confirmation' };
/** DPC.Verification — Participation → Approve; PC.Confirmation — Registration → Approve. */
export const STAGE_PERM: Record<Stage, string> = { DPC: 'placement.participation.approve', PC: 'placement.registration.approve' };

/** What one assignment covers: a department, one of its batches, or one section. */
export type Cover = { departmentId: string; batchId?: string | null; sectionId?: string | null };
export type Assignment = { id: string; userId: string; name: string; stage: Stage; scopes: Cover[] };
/** The class a student sits in. */
export type Placed = { departmentId: string | null; batchId: string | null; sectionId: string | null };

const coverSchema = z.object({ departmentId: z.string().trim().min(1).max(40), batchId: z.string().trim().max(40).nullish(), sectionId: z.string().trim().max(40).nullish() });
const readScopes = (v: unknown): Cover[] => {
  const r = z.array(coverSchema).safeParse(v);
  return r.success ? r.data : [];
};

/** How specifically a cover matches a class: 3 section · 2 batch · 1 department · 0 not at all. */
export function levelOf(c: Cover, u: Placed) {
  if (!u.departmentId || c.departmentId !== u.departmentId) return 0;
  if (c.sectionId) return c.sectionId === u.sectionId ? 3 : 0;
  if (c.batchId) return c.batchId === u.batchId ? 2 : 0;
  return 1;
}
const bestLevel = (a: Assignment, u: Placed) => a.scopes.reduce((m, c) => Math.max(m, levelOf(c, u)), 0);

/** Everyone holding a step for a class: the assignments at the most specific level that covers it. */
export function holdersOf(list: Assignment[], stage: Stage, u: Placed): Assignment[] {
  let best = 0;
  let out: Assignment[] = [];
  for (const a of list) {
    if (a.stage !== stage) continue;
    const lv = bestLevel(a, u);
    if (!lv || lv < best) continue;
    if (lv > best) (best = lv), (out = []);
    out.push(a);
  }
  return out;
}

export async function assignmentsOf(collegeId: string): Promise<Assignment[]> {
  const rows = await prisma.placementReviewer.findMany({ where: { collegeId, user: { deletedAt: null } }, select: { id: true, userId: true, stage: true, scopes: true, user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } });
  return rows.filter((r) => r.stage === 'DPC' || r.stage === 'PC').map((r) => ({ id: r.id, userId: r.userId, name: r.user.name, stage: r.stage as Stage, scopes: readScopes(r.scopes) }));
}

/** Students covered by any of the viewer's assignments (either step) — they can see them even outside their department. */
export function coverWhere(list: Assignment[], userId: string): Prisma.UserWhereInput | null {
  const mine = list.filter((a) => a.userId === userId).flatMap((a) => a.scopes);
  if (!mine.length) return null;
  return { OR: mine.map((c) => (c.sectionId ? { sectionId: c.sectionId } : c.batchId ? { departmentId: c.departmentId, batchId: c.batchId } : { departmentId: c.departmentId })) };
}
export const covers = (list: Assignment[], userId: string, u: Placed) => list.some((a) => a.userId === userId && bestLevel(a, u) > 0);

/** Who sets reviewers: Placement → DPC & PC reviewers → Edit (College Admin, or whoever the admin gives it). */
export const canManage = (ctx: Ctx) => ctx.access.perms.has('placement.reviewers.edit');
/** The override: a Placement Officer who isn't a reviewer themselves can do either step for anyone. Anyone with an
 * assignment (College Admin included) acts only through it. */
export const overrides = (ctx: Ctx, list: Assignment[], stage: Stage) =>
  ctx.access.roleKeys.includes('placement_officer') && ctx.access.perms.has(STAGE_PERM[stage]) && !list.some((a) => a.userId === ctx.userId);
/** May this viewer do `stage` for this student? Assigned (and still holding the permission), or the override. */
export const mayAct = (ctx: Ctx, list: Assignment[], stage: Stage, u: Placed) =>
  overrides(ctx, list, stage) || (ctx.access.perms.has(STAGE_PERM[stage]) && holdersOf(list, stage, u).some((a) => a.userId === ctx.userId));

/** Tell whoever holds the step for this student (the Placement Officers when nobody does). */
export async function notifyHolders(collegeId: string, stage: Stage, u: Placed, title: string, body: string, href: string) {
  let ids = holdersOf(await assignmentsOf(collegeId), stage, u).map((a) => a.userId);
  if (!ids.length) {
    const rows = await prisma.userRole.findMany({ where: { collegeId, role: { key: 'placement_officer' } }, select: { userId: true } });
    ids = rows.map((r) => r.userId);
  }
  await notify({ collegeId, userIds: ids, moduleKey: 'placement', eventKey: 'placement.verify_needed', title, body, href });
}

// ───────────────────────────── Reviewers page ─────────────────────────────

/** Staff who can take a step: a role (or a personal grant) with the step's permission, or College Admin. */
async function candidates(collegeId: string) {
  const keys = Object.values(STAGE_PERM);
  const [roles, grants, revokes] = await Promise.all([
    prisma.userRole.findMany({
      where: { collegeId, OR: [{ role: { key: COLLEGE_ADMIN } }, { role: { permissions: { some: { permission: { key: { in: keys } } } } } }] },
      select: { userId: true, role: { select: { key: true, permissions: { where: { permission: { key: { in: keys } } }, select: { permission: { select: { key: true } } } } } } },
    }),
    prisma.userPermission.findMany({ where: { collegeId, effect: 'GRANT', permissionKey: { in: keys } }, select: { userId: true, permissionKey: true } }),
    prisma.userPermission.findMany({ where: { collegeId, effect: 'REVOKE', permissionKey: { in: keys } }, select: { userId: true, permissionKey: true } }),
  ]);
  const held = new Map<string, Set<string>>();
  const admins = new Set<string>();
  const add = (userId: string, key: string) => held.set(userId, (held.get(userId) ?? new Set()).add(key));
  for (const r of roles) {
    if (r.role.key === COLLEGE_ADMIN) {
      admins.add(r.userId);
      keys.forEach((k) => add(r.userId, k));
    } else r.role.permissions.forEach((p) => add(r.userId, p.permission.key));
  }
  grants.forEach((g) => add(g.userId, g.permissionKey));
  revokes.forEach((g) => !admins.has(g.userId) && held.get(g.userId)?.delete(g.permissionKey));
  const users = await prisma.user.findMany({
    where: { collegeId, id: { in: [...held.keys()] }, deletedAt: null, kind: { not: 'STUDENT' } },
    select: { id: true, name: true, image: true, designation: true, degreeId: true, departmentId: true, department: { select: { code: true, name: true, degreeId: true } } },
    orderBy: { name: 'asc' },
  });
  return users
    .map((u) => ({
      userId: u.id,
      name: u.name,
      image: u.image ?? null,
      designation: u.designation ?? null,
      department: u.department?.name ?? null,
      // For the picker's Degree / Department filters.
      departmentId: u.departmentId,
      degreeId: u.department?.degreeId ?? u.degreeId,
      dpc: !!held.get(u.id)?.has(STAGE_PERM.DPC),
      pc: !!held.get(u.id)?.has(STAGE_PERM.PC),
    }))
    .filter((u) => u.dpc || u.pc);
}

/** The season's classes (batch · degree · department · section) with their students. */
async function seasonClasses(collegeId: string) {
  const season = await activeSeason(collegeId);
  if (!season) return [];
  const rows = await prisma.placementParticipation.findMany({
    where: { collegeId, seasonId: season.id, status: { not: 'NOT_INTERESTED' }, user: { deletedAt: null } },
    select: { user: { select: { batchId: true, degreeId: true, departmentId: true, sectionId: true, batch: { select: { label: true, status: true } }, degree: { select: { shortName: true } }, department: { select: { code: true, name: true } }, section: { select: { name: true } } } } },
  });
  const map = new Map<string, { key: string; batchId: string | null; batch: string; batchStatus: string | null; degreeId: string | null; degree: string; departmentId: string | null; department: string; departmentName: string; sectionId: string | null; section: string; students: number }>();
  for (const { user: u } of rows) {
    const key = [u.batchId, u.degreeId, u.departmentId, u.sectionId].join('|');
    const g = map.get(key) ?? { key, batchId: u.batchId, batch: u.batch?.label ?? '—', batchStatus: u.batch?.status ?? null, degreeId: u.degreeId, degree: u.degree?.shortName ?? '—', departmentId: u.departmentId, department: u.department?.name ?? '—', departmentName: u.department?.name ?? '', sectionId: u.sectionId, section: u.section?.name ?? '—', students: 0 };
    g.students++;
    map.set(key, g);
  }
  return [...map.values()];
}

/** DPC and PC must be different people: nobody may hold both steps for the same class. */
function sameHolder(list: Assignment[], classes: Placed[], label: (u: Placed) => string) {
  for (const u of classes) {
    const dpc = new Set(holdersOf(list, 'DPC', u).map((a) => a.userId));
    const both = holdersOf(list, 'PC', u).find((a) => dpc.has(a.userId));
    if (both) return `${both.name} would do both DPC verification and PC confirmation for ${label(u)} — the two steps need different people`;
  }
  return null;
}

export async function overview(ctx: Ctx) {
  // Staff only: it lists staff and every class (students have Registration → View for their own registration).
  if (ctx.user.kind === 'STUDENT') throw errors.forbidden('Staff only');
  const season = await activeSeason(ctx.collegeId);
  const [list, people, classes] = await Promise.all([assignmentsOf(ctx.collegeId), candidates(ctx.collegeId), seasonClasses(ctx.collegeId)]);
  const extra = await prisma.user.findMany({ where: { id: { in: list.map((a) => a.userId).filter((id) => !people.some((p) => p.userId === id)) } }, select: { id: true, name: true, image: true, designation: true, department: { select: { code: true, name: true } } } });
  const person = (id: string) => people.find((p) => p.userId === id) ?? (() => { const u = extra.find((x) => x.id === id); return u ? { userId: u.id, name: u.name, image: u.image ?? null, designation: u.designation ?? null, department: u.department?.name ?? null, departmentId: null, degreeId: null, dpc: false, pc: false } : null; })();
  const holders = (stage: Stage, u: Placed) => holdersOf(list, stage, u).map((a) => ({ userId: a.userId, name: a.name }));
  return {
    season: season ? { name: season.name } : null,
    /** Placement → DPC & PC reviewers → Edit: may add, change and remove reviewers. */
    canEdit: canManage(ctx),
    reviewers: list.map((a) => {
      const p = person(a.userId);
      return {
        id: a.id,
        userId: a.userId,
        name: a.name,
        image: p?.image ?? null,
        designation: p?.designation ?? null,
        department: p?.department ?? null,
        stage: a.stage,
        scopes: a.scopes,
        /** Still holds the step's permission (a role change can take it away). */
        active: !!p && (a.stage === 'DPC' ? p.dpc : p.pc),
        /** Season students this person handles (where their assignment is the most specific). */
        students: classes.filter((c) => holdersOf(list, a.stage, c).some((h) => h.id === a.id)).reduce((n, c) => n + c.students, 0),
      };
    }),
    candidates: people,
    classes: classes.map((c) => ({ ...c, dpc: holders('DPC', c), pc: holders('PC', c) })),
  };
}

export const saveInput = z.object({
  userIds: z.array(z.string().trim().min(1)).min(1, 'Choose at least one person').max(50, 'Choose up to 50 people at a time'),
  stage: z.enum(STAGES),
  scopes: z.array(coverSchema).min(1, 'Choose at least one department, batch or section').max(500),
  /** Add the classes to what each person already covers (Add reviewers), or replace it (Change what they cover). */
  merge: z.boolean().default(false),
});

/** Add one or more reviewers for a step, or change what one covers. All or nothing: a refusal saves nobody. */
export async function save(ctx: Ctx, input: z.infer<typeof saveInput>) {
  if (!canManage(ctx)) throw errors.forbidden('Changing DPC and PC reviewers needs Placement → DPC & PC reviewers → Edit');
  const people = await candidates(ctx.collegeId);
  const chosen = [...new Set(input.userIds)].map((id) => people.find((p) => p.userId === id));
  if (chosen.some((p) => !p)) throw errors.validation('Choose staff members from the list', [{ path: 'userIds', message: 'Someone chosen isn’t on the list any more — reload and try again' }]);
  const cannot = chosen.filter((p) => !(input.stage === 'DPC' ? p!.dpc : p!.pc));
  if (cannot.length) {
    throw errors.validation(`${cannot.map((p) => p!.name).join(', ')} can’t do ${STAGE_LABEL[input.stage]}`, [{ path: 'userIds', message: input.stage === 'DPC' ? 'Needs Placement → Participation → Approve (HOD, Placement Coordinator or Officer)' : 'Needs Placement → Registration → Approve (Placement Coordinator or Officer)' }]);
  }
  const whos = chosen as NonNullable<(typeof chosen)[number]>[];
  // Every cover must exist and hang together: a section within its department and batch, a batch of the department's degree.
  const [departments, batches, sections] = await Promise.all([
    prisma.department.findMany({ where: { collegeId: ctx.collegeId, id: { in: input.scopes.map((c) => c.departmentId) } }, select: { id: true, code: true, degreeId: true } }),
    prisma.batch.findMany({ where: { collegeId: ctx.collegeId, id: { in: input.scopes.flatMap((c) => (c.batchId ? [c.batchId] : [])) } }, select: { id: true, label: true, degreeId: true } }),
    prisma.section.findMany({ where: { collegeId: ctx.collegeId, id: { in: input.scopes.flatMap((c) => (c.sectionId ? [c.sectionId] : [])) } }, select: { id: true, name: true, departmentId: true, batchId: true } }),
  ]);
  const scopes: Cover[] = [];
  const seen = new Set<string>();
  for (const [i, c] of input.scopes.entries()) {
    const dept = departments.find((d) => d.id === c.departmentId);
    if (!dept) throw errors.validation('A department no longer exists — reload and try again', [{ path: `scopes.${i}`, message: 'Unknown department' }]);
    let cover: Cover = { departmentId: dept.id };
    if (c.sectionId) {
      const s = sections.find((x) => x.id === c.sectionId);
      if (!s || s.departmentId !== dept.id) throw errors.validation('A section doesn’t belong to its department — reload and try again', [{ path: `scopes.${i}`, message: 'Unknown section' }]);
      cover = { departmentId: dept.id, batchId: s.batchId, sectionId: s.id };
    } else if (c.batchId) {
      const b = batches.find((x) => x.id === c.batchId);
      if (!b || b.degreeId !== dept.degreeId) throw errors.validation(`That batch isn’t part of ${dept.code} — reload and try again`, [{ path: `scopes.${i}`, message: 'Unknown batch' }]);
      cover = { departmentId: dept.id, batchId: b.id };
    }
    const key = `${cover.departmentId}|${cover.batchId ?? ''}|${cover.sectionId ?? ''}`;
    if (!seen.has(key)) seen.add(key), scopes.push(cover);
  }

  const list = await assignmentsOf(ctx.collegeId);
  const keyOf = (c: Cover) => `${c.departmentId}|${c.batchId ?? ''}|${c.sectionId ?? ''}`;
  const changes = whos.map((who) => {
    const existing = list.find((a) => a.userId === who.userId && a.stage === input.stage);
    const merged = input.merge && existing ? [...existing.scopes, ...scopes.filter((c) => !existing.scopes.some((e) => keyOf(e) === keyOf(c)))] : scopes;
    return { who, existing, scopes: merged };
  });
  const next: Assignment[] = [
    ...list.filter((a) => !changes.some((c) => c.existing === a)),
    ...changes.map((c) => ({ id: c.existing?.id ?? `new-${c.who.userId}`, userId: c.who.userId, name: c.who.name, stage: input.stage, scopes: c.scopes })),
  ];
  // Check every class this change touches: the season's classes and every section the person now covers.
  const classes = await seasonClasses(ctx.collegeId);
  const coveredSections = await prisma.section.findMany({ where: { collegeId: ctx.collegeId, OR: scopes.map((c) => (c.sectionId ? { id: c.sectionId } : c.batchId ? { departmentId: c.departmentId, batchId: c.batchId } : { departmentId: c.departmentId })) }, select: { id: true, name: true, departmentId: true, batchId: true, department: { select: { code: true, name: true } }, batch: { select: { label: true } } } });
  const places: Array<Placed & { label: string }> = [
    ...classes.map((c) => ({ departmentId: c.departmentId, batchId: c.batchId, sectionId: c.sectionId, label: `${c.department}${c.section !== '—' ? `-${c.section}` : ''} (${c.batch})` })),
    ...coveredSections.map((s) => ({ departmentId: s.departmentId, batchId: s.batchId, sectionId: s.id, label: `${s.department.name}-${s.name} (${s.batch.label})` })),
  ];
  const clash = sameHolder(next, places, (u) => (u as Placed & { label: string }).label);
  if (clash) throw errors.conflict(clash);

  const rows = await prisma.$transaction(
    changes.map((c) => {
      const data = { scopes: c.scopes as unknown as Prisma.InputJsonValue, updatedById: ctx.userId };
      return c.existing
        ? prisma.placementReviewer.update({ where: { id: c.existing.id }, data })
        : prisma.placementReviewer.create({ data: { collegeId: ctx.collegeId, userId: c.who.userId, stage: input.stage, ...data, createdAt: clock.now() } });
    }),
  );
  for (const [i, c] of changes.entries()) {
    await audit(
      { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' },
      { action: c.existing ? 'placement.reviewer.update' : 'placement.reviewer.create', entityType: 'placement_reviewer', entityId: rows[i]!.id, summary: `${c.existing ? 'changed' : 'made'} ${c.who.name} ${STAGE_LABEL[input.stage]} reviewer for ${c.scopes.length} class${c.scopes.length === 1 ? '' : 'es'}`, before: c.existing ? { scopes: c.existing.scopes } : undefined, after: { scopes: c.scopes } },
    );
  }
  const added = changes.filter((c) => !c.existing).map((c) => c.who.userId);
  if (added.length) await notify({ collegeId: ctx.collegeId, userIds: added, moduleKey: 'placement', eventKey: 'placement.verify_needed', title: `You’re a ${input.stage} reviewer for placement registrations`, body: `${ctx.user.name} made you responsible for ${STAGE_LABEL[input.stage]}. Students waiting for you appear in Registrations.`, href: '/placement/registrations' });
  return overview(ctx);
}

export async function remove(ctx: Ctx, id: string) {
  if (!canManage(ctx)) throw errors.forbidden('Changing DPC and PC reviewers needs Placement → DPC & PC reviewers → Edit');
  const row = await prisma.placementReviewer.findFirst({ where: { id, collegeId: ctx.collegeId }, include: { user: { select: { name: true } } } });
  if (!row) throw errors.notFound('Reviewer');
  await prisma.placementReviewer.delete({ where: { id: row.id } });
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'placement.reviewer.delete', entityType: 'placement_reviewer', entityId: row.id, summary: `removed ${row.user.name} as ${STAGE_LABEL[row.stage as Stage] ?? row.stage} reviewer`, before: { scopes: row.scopes } });
  return overview(ctx);
}
