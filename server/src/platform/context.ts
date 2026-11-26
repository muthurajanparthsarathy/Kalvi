/**
 * The platform Overview's context — what its own numbers don't say, for the Kalvi team:
 * - attention: what needs a look across the colleges, worst first, each naming its college and the tab to act on —
 *   the same checks a college's Overview tab makes, plus the onboarding ones (invites, first sign-in, long setups);
 * - moduleUse: for each module, how many colleges have it active, on trial, or with the trial ended;
 * - licences: students added against students licensed, across the colleges that have a licence;
 * - recent: the latest changes logged across all colleges, each with its college.
 * Information only. Server: GET /platform/overview/context.
 */
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { loadColleges } from './service.js';
import { daysUntil } from '../lib/businessDate.js';
import { collegesActiveSince, lastSignIns } from './signIns.js';
import { registry } from '../core/modules/registry.js';

export type AttentionTab = 'college' | 'modules' | 'subscription' | 'admin' | 'setup' | 'activity';
/** `href`: where the action opens — the college's tab, or (for a draft) the draft itself. */
type Attention = { tone: 'danger' | 'warn'; text: string; collegeId: string; college: string; tab: AttentionTab; action: string; href: string };

const DAY = 86_400_000;
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const int = (n: number) => n.toLocaleString('en-IN');

export async function overviewContext() {
  const now = clock.now();
  const since7 = clock.addDays(now, -7);
  const all = await loadColleges();
  const ids = all.map((c) => c.id);
  const activated = all.filter((c) => c.stage !== 'DRAFT');
  const adminIds = all.map((c) => c.admin?.id).filter((x): x is string => !!x);

  // Sign-ins from the sign-in log and "last active" (platform/signIns.ts), as a college's own page reads them.
  const [students, lastSeen, active, logs] = await Promise.all([
    prisma.user.groupBy({ by: ['collegeId'], where: { collegeId: { in: ids }, kind: 'STUDENT', deletedAt: null }, _count: { _all: true } }),
    lastSignIns(adminIds),
    collegesActiveSince(since7, ids),
    prisma.auditLog.findMany({ where: { collegeId: { not: null } }, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, createdAt: true, actorName: true, action: true, summary: true, source: true, collegeId: true } }),
  ]);
  const studentsOf = new Map(students.map((r) => [r.collegeId, r._count._all]));
  const nameOf = new Map(all.map((c) => [c.id, c.name]));

  // ── What needs a look ──
  const attention: Attention[] = [];
  const add = (c: { id: string; name: string; stage: string }, tone: Attention['tone'], text: string, tab: AttentionTab, action: string) =>
    attention.push({ tone, text, collegeId: c.id, college: c.name, tab, action, href: c.stage === 'DRAFT' ? `/platform/onboard/${c.id}` : `/platform/colleges/${c.id}?tab=${tab}` });
  for (const c of all) {
    const inStage = Math.floor((now.getTime() - c.stageChangedAt.getTime()) / DAY);
    if (c.stage === 'DRAFT') {
      if (inStage >= 7) add(c, 'warn', `Draft for ${days(inStage)}`, 'college', 'Open draft');
      continue;
    }
    if (c.stage === 'INVITE_EXPIRED') add(c, 'danger', 'Admin invite expired', 'admin', 'Resend invite');
    else if (c.stage === 'INVITED' && inStage >= 3) add(c, 'warn', `Admin hasn't signed in for ${days(inStage)}`, 'admin', 'Review admin');
    if ((c.stage === 'SETTING_UP' || c.stage === 'READY') && inStage >= 30) add(c, 'warn', `${c.stage === 'READY' ? 'Ready, not live' : 'Setting up'} for ${days(inStage)}`, 'setup', 'View setup');
    if (c.admin && c.stage !== 'INVITED' && c.stage !== 'INVITE_EXPIRED' && !lastSeen.get(c.admin.id)) add(c, 'warn', 'College Admin has never signed in', 'admin', 'Review admin');
    for (const i of c.sub?.items ?? []) {
      if (i.status !== 'TRIAL' || !i.trialEndsOn) continue;
      const left = daysUntil(i.trialEndsOn);
      const name = registry.get(i.moduleKey)?.name ?? i.moduleKey;
      if (left < 0) add(c, 'danger', `${name} trial ended`, 'modules', 'Review modules');
      else if (left <= 7) add(c, 'warn', `${name} trial ends in ${days(left)}`, 'modules', 'Review modules');
    }
    const requests = (c.sub?.items ?? []).filter((i) => i.status === 'REQUESTED').length;
    if (requests) add(c, 'warn', `${requests} module ${requests === 1 ? 'request' : 'requests'} waiting`, 'modules', 'Review requests');
    if (c.sub && c.sub.status !== 'DRAFT') {
      const renewIn = c.renewIn ?? 0;
      if (renewIn < 0) add(c, 'danger', `Subscription ended ${days(-renewIn)} ago`, 'subscription', 'Review subscription');
      else if (renewIn <= 30) add(c, 'warn', `Renews in ${days(renewIn)}`, 'subscription', 'Review subscription');
    }
    const count = studentsOf.get(c.id) ?? 0;
    if (c.studentsLicensed > 0 && count > c.studentsLicensed) add(c, 'danger', `${int(count - c.studentsLicensed)} students over the licence`, 'college', 'Review licence');
    else if (c.studentsLicensed > 0 && count >= c.studentsLicensed * 0.9) add(c, 'warn', `${Math.round((count / c.studentsLicensed) * 100)}% of licences used`, 'college', 'Review licence');
    if (c.stage === 'LIVE' && !active.has(c.id)) add(c, 'warn', 'Nobody signed in this week', 'activity', 'View activity');
  }
  attention.sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger') || a.college.localeCompare(b.college));

  // ── Each module across the colleges ──
  const moduleUse: Record<string, { active: number; trial: number; trialEnded: number }> = {};
  for (const c of activated) {
    for (const i of c.sub?.items ?? []) {
      if (i.status !== 'ACTIVE' && i.status !== 'TRIAL') continue;
      const u = (moduleUse[i.moduleKey] ??= { active: 0, trial: 0, trialEnded: 0 });
      if (i.status === 'ACTIVE') u.active++;
      else if (i.trialEndsOn && i.trialEndsOn < now) u.trialEnded++;
      else u.trial++;
    }
  }

  // ── Licences across the colleges that have one ──
  const licensedColleges = activated.filter((c) => c.studentsLicensed > 0);
  const licences = {
    students: licensedColleges.reduce((a, c) => a + (studentsOf.get(c.id) ?? 0), 0),
    licensed: licensedColleges.reduce((a, c) => a + c.studentsLicensed, 0),
    over: licensedColleges.filter((c) => (studentsOf.get(c.id) ?? 0) > c.studentsLicensed).length,
  };

  return {
    attention,
    moduleUse,
    licences,
    recent: logs.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), who: r.actorName ?? 'System', action: r.action, summary: r.summary ?? r.action, kalvi: r.source === 'platform', collegeId: r.collegeId!, college: nameOf.get(r.collegeId!) ?? 'A college' })),
  };
}
