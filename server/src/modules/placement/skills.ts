/**
 * Placement → Skill gap. Demand: the skills drives need — each drive's own "Skills needed", else its job roles' skill
 * sets (Skills by job role). Supply: what students list on their placement registration — skills, tools, soft skills,
 * their projects' technologies and courses / certifications — matched by key ("JS" = JavaScript, lib/skills.ts).
 * The page works out the gaps (by skill, department, student and drive) and which skills went with being selected.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { userScopeWhere } from '../../core/permissions/scope.js';
import { audit } from '../../core/audit.js';
import { skillKey, studentSkillSources } from '../../lib/skills.js';
import { options as fieldOptions, rememberOption } from '../../college/fields.js';
import { driveStatus, shapeDrive } from './drives.js';
import type { Ctx } from './hub.js';
import { reportsOptions } from './reports.js';
import { driveRoles, finalOutcome, roundsOf } from './workspace.js';
import { codingSkills } from './coding.js';

const actor = (ctx: Ctx) => ({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' as const });
const idList = z.preprocess((v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []), z.array(z.string().trim().min(1).max(40)).max(60));
export const analysisInput = z.object({ batchIds: idList });
const skillList = z
  .array(z.string().trim().min(1).max(60))
  .max(40, 'Up to 40 skills')
  .transform((a) => a.filter((x, i) => a.findIndex((y) => skillKey(y) === skillKey(x)) === i));
export const roleSkillsInput = z.object({ role: z.string().trim().min(1).max(80), skills: skillList });
export { skillList };

/** Every job role (the Job roles list, roles drives use, roles with a skill set) with its skills and how many drives use it. */
async function rolesWithSkills(collegeId: string) {
  const [listed, sets, drives] = await Promise.all([
    fieldOptions(collegeId, 'job_role'),
    prisma.placementRoleSkills.findMany({ where: { collegeId } }),
    prisma.placementDrive.findMany({ where: { collegeId }, select: { roles: true, role: true } }),
  ]);
  const uses = new Map<string, number>();
  for (const d of drives) for (const r of driveRoles(d)) uses.set(r.toLowerCase(), (uses.get(r.toLowerCase()) ?? 0) + 1);
  const names = new Map<string, string>();
  for (const r of [...listed.items, ...sets.map((s) => s.role), ...drives.flatMap((d) => driveRoles(d))]) if (!names.has(r.toLowerCase())) names.set(r.toLowerCase(), r);
  return [...names.values()]
    .sort((a, b) => a.localeCompare(b))
    .map((role) => ({ role, skills: sets.find((s) => s.role.toLowerCase() === role.toLowerCase())?.skills ?? [], drives: uses.get(role.toLowerCase()) ?? 0 }));
}

/** Job roles with their skill sets (the drive form fills "Skills needed" from these). */
export async function roleSkills(ctx: Ctx) {
  return { items: await rolesWithSkills(ctx.collegeId) };
}

/** Set a job role's skills. New skill names join Settings → Dynamic fields → Skills. */
export async function setRoleSkills(ctx: Ctx, v: z.infer<typeof roleSkillsInput>) {
  const hit = await prisma.placementRoleSkills.findFirst({ where: { collegeId: ctx.collegeId, role: { equals: v.role, mode: 'insensitive' } } });
  if (hit) await prisma.placementRoleSkills.update({ where: { id: hit.id }, data: { skills: v.skills, updatedById: ctx.userId } });
  else await prisma.placementRoleSkills.create({ data: { collegeId: ctx.collegeId, role: v.role, skills: v.skills, updatedById: ctx.userId } });
  for (const s of v.skills) await rememberOption(ctx.collegeId, 'skill', s, actor(ctx));
  await audit(actor(ctx), { action: 'update', entityType: 'placement_role_skills', entityId: hit?.id ?? v.role, summary: `set the skills of ${v.role}: ${v.skills.join(', ') || 'none'}` });
  return roleSkills(ctx);
}

/**
 * The Skill gap page's data: students of the chosen batches (default: every batch with placement data) in the viewer's
 * scope, with what they know (and where it comes from) and how their drives went; every drive with the skills it needs;
 * the job roles' skill sets and the college's skills list.
 */
export async function analysis(ctx: Ctx, q: z.infer<typeof analysisInput>) {
  const scope = userScopeWhere(ctx, 'placement.reports.view');
  const batchIds = q.batchIds.length ? q.batchIds : (await reportsOptions(ctx)).batches.map((b) => b.id);
  const [vocab, roles, driveRows, users] = await Promise.all([
    fieldOptions(ctx.collegeId, 'skill'),
    rolesWithSkills(ctx.collegeId),
    prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId }, orderBy: { driveDate: 'desc' } }),
    prisma.user.findMany({
      where: { AND: [{ collegeId: ctx.collegeId, kind: 'STUDENT', deletedAt: null, batchId: { in: batchIds } }, scope] },
      select: {
        id: true,
        name: true,
        rollNumber: true,
        degree: { select: { id: true, shortName: true } },
        department: { select: { id: true, code: true, name: true } },
        section: { select: { id: true, name: true } },
        batch: { select: { id: true, label: true } },
      },
      orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
    }),
  ]);
  // The skills list, by key — and whole-word patterns to spot them in course / certification names.
  const labelOf = new Map(vocab.items.map((l) => [skillKey(l), l]));
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = vocab.items.map((l) => ({ key: skillKey(l), re: new RegExp(`(^|[^a-z0-9+#])${esc(l.toLowerCase())}($|[^a-z0-9+#])`) }));
  const named = (s: string) => ({ key: skillKey(s), label: labelOf.get(skillKey(s)) ?? s.trim() });
  const roleSet = new Map(roles.map((r) => [r.role.toLowerCase(), r.skills]));

  const parts = await prisma.placementParticipation.findMany({
    where: { collegeId: ctx.collegeId, userId: { in: users.map((u) => u.id) } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, userId: true, registration: { select: { profile: true, confirmedAt: true, reviewStatus: true } } },
  });
  // A student's latest season is the one that counts.
  const partOf = new Map<string, (typeof parts)[number]>();
  for (const p of parts) if (!partOf.has(p.userId)) partOf.set(p.userId, p);
  const cands = await prisma.placementDriveCandidate.findMany({ where: { participationId: { in: [...partOf.values()].map((p) => p.id) } } });
  const roundsBy = new Map(driveRows.map((d) => [d.id, roundsOf(d)]));
  // What their coding profiles show (languages of accepted solutions, HackerRank tracks, DSA).
  const coded = await codingSkills(ctx.collegeId, users.map((u) => u.id));

  return {
    canEdit: ctx.access.perms.has('placement.drives.edit'),
    vocabulary: vocab.items.map((l) => ({ key: skillKey(l), label: l })),
    roles: roles.map((r) => ({ ...r, skills: r.skills.map(named) })),
    drives: driveRows.map((d) => {
      const own = d.skills;
      const fromRoles = [...new Set(driveRoles(d).flatMap((r) => roleSet.get(r.toLowerCase()) ?? []))];
      const s = shapeDrive(d);
      return {
        id: d.id,
        code: s.code,
        company: d.company,
        roles: s.roles,
        type: d.driveType,
        status: driveStatus(d),
        date: s.heldFrom,
        when: s.duration,
        targetCount: d.targetCount,
        // Its own "Skills needed", else its job roles' skill sets.
        skills: (own.length ? own : fromRoles).map(named).filter((x, i, a) => a.findIndex((y) => y.key === x.key) === i),
        fromRoles: !own.length && fromRoles.length > 0,
      };
    }),
    students: users.map((u) => {
      const p = partOf.get(u.id);
      const reg = p?.registration;
      const src = studentSkillSources(reg?.profile);
      const have = new Map<string, { key: string; label: string; from: Set<string> }>();
      const add = (name: string, from: string) => {
        const n = named(name);
        if (!n.key) return;
        const cur = have.get(n.key) ?? { ...n, from: new Set<string>() };
        cur.from.add(from);
        have.set(n.key, cur);
      };
      src.skills.forEach((x) => add(x, 'skill'));
      src.projects.forEach((x) => add(x, 'project'));
      for (const c of src.certifications) for (const pt of patterns) if (pt.re.test(c.toLowerCase())) add(labelOf.get(pt.key)!, 'certification');
      for (const s of coded.get(u.id) ?? []) add(s, 'coding');
      return {
        userId: u.id,
        name: u.name,
        roll: u.rollNumber ?? '',
        batchId: u.batch?.id ?? '',
        batch: u.batch?.label ?? '—',
        degreeId: u.degree?.id ?? '',
        degree: u.degree?.shortName ?? '—',
        departmentId: u.department?.id ?? '',
        department: u.department?.name ?? '—',
        departmentName: u.department?.name ?? '',
        sectionId: u.section?.id ?? '',
        section: u.section?.name ?? '—',
        registered: !!reg,
        submitted: !!reg?.confirmedAt,
        skills: [...have.values()].map((x) => ({ key: x.key, label: x.label, from: [...x.from] })).sort((a, b) => a.label.localeCompare(b.label)),
        drives: cands
          .filter((c) => c.userId === u.id && roundsBy.has(c.driveId))
          .map((c) => {
            const attended = c.response === 'ACCEPTED' && c.staffStatus === 'APPROVED' && !c.flagged;
            return { driveId: c.driveId, eligible: c.eligibility === 'ELIGIBLE', attended, outcome: attended ? finalOutcome(roundsBy.get(c.driveId)!, c) : null };
          }),
      };
    }),
  };
}
