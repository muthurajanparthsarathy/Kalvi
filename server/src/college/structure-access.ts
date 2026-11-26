/**
 * Who may see and change which part of the academic structure.
 *
 * A place in the structure is a Node — the most specific id set names it (section ⊂ batch ⊂ department ⊂ degree).
 * A person reaches the structure one of two ways:
 *  - places set on the person (People → Permissions → Academic structure → Where: "B.E. › ECE › 2024–2028 · Edit") —
 *    then ONLY those places: View only = see them, Edit = also change them (their role's reach doesn't apply);
 *  - otherwise their `core.structure.*` permissions with their role's data scope (College = everything; Degree /
 *    Department / Section = their anchors — own department, departments they head, sections they advise …).
 * A place covers everything under it; the levels above it are visible only as the path to it.
 *
 * What each level may change (the routes ask for the level a change needs):
 *  - College: degrees (add / edit / remove), import, history.
 *  - Degree: its departments, batches, whole-batch semester dates.
 *  - Department: its batches (add / remove for this department), courses.
 *  - Batch (in a department): its sections (add / rename / remove), the department's semester dates for that batch.
 *  - Section: enrollment into and out of it.
 */
import type { Request } from 'express';
import { prisma } from '../db/prisma.js';
import type { Access } from '../core/permissions/access.js';
import { errors } from '../lib/errors.js';
import { tenant } from '../middleware/guards.js';

export type StructAction = 'view' | 'create' | 'edit' | 'delete';
const ACTIONS: StructAction[] = ['view', 'create', 'edit', 'delete'];

export type Node = { degreeId: string; departmentId?: string | null; batchId?: string | null; sectionId?: string | null };
export type Area = { degreeId: string; departmentId: string | null; batchId: string | null; sectionId: string | null; grantId?: string; manage?: boolean };
export type StructureAccess = { all: Record<StructAction, boolean>; areas: Record<StructAction, Area[]> };

/** The node is the area itself or inside it. */
export const covers = (a: Area, n: Node) =>
  a.degreeId === n.degreeId && (!a.departmentId || a.departmentId === n.departmentId) && (!a.batchId || a.batchId === n.batchId) && (!a.sectionId || a.sectionId === n.sectionId);
/** The node is on the way to the area (an ancestor) — shown as the path, nothing more. */
export const touches = (a: Area, n: Node) =>
  a.degreeId === n.degreeId && (!n.departmentId || n.departmentId === a.departmentId) && (!n.batchId || n.batchId === a.batchId) && (!n.sectionId || n.sectionId === a.sectionId);

type Who = { id: string; departmentId: string | null; sectionId: string | null };
const cache = new WeakMap<Access, Promise<StructureAccess>>();

/** Resolved once per request (per Access object). */
export function structureAccess(collegeId: string, access: Access, who: Who): Promise<StructureAccess> {
  let p = cache.get(access);
  if (!p) {
    p = compute(collegeId, access, who);
    cache.set(access, p);
  }
  return p;
}

async function compute(collegeId: string, access: Access, who: Who): Promise<StructureAccess> {
  const anchors = access.anchors;
  const deptIds = [...new Set([...anchors.departmentIds, ...(who.departmentId ? [who.departmentId] : [])])];
  const secIds = [...new Set([...anchors.sectionIds, ...(who.sectionId ? [who.sectionId] : [])])];
  const [depts, secs] = await Promise.all([
    deptIds.length ? prisma.department.findMany({ where: { collegeId, id: { in: deptIds } }, select: { id: true, degreeId: true } }) : [],
    secIds.length ? prisma.section.findMany({ where: { collegeId, id: { in: secIds } }, select: { id: true, departmentId: true, batchId: true, department: { select: { degreeId: true } } } }) : [],
  ]);
  // A department with no degree (non-teaching staff's) is no area of the structure.
  const deptArea = (id: string): Area[] => depts.flatMap((d) => (d.id === id && d.degreeId ? [{ degreeId: d.degreeId, departmentId: d.id, batchId: null, sectionId: null }] : []));
  const secArea = (id: string): Area[] => secs.flatMap((s) => (s.id === id && s.department.degreeId ? [{ degreeId: s.department.degreeId, departmentId: s.departmentId, batchId: s.batchId, sectionId: s.id }] : []));

  const all = { view: false, create: false, edit: false, delete: false };
  const areas: StructureAccess['areas'] = { view: [], create: [], edit: [], delete: [] };
  // College Admin always reaches everything.
  if (access.isCollegeAdmin) return { all: { view: true, create: true, edit: true, delete: true }, areas };
  const places = access.areas;
  for (const action of ACTIONS) {
    const key = `core.structure.${action}`;
    const scope = access.perms.get(key);
    // Places set on the person: only there — every place to see, the Edit ones to change.
    if (places.length) {
      areas[action].push(...places.filter((g) => action === 'view' || g.manage).map((g) => ({ degreeId: g.degreeId, departmentId: g.departmentId, batchId: g.batchId, sectionId: g.sectionId, grantId: g.id, manage: g.manage })));
      continue;
    }
    if (scope && !access.areaOnly.has(key)) {
      if (scope === 'COLLEGE') all[action] = true;
      else if (scope === 'DEGREE') areas[action].push(...anchors.degreeIds.map((d) => ({ degreeId: d, departmentId: null, batchId: null, sectionId: null })));
      else if (scope === 'DEPARTMENT') areas[action].push(...anchors.departmentIds.flatMap(deptArea));
      else if (scope === 'SECTION') areas[action].push(...anchors.sectionIds.flatMap(secArea));
      // Own: see your own section (or department); change nothing.
      else if (action === 'view') areas.view.push(...(who.sectionId ? secArea(who.sectionId) : who.departmentId ? deptArea(who.departmentId) : []));
    }
  }
  return { all, areas };
}

export const canAt = (sa: StructureAccess, action: StructAction, node: Node) => sa.all[action] || sa.areas[action].some((a) => covers(a, node));
export const seesNode = (sa: StructureAccess, node: Node) => sa.all.view || sa.areas.view.some((a) => covers(a, node) || touches(a, node));

const OUTSIDE = 'That’s outside the part of the academic structure you manage';

/** Where a record sits in the structure. */
export async function nodeOf(collegeId: string, ref: { degreeId?: string; departmentId?: string; batchId?: string; sectionId?: string }): Promise<Node> {
  if (ref.sectionId) {
    const s = await prisma.section.findFirst({ where: { id: ref.sectionId, collegeId }, select: { departmentId: true, batchId: true, department: { select: { degreeId: true } } } });
    if (!s?.department.degreeId) throw errors.notFound('Section');
    return { degreeId: s.department.degreeId, departmentId: s.departmentId, batchId: s.batchId, sectionId: ref.sectionId };
  }
  if (ref.departmentId) {
    const d = await prisma.department.findFirst({ where: { id: ref.departmentId, collegeId }, select: { degreeId: true } });
    if (!d) throw errors.notFound('Department');
    // No degree (non-teaching staff's department): in no degree's area — only access to the whole structure reaches it.
    return { degreeId: d.degreeId ?? '', departmentId: ref.departmentId, batchId: ref.batchId ?? null };
  }
  if (ref.batchId) {
    const b = await prisma.batch.findFirst({ where: { id: ref.batchId, collegeId }, select: { degreeId: true } });
    if (!b) throw errors.notFound('Batch');
    return { degreeId: b.degreeId, batchId: ref.batchId };
  }
  if (ref.degreeId) return { degreeId: ref.degreeId };
  throw errors.badRequest('Nothing to check');
}

// ── Route helpers ──

/** The signed-in person's reach. */
export function accessOf(req: Request) {
  const ctx = tenant(req);
  return structureAccess(ctx.collegeId, ctx.access, ctx.user);
}

/** The change needs this level: the node must sit inside one of the person's areas (or they reach everything). */
export async function need(req: Request, action: StructAction, node: Node, message = OUTSIDE) {
  if (!canAt(await accessOf(req), action, node)) throw errors.forbidden(message);
}

/** Only for college-wide access (degrees, import, the college's history). */
export async function needCollege(req: Request, action: StructAction, message: string) {
  if (!(await accessOf(req)).all[action]) throw errors.forbidden(message);
}

/** Viewing this place (or something inside it). */
export async function needSight(req: Request, node: Node) {
  if (!seesNode(await accessOf(req), node)) throw errors.forbidden(OUTSIDE);
}
