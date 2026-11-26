/**
 * Approval in steps: a hall that needs approval says who approves, in order — its in-charge, the booker's head of
 * department, or people chosen (Principal, Dean …). A request goes to step 1; once any one person of that step approves,
 * the next step's people get it; the last approval books it. Whoever's turn it is can turn it down (that ends it).
 *
 * The steps are worked out for the booker when they ask and kept on the booking: a step with nobody in it, or with the
 * booker in it (they'd approve themselves), is skipped. If every step is the booker's own, it's booked straight away;
 * if steps were skipped for want of anyone, the Hall Manager decides. A Hall Manager can approve any step.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';

export const STEP_KINDS = ['INCHARGE', 'HOD', 'PEOPLE'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export const MAX_STEPS = 4;
export const stepsInput = z
  .array(z.object({ kind: z.enum(STEP_KINDS), userIds: z.array(z.string().min(1)).max(20).default([]), roleId: z.string().min(1).max(40).nullable().optional() }))
  .max(MAX_STEPS, `Up to ${MAX_STEPS} steps`)
  .superRefine((steps, c) => {
    steps.forEach((s, i) => {
      if (s.kind === 'PEOPLE' && !s.userIds.length) c.addIssue({ code: 'custom', path: [i, 'userIds'], message: `Pick who approves at step ${i + 1}` });
      if (s.kind !== 'PEOPLE' && steps.findIndex((x) => x.kind === s.kind) !== i) c.addIssue({ code: 'custom', path: [i, 'kind'], message: `${KIND_LABEL[s.kind]} is already a step` });
    });
  });

const KIND_LABEL: Record<StepKind, string> = { INCHARGE: 'The hall’s in-charge', HOD: 'The booker’s head of department', PEOPLE: 'Chosen people' };

export type PlanState = 'WAITING' | 'APPROVED' | 'SKIPPED' | 'REJECTED';
/** One step of a booking's approval, as worked out when it was asked for — and how it went. */
export type PlanStep = {
  kind: StepKind | 'MANAGER' | 'BLOCK';
  label: string;
  userIds: string[];
  names: string[];
  state: PlanState;
  /** Why it was skipped. */
  why?: string | null;
  by?: string | null;
  byId?: string | null;
  at?: string | null;
  note?: string | null;
};
export type Plan = { steps: PlanStep[]; first: number | null };

const PERSON = { id: true, name: true, email: true, status: true, deletedAt: true, designation: true } as const;
const liveIds = async (collegeId: string, ids: string[]) =>
  ids.length ? prisma.user.findMany({ where: { collegeId, id: { in: ids }, deletedAt: null, status: { not: 'DISABLED' } }, select: PERSON, orderBy: { name: 'asc' } }) : [];

/** Replace a hall's steps (in the order given). */
export async function saveSteps(collegeId: string, hallId: string, steps: z.infer<typeof stepsInput>) {
  const ids = [...new Set(steps.flatMap((s) => (s.kind === 'PEOPLE' ? s.userIds : [])))];
  const people = ids.length ? await prisma.user.findMany({ where: { collegeId, id: { in: ids }, deletedAt: null }, select: { id: true, kind: true } }) : [];
  for (const id of ids) {
    const p = people.find((x) => x.id === id);
    if (!p) throw errors.validation('Someone chosen to approve isn’t here any more', [{ path: 'approvalSteps', message: 'Pick the people again' }]);
    if (p.kind === 'STUDENT') throw errors.validation('Students can’t approve hall bookings', [{ path: 'approvalSteps', message: 'Pick staff' }]);
  }
  const roleIds = [...new Set(steps.flatMap((s) => (s.kind === 'PEOPLE' && s.roleId ? [s.roleId] : [])))];
  if (roleIds.length && (await prisma.role.count({ where: { collegeId, id: { in: roleIds } } })) !== roleIds.length)
    throw errors.validation('A role picked for approval isn’t here any more', [{ path: 'approvalSteps', message: 'Pick the role again' }]);
  await prisma.$transaction([
    prisma.hallApprovalStep.deleteMany({ where: { hallId } }),
    prisma.hallApprovalStep.createMany({
      data: steps.map((s, i) => ({ collegeId, hallId, level: i + 1, kind: s.kind, userIds: s.kind === 'PEOPLE' ? [...new Set(s.userIds)] : [], roleId: s.kind === 'PEOPLE' ? s.roleId ?? null : null })),
    }),
  ]);
}

/** A hall's steps for its form and card: the kind, and the people chosen. */
export async function stepsView(collegeId: string, steps: Array<{ level: number; kind: string; userIds: string[]; roleId?: string | null }>) {
  const people = await prisma.user.findMany({
    where: { collegeId, id: { in: [...new Set(steps.flatMap((s) => s.userIds))] } },
    select: { id: true, name: true, designation: true, deletedAt: true, department: { select: { code: true } } },
  });
  const roleIds = [...new Set(steps.flatMap((s) => (s.roleId ? [s.roleId] : [])))];
  const roles = roleIds.length ? await prisma.role.findMany({ where: { collegeId, id: { in: roleIds } }, select: { id: true, name: true } }) : [];
  return [...steps]
    .sort((a, b) => a.level - b.level)
    .map((s) => ({
      kind: s.kind as StepKind,
      /** People picked from this role (Principal …), if they were. */
      role: roles.find((r) => r.id === s.roleId) ?? null,
      people: s.userIds
        .map((id) => people.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => !!p && !p.deletedAt)
        .map((p) => ({ id: p.id, name: p.name, designation: p.designation, department: p.department?.code ?? null })),
    }));
}

/** Those who approve hall bookings for the college (Hall Manager), else the College Admins. */
export async function managersOf(collegeId: string) {
  const roles = await prisma.role.findMany({ where: { collegeId, key: { not: 'college_admin' }, permissions: { some: { permission: { key: 'hall.approvals.approve' } } } }, select: { id: true } });
  const managers = roles.length
    ? await prisma.user.findMany({ where: { collegeId, deletedAt: null, status: { not: 'DISABLED' }, userRoles: { some: { roleId: { in: roles.map((r) => r.id) } } } }, select: PERSON })
    : [];
  if (managers.length) return managers;
  return prisma.user.findMany({ where: { collegeId, deletedAt: null, status: { not: 'DISABLED' }, userRoles: { some: { role: { key: 'college_admin' } } } }, select: PERSON });
}

/** Those who can book/approve a hall blocked by the academic calendar (permission hall.blocked.approve); College Admins always can. */
export async function blockApproversOf(collegeId: string) {
  const roles = await prisma.role.findMany({ where: { collegeId, key: { not: 'college_admin' }, permissions: { some: { permission: { key: 'hall.blocked.approve' } } } }, select: { id: true } });
  const holders = roles.length
    ? await prisma.user.findMany({ where: { collegeId, deletedAt: null, status: { not: 'DISABLED' }, userRoles: { some: { roleId: { in: roles.map((r) => r.id) } } } }, select: PERSON })
    : [];
  const admins = await prisma.user.findMany({ where: { collegeId, deletedAt: null, status: { not: 'DISABLED' }, userRoles: { some: { role: { key: 'college_admin' } } } }, select: PERSON });
  const by = new Map<string, (typeof admins)[number]>();
  for (const p of [...holders, ...admins]) by.set(p.id, p);
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** "Principal", "Dean · Principal" — what the chosen people are, else their names. */
const titleOf = (people: Array<{ name: string; designation: string | null }>) => {
  const titles = [...new Set(people.map((p) => p.designation?.trim()).filter((t): t is string => !!t))];
  return titles.length && titles.length <= 2 ? titles.join(' · ') : people.length === 1 ? people[0]!.name : 'Approvers';
};

/**
 * Work out a hall's steps for this booker. Null = the hall has no steps (one step: its in-charge, else the Hall Manager).
 * `first` null = nobody but the booker approves — booked straight away.
 */
export async function planFor(collegeId: string, hall: { id: string; team: Array<{ role: string; user: { id: string } }> }, booker: { id: string; departmentId: string | null }): Promise<Plan | null> {
  const rows = await prisma.hallApprovalStep.findMany({ where: { hallId: hall.id }, orderBy: { level: 'asc' } });
  if (!rows.length) return null;
  const dept = booker.departmentId ? await prisma.department.findUnique({ where: { id: booker.departmentId }, select: { code: true, hodId: true } }) : null;
  const steps: PlanStep[] = [];
  for (const r of rows) {
    const kind = r.kind as StepKind;
    const ids = kind === 'INCHARGE' ? hall.team.filter((m) => m.role === 'INCHARGE').map((m) => m.user.id) : kind === 'HOD' ? (dept?.hodId ? [dept.hodId] : []) : r.userIds;
    const people = await liveIds(collegeId, [...new Set(ids)]);
    const label = kind === 'INCHARGE' ? 'Hall in-charge' : kind === 'HOD' ? `HOD${dept ? ` · ${dept.code}` : ''}` : titleOf(people);
    const self = people.some((p) => p.id === booker.id);
    steps.push({
      kind,
      label,
      userIds: people.map((p) => p.id),
      names: people.map((p) => p.name),
      state: !people.length || self ? 'SKIPPED' : 'WAITING',
      why: !people.length
        ? kind === 'HOD'
          ? 'No head of department for the booker'
          : kind === 'INCHARGE'
            ? 'The hall has no in-charge'
            : 'Nobody to approve'
        : self
          ? 'The booker approves this step'
          : null,
    });
  }
  let first = steps.findIndex((s) => s.state === 'WAITING');
  // Steps skipped for want of anyone, and none left: the Hall Manager decides.
  if (first < 0 && steps.some((s) => s.state === 'SKIPPED' && !s.why?.startsWith('The booker'))) {
    const managers = (await managersOf(collegeId)).filter((p) => p.id !== booker.id);
    if (managers.length) {
      steps.push({ kind: 'MANAGER', label: 'Hall Manager', userIds: managers.map((p) => p.id), names: managers.map((p) => p.name), state: 'WAITING', why: null });
      first = steps.length - 1;
    }
  }
  return { steps, first: first < 0 ? null : first };
}

/** People to tell for a step. */
export const peopleOf = (collegeId: string, step: PlanStep) => liveIds(collegeId, step.userIds);

/**
 * Someone approved step `at`: mark it, skip later steps they're in too (they've said yes), and say which step is next
 * (null = that was the last — it's booked).
 */
export function approveStep(steps: PlanStep[], at: number, by: { id: string; name: string }, note: string | null, onBehalf: string | null) {
  const out = steps.map((s) => ({ ...s }));
  const now = new Date().toISOString();
  out[at] = { ...out[at]!, state: 'APPROVED', by: onBehalf ? `${by.name} (${onBehalf})` : by.name, byId: by.id, at: now, note };
  for (let i = at + 1; i < out.length; i++) if (out[i]!.state === 'WAITING' && out[i]!.userIds.includes(by.id)) out[i] = { ...out[i]!, state: 'SKIPPED', why: `Already approved by ${by.name}` };
  const next = out.findIndex((s, i) => i > at && s.state === 'WAITING');
  return { steps: out, next: next < 0 ? null : next };
}

export function rejectStep(steps: PlanStep[], at: number, by: { id: string; name: string }, note: string | null, onBehalf: string | null) {
  const out = steps.map((s) => ({ ...s }));
  out[at] = { ...out[at]!, state: 'REJECTED', by: onBehalf ? `${by.name} (${onBehalf})` : by.name, byId: by.id, at: new Date().toISOString(), note };
  return out;
}

export const planOf = (json: unknown): PlanStep[] | null => (Array.isArray(json) ? (json as PlanStep[]) : null);
