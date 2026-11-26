/**
 * Colleges by stage, opened large on the platform Overview: every college under its stage (Draft · Onboarding · Live ·
 * Suspended) with what matters at that stage. Onboarding colleges are recounted now — their exact step (invited,
 * invite expired, setting up, ready to go live), the 8 setup steps from their real data (which also refreshes the
 * saved setup count and the Setting up ⇄ Ready stage, as opening a college's Setup tab does), the next step and
 * whose move it is. Information only.
 */
import { computeSetup } from '../college/setup.js';
import { registry } from '../core/modules/registry.js';
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { loadColleges } from './service.js';
import { lastSignIns } from './signIns.js';

type Setup = Awaited<ReturnType<typeof computeSetup>>;
export type StageGroup = 'draft' | 'onboarding' | 'live' | 'suspended';

const groupOf = (stage: string): StageGroup => (stage === 'DRAFT' ? 'draft' : stage === 'LIVE' ? 'live' : stage === 'SUSPENDED' ? 'suspended' : 'onboarding');
/** What has to happen next, and whose move it is. */
function nextStep(stage: string, setup: Setup | null) {
  if (stage === 'DRAFT') return { title: 'Finish the draft and activate', who: 'Kalvi team', detail: null };
  if (stage === 'INVITE_EXPIRED') return { title: 'Resend the admin invite', who: 'Kalvi team', detail: null };
  if (stage === 'INVITED') return { title: 'First sign-in', who: 'College Admin', detail: null };
  if (stage !== 'SETTING_UP' && stage !== 'READY') return null;
  const step = setup?.steps.find((st) => !st.done);
  if (!step) return null;
  // What the step is still missing (setup.ts `left`), e.g. "No faculty yet", "Not opened: LMS".
  return { title: step.title, who: 'College Admin', detail: step.left ?? null };
}

export async function stageColleges() {
  const now = clock.now();
  const all = await loadColleges();
  // One college at a time — computeSetup asks a dozen questions of the (shared) database each time.
  const setups = new Map<string, Setup>();
  for (const c of all) {
    if (groupOf(c.stage) !== 'onboarding') continue;
    const st = await computeSetup(c.id).catch(() => null);
    if (st) setups.set(c.id, st);
  }
  const ids = all.map((c) => c.id);
  const adminIds = all.map((c) => c.admin?.id).filter((x): x is string => !!x);
  // Last sign-ins from the sign-in log (platform/signIns.ts), as the dashboard and a college's page read them.
  const [students, lastSignIn] = await Promise.all([
    prisma.user.groupBy({ by: ['collegeId'], where: { collegeId: { in: ids }, kind: 'STUDENT', deletedAt: null }, _count: { _all: true } }),
    lastSignIns(adminIds),
  ]);
  const studentsOf = new Map(students.map((r) => [r.collegeId, r._count._all]));
  const nameOf = (key: string) => registry.get(key)?.name ?? key;

  return {
    colleges: all
      .map((c) => {
        const setup = setups.get(c.id) ?? null;
        // The recount may have moved a college between Setting up and Ready.
        const stage = setup && (c.stage === 'SETTING_UP' || c.stage === 'READY') ? setup.college.stage : c.stage;
        const count = studentsOf.get(c.id) ?? 0;
        const items = (c.sub?.items ?? []).filter((i) => i.status === 'ACTIVE' || i.status === 'TRIAL');
        // A draft has no subscription yet: the modules picked in it.
        const picked = ((c.draft as { modules?: Array<{ key: string; on: boolean }> } | null)?.modules ?? []).filter((m) => m.on);
        return {
          id: c.id,
          name: c.name,
          code: c.code,
          city: c.city,
          group: groupOf(stage),
          stage,
          daysInStage: clock.daysBetween(c.stageChangedAt, now),
          setup: setup ? { done: setup.done, total: setup.total } : null,
          next: nextStep(stage, setup),
          students: count,
          licensed: c.studentsLicensed,
          admin: c.admin ? { name: c.admin.name, status: c.admin.status, lastSignIn: lastSignIn.get(c.admin.id)?.toISOString() ?? null } : null,
          modules: items.length ? items.map((i) => ({ key: i.moduleKey, name: nameOf(i.moduleKey), trial: i.status === 'TRIAL' })) : stage === 'DRAFT' ? picked.map((m) => ({ key: m.key, name: nameOf(m.key), trial: false })) : [],
          renewsOn: c.renewal ? c.renewal.toISOString() : null,
          liveAt: c.liveAt?.toISOString() ?? null,
          createdAt: c.createdAt.toISOString(),
          accountOwner: c.accountOwner,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
