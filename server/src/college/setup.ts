import { prisma } from '../db/prisma.js';
import { registry } from '../core/modules/registry.js';
import type { ReadinessCheck } from '../core/modules/types.js';
import { enabledModules } from '../core/permissions/access.js';
import { COLLEGE_ADMIN } from '../core/permissions/engine.js';
import { GLOSSARY, PRESETS } from '../core/terminology/terms.js';
import { clock } from '../lib/clock.js';

export type SetupStep = {
  n: number;
  key: string;
  title: string;
  detail: string;
  done: boolean;
  progress?: number; // 0..1 for partial steps
  href?: string;
  action?: string;
  blockedBy?: string;
  /** For a step not done: what is still missing ("1,752 / 2,500 · needs 2,250", "Not set up: LMS"). */
  left?: string;
};
/** A switched-on module's own setup: configured (step 6) and opened (step 7), with what each holds. */
export type ModuleSetup = { key: string; name: string; configured: boolean; opened: boolean; configureHref: string; openLabel?: string; configureDetail?: string; openDetail?: string };

const fmtInt = (n: number) => n.toLocaleString('en-IN');

/** Compute the 8 setup steps from real data and refresh the platform rollup. */
export async function computeSetup(collegeId: string) {
  const [college, enabled, degrees, departments, sections, batches, courses, publishedTerms, studentCount, facultyCount, invitedCount, roles, nonAdminAssignments] = await Promise.all([
    prisma.college.findUniqueOrThrow({ where: { id: collegeId } }),
    enabledModules(collegeId),
    prisma.degree.count({ where: { collegeId } }),
    prisma.department.count({ where: { collegeId } }),
    prisma.section.count({ where: { collegeId } }),
    prisma.batch.count({ where: { collegeId, status: 'ACTIVE' } }),
    prisma.course.count({ where: { collegeId } }),
    prisma.terminology.findMany({ where: { collegeId, publishedAt: { not: null } }, select: { key: true, singular: true, plural: true } }),
    prisma.user.count({ where: { collegeId, kind: 'STUDENT', deletedAt: null } }),
    prisma.user.count({ where: { collegeId, kind: 'FACULTY', deletedAt: null } }),
    prisma.user.count({ where: { collegeId, status: 'INVITED', deletedAt: null } }),
    prisma.role.findMany({ where: { collegeId }, select: { key: true, isSystem: true, name: true, _count: { select: { userRoles: true } } } }),
    prisma.userRole.count({ where: { collegeId, role: { key: { notIn: [COLLEGE_ADMIN, 'student'] } } } }),
  ]);

  // Module-owned setup (configure + open)
  const moduleStates: ModuleSetup[] = [];
  for (const key of enabled) {
    const m = registry.get(key);
    if (!m) continue;
    const st = m.hooks?.setupState ? await m.hooks.setupState(collegeId) : { configured: true, opened: true, configureHref: `/m/${key}` };
    moduleStates.push({ key, name: m.name, ...st });
  }

  const def = PRESETS[college.terminologyPreset]?.terms ?? PRESETS.default!.terms;
  const changed = publishedTerms.filter((t) => GLOSSARY.some((g) => g.key === t.key) && def[t.key] && def[t.key]!.singular !== t.singular);
  const presetName = PRESETS[college.terminologyPreset]?.name ?? 'Kalvi default';
  const termDetail =
    publishedTerms.length === 0
      ? 'Use the words your college already uses'
      : changed.length === 0
        ? `${presetName} labels`
        : `${presetName === 'Kalvi default' ? 'Default' : presetName} labels, with ${changed
            .slice(0, 2)
            .map((t) => `${GLOSSARY.find((g) => g.key === t.key)?.system} renamed to ${t.singular}`)
            .join(' and ')}${changed.length > 2 ? ` +${changed.length - 2}` : ''}`;

  const po = roles.find((r) => r.key === 'placement_officer');
  const placementOn = enabled.includes('placement');
  const rolesDone = nonAdminAssignments > 0 && (!placementOn || (po?._count.userRoles ?? 0) > 0);
  const peopleProgress = college.studentsLicensed > 0 ? Math.min(1, studentCount / college.studentsLicensed) : studentCount > 0 ? 1 : 0;
  const configured = moduleStates.every((m) => m.configured);
  const opened = moduleStates.every((m) => m.opened);
  const placement = moduleStates.find((m) => m.key === 'placement');
  // A university awards its own degrees, so it has no affiliating university (the console leaves it blank) — its
  // profile is complete without one. The kind lives in the college's `draft` JSON (platform/onboarding.ts).
  const university = (college.draft as { institution?: unknown } | null)?.institution === 'UNIVERSITY';
  const affiliationOk = !!college.affiliation || university;

  const steps: SetupStep[] = [
    {
      n: 1,
      key: 'profile',
      title: 'College profile',
      detail: affiliationOk ? `${college.affiliation ?? 'University'} · AY ${college.academicYear} · ${college.city ?? ''}` : 'Logo, affiliation, academic calendar, working week',
      done: !!(affiliationOk && college.city && college.academicYear),
      href: '/setup?profile=1',
    },
    {
      n: 2,
      key: 'structure',
      title: 'Academic structure',
      detail: degrees ? `${fmtInt(degrees)} degrees · ${fmtInt(departments)} departments · ${fmtInt(sections)} sections · ${fmtInt(batches)} batches · ${fmtInt(courses)} courses` : 'Degrees, departments, sections and batches',
      done: degrees > 0 && departments > 0 && sections > 0 && batches > 0,
      href: '/structure',
    },
    { n: 3, key: 'terminology', title: 'Terminology', detail: termDetail, done: publishedTerms.length > 0, href: '/terminology' },
    {
      n: 4,
      key: 'roles',
      title: 'Roles & access',
      detail: `${roles.length} roles${placementOn ? (po?._count.userRoles ? ' · Placement Officer assigned' : ' · assign a Placement Officer') : ''}`,
      done: rolesDone,
      href: '/roles',
    },
    {
      n: 5,
      key: 'people',
      title: 'People',
      // Done once students and faculty are in. The licence is how many students the college may add, not a target —
      // so the count of the licence shows beside the tick ("1,752 / 2,500 students · 32 faculty").
      detail: studentCount > 0 && facultyCount > 0 ? `${college.studentsLicensed > 0 ? `${fmtInt(studentCount)} / ${fmtInt(college.studentsLicensed)}` : fmtInt(studentCount)} students · ${fmtInt(facultyCount)} faculty` : 'Students and faculty, one account each. Module participation is decided separately.',
      done: studentCount > 0 && facultyCount > 0,
      progress: peopleProgress,
      href: '/people',
    },
    {
      n: 6,
      key: 'modules',
      title: 'Module configuration',
      detail: moduleStates.length ? `Who takes part in ${moduleStates.map((m) => m.name).join(' and ')} by default, and when` : 'Enable a module to configure it',
      done: moduleStates.length > 0 && configured,
      href: moduleStates.find((m) => !m.configured)?.configureHref ?? placement?.configureHref,
      action: 'Start',
    },
    {
      n: 7,
      key: 'open',
      title: 'Open modules',
      // Every module that's on, not only Placement: what each opened holds, else the modules still to open.
      detail: opened && moduleStates.length ? moduleStates.map((m) => `${m.name}: ${m.openDetail ?? 'open'}`).join(' · ') : moduleStates.length ? `Open ${moduleStates.filter((m) => !m.opened).map((m) => m.name).join(', ')} for people` : 'Turn modules on for people',
      done: moduleStates.length > 0 && opened,
      // The first module still to open — or Placement's opt-in when all are.
      href: moduleStates.find((m) => !m.opened)?.configureHref ?? placement?.configureHref,
      blockedBy: configured ? undefined : 'After step 6',
    },
    {
      n: 8,
      key: 'live',
      title: 'Go live',
      detail: college.stage === 'LIVE' && college.liveAt ? `Live since ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(college.liveAt)}` : 'Announce Kalvi to everyone — Home, emails and the mobile app switch on',
      done: college.stage === 'LIVE',
      action: 'Go live',
    },
  ];
  const done = steps.filter((s) => s.done).length;

  // What each unfinished step is still missing.
  const missing = (parts: Array<[boolean, string]>) => parts.filter(([ok]) => !ok).map(([, what]) => what).join(', ');
  const names = (ms: ModuleSetup[]) => ms.map((m) => m.name).join(', ');
  const left: Record<string, string> = {
    profile: `Missing: ${missing([[affiliationOk, 'affiliation'], [!!college.city, 'city'], [!!college.academicYear, 'academic year']])}`,
    structure: `Missing: ${missing([[degrees > 0, 'degrees'], [departments > 0, 'departments'], [sections > 0, 'sections'], [batches > 0, 'active batches']])}`,
    terminology: 'Labels not published',
    roles: nonAdminAssignments > 0 ? 'Assign a Placement Officer' : 'No roles given yet',
    people: `No ${[studentCount > 0 ? null : 'students', facultyCount > 0 ? null : 'faculty'].filter(Boolean).join(' or ')} yet`,
    modules: moduleStates.length ? `Not set up: ${names(moduleStates.filter((m) => !m.configured))}` : 'No module switched on',
    open: moduleStates.length ? `Not opened: ${names(moduleStates.filter((m) => !m.opened))}` : 'No module switched on',
    live: 'Go live not pressed',
  };
  // Go live waits for steps 1–7 (what makes a college Ready); until then its button says which step it waits for.
  const waiting = steps.slice(0, 7).filter((st) => !st.done);
  if (waiting.length) left.live = `Waits for: ${waiting.map((st) => st.title).join(', ')}`;
  for (const st of steps) {
    if (st.done) continue;
    if (left[st.key]) st.left = left[st.key];
    if (st.key === 'live' && waiting.length) st.blockedBy = `After step ${waiting[0]!.n}`;
  }

  // Rollups the platform console reads.
  const readyForLive = steps.slice(0, 7).every((s) => s.done);
  const nextStage = college.stage === 'SETTING_UP' && readyForLive ? 'READY' : college.stage === 'READY' && !readyForLive ? 'SETTING_UP' : college.stage;
  if (college.setupDone !== done || nextStage !== college.stage || college.enrolledStudents !== studentCount) {
    await prisma.college.update({
      where: { id: collegeId },
      data: { setupDone: done, enrolledStudents: studentCount, ...(nextStage !== college.stage ? { stage: nextStage, stageChangedAt: clock.now() } : {}) },
    });
  }

  return {
    college: { name: college.name, shortName: college.shortName, stage: nextStage, accountOwner: college.accountOwner },
    steps,
    done,
    total: steps.length,
    phases: [
      { key: 'shape', title: 'Shape the institution', steps: [1, 2, 3] },
      { key: 'people', title: 'Bring people in', steps: [4, 5] },
      { key: 'live', title: 'Go live', steps: [6, 7, 8] },
    ],
    people: { students: studentCount, studentsLicensed: college.studentsLicensed, faculty: facultyCount, invitesPending: invitedCount },
    enabled,
    modules: moduleStates,
  };
}

/**
 * One module's setup as a checklist: its own readiness checks (a module without them gets "Set up"), then "Opened".
 * A check's note is what it holds ("24", "Ms. Priya") or, when not done, what to do ("Assign in roles").
 */
export function moduleChecklist(m: ModuleSetup, readiness?: ReadinessCheck[]) {
  const checks = [
    ...(readiness?.length ? readiness.map((ch) => ({ label: ch.label, ok: ch.ok, note: ch.value && ch.value !== 'Ready' ? ch.value : null })) : [{ label: 'Set up', ok: m.configured, note: m.configureDetail ?? null }]),
    { label: 'Opened', ok: m.opened, note: m.openDetail ?? null },
  ];
  return { key: m.key, name: m.name, done: m.configured && m.opened, checks };
}

/** Readiness lists from each enabled module. */
export async function moduleReadiness(collegeId: string) {
  const enabled = await enabledModules(collegeId);
  const out = [];
  for (const key of enabled) {
    const m = registry.get(key);
    if (!m?.hooks?.readiness) continue;
    const checks = await m.hooks.readiness(collegeId);
    out.push({ key, name: m.name, color: m.color, icon: m.icon, checks, ok: checks.filter((c) => c.ok).length, total: checks.length });
  }
  return out;
}
