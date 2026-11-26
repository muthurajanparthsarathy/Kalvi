/**
 * Dev only: tidy the shared dev database after the platform console QA (26 Nov 2026).
 *   npx tsx --env-file=.env scripts/cleanup-dev-data.ts              → prints what it would change (reads only)
 *   CONFIRM=yes npx tsx --env-file=.env scripts/cleanup-dev-data.ts  → makes the changes
 *
 * 1. Removes the test college "Claude QA Test College of Engineering" (CQATC, claude-qa-test.kalvi.app): its admin
 *    qa.admin@claudeqa.test, its subscription, invoice KAL/2026-27/0008 and every row of that college. Invoice numbers
 *    are never reused: the highest number of each series is kept as a floor first (platform/invoices.ts).
 * 2. RVS College's term (B3): the early renewal had overwritten the current term. The current term goes back to what
 *    the renewal's audit row says it was, and the renewed term becomes the next term (no PO — none was given).
 * 3. Kongu / Mepco (S7): code, workspace address and initials to match the college — SRC → KEC (kongu.kalvi.app),
 *    DOC → MSEC (mepco.kalvi.app). Issued invoices keep the code they were issued with (they never change).
 * 4. Kongu's term (S4): saved as 24 Dec 2025 08:51 → 24 Dec 2026 08:51 by the old sample script; a 12-month term ends
 *    the day before — 24 Dec 2025 → 23 Dec 2026, which is also what its invoice says.
 * 5. Seeded colleges (S6): everyone the seed scripts acted as gets "last active" = their latest action, so the console
 *    doesn't say "never signed in" / "nobody signed in" beside the work they did.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { termEnd } from '../src/lib/businessDate.js';
import { NUMBER_FLOOR_KEY } from '../src/platform/invoices.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run on production.');
  process.exit(1);
}
const APPLY = process.env.CONFIRM === 'yes';
const say = (m: string) => console.log(`${APPLY ? '•' : '◦ would'} ${m}`);
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const day = (d: Date) => d.toISOString().slice(0, 10);
const midnight = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

async function main() {
  console.log(APPLY ? 'Applying the cleanup.\n' : 'Dry run — nothing is changed. Run with CONFIRM=yes to apply.\n');

  // ── 1. The QA test college ──
  const qa = await prisma.college.findUnique({ where: { code: 'CQATC' } });
  if (qa?.slug !== 'claude-qa-test') console.log('1. No QA test college (CQATC / claude-qa-test) — skipped');
  else {
    // Numbers stay taken: the highest of each series becomes the floor before any invoice goes.
    const all = await prisma.invoice.findMany({ select: { number: true } });
    const floor: Record<string, number> = { ...(((await prisma.platformSetting.findUnique({ where: { key: NUMBER_FLOOR_KEY } }))?.value as Record<string, number> | null) ?? {}) };
    for (const { number } of all) {
      const i = number.lastIndexOf('/');
      const base = number.slice(0, i + 1);
      floor[base] = Math.max(floor[base] ?? 0, Number(number.slice(i + 1)) || 0);
    }
    say(`keep invoice number floors ${JSON.stringify(floor)}`);
    if (APPLY) await prisma.platformSetting.upsert({ where: { key: NUMBER_FLOOR_KEY }, create: { key: NUMBER_FLOOR_KEY, value: floor, updatedBy: 'cleanup-dev-data' }, update: { value: floor, updatedBy: 'cleanup-dev-data' } });

    const models = Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === 'collegeId'));
    const db = prisma as unknown as Record<string, { count: (a: unknown) => Promise<number>; deleteMany: (a: unknown) => Promise<{ count: number }> }>;
    const rows: string[] = [];
    for (const m of models) {
      const n = await db[lc(m.name)]!.count({ where: { collegeId: qa.id } });
      if (n) rows.push(`${m.name} ${n}`);
    }
    const invoices = await prisma.invoice.findMany({ where: { collegeId: qa.id }, select: { number: true } });
    say(`delete ${qa.name} (${qa.code}) — ${rows.join(', ')}; invoices ${invoices.map((i) => i.number).join(', ') || 'none'}`);
    if (APPLY) {
      // Every table with the college's rows, in passes until foreign keys allow each one; then the college itself.
      let left = models.map((m) => m.name);
      for (let pass = 0; pass < 10 && left.length; pass++) {
        const next: string[] = [];
        for (const name of left) {
          try {
            await db[lc(name)]!.deleteMany({ where: { collegeId: qa.id } });
          } catch {
            next.push(name);
          }
        }
        left = next;
      }
      if (left.length) throw new Error(`Could not clear: ${left.join(', ')}`);
      await prisma.college.delete({ where: { id: qa.id } });
    }
  }

  // ── 2. RVS College's term ──
  const rvs = await prisma.college.findUnique({ where: { code: 'RC' }, include: { subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 } } });
  const rvsSub = rvs?.subscriptions[0];
  const renewed = rvs ? await prisma.auditLog.findFirst({ where: { collegeId: rvs.id, action: 'subscription.renewed' }, orderBy: { createdAt: 'desc' } }) : null;
  const before = renewed?.before as { startsOn?: string; renewsOn?: string; poNumber?: string | null } | null;
  const after = renewed?.after as { startsOn?: string; renewsOn?: string; poNumber?: string | null } | null;
  if (!rvsSub || !before?.startsOn || !before.renewsOn || !after?.startsOn || !after.renewsOn || rvsSub.nextStartsOn || day(rvsSub.startsOn) !== day(new Date(after.startsOn))) console.log('2. RVS College term — already right or not as expected; skipped');
  else {
    const data = { startsOn: new Date(before.startsOn), renewsOn: new Date(before.renewsOn), poNumber: before.poNumber ?? rvsSub.poNumber, nextStartsOn: new Date(after.startsOn), nextRenewsOn: new Date(after.renewsOn), nextPoNumber: after.poNumber ?? null };
    say(`set RVS College's current term ${day(data.startsOn)} → ${day(data.renewsOn)} (PO ${data.poNumber ?? 'none'}) and next term ${day(data.nextStartsOn)} → ${day(data.nextRenewsOn)} (PO ${data.nextPoNumber ?? 'none'})`);
    if (APPLY) await prisma.subscription.update({ where: { id: rvsSub.id }, data });
  }

  // ── 3. Kongu / Mepco: code and workspace address ──
  for (const [from, to, slug] of [['SRC', 'KEC', 'kongu'], ['DOC', 'MSEC', 'mepco']] as const) {
    const c = await prisma.college.findUnique({ where: { code: from }, select: { id: true, name: true, slug: true } });
    if (!c) {
      console.log(`3. No college with code ${from} — skipped`);
      continue;
    }
    const taken = await prisma.college.findFirst({ where: { OR: [{ code: to }, { slug }], NOT: { id: c.id } }, select: { name: true } });
    if (taken) {
      console.log(`3. ${to} / ${slug} is already ${taken.name}'s — ${c.name} skipped`);
      continue;
    }
    say(`change ${c.name}: code ${from} → ${to}, workspace ${c.slug}.kalvi.app → ${slug}.kalvi.app`);
    if (APPLY) await prisma.college.update({ where: { id: c.id }, data: { code: to, slug } });
  }

  // ── 4. Kongu's term ──
  const kongu = await prisma.college.findFirst({ where: { name: 'Kongu Engineering College' }, include: { subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 } } });
  const kSub = kongu?.subscriptions[0];
  if (kSub) {
    const startsOn = midnight(kSub.startsOn);
    const renewsOn = termEnd(startsOn, 12);
    if (kSub.startsOn.getTime() === startsOn.getTime() && kSub.renewsOn.getTime() === renewsOn.getTime()) console.log('4. Kongu term — already right; skipped');
    else {
      say(`set Kongu's term ${day(kSub.startsOn)} → ${day(kSub.renewsOn)} to ${day(startsOn)} → ${day(renewsOn)}`);
      if (APPLY) await prisma.subscription.update({ where: { id: kSub.id }, data: { startsOn, renewsOn } });
    }
  }

  // ── 5. Seeded colleges: "last active" for the people the seed acted as ──
  const seeded = await prisma.college.findMany({ where: { name: { in: ['PSG College of Technology', 'Francis Xavier Engineering College', 'Thiagarajar College of Engineering', 'Sri Sairam Engineering College', 'Vellore Institute of Technology', 'Kongu Engineering College'] } }, select: { id: true, name: true } });
  for (const c of seeded) {
    const acts = await prisma.auditLog.groupBy({ by: ['actorId'], where: { collegeId: c.id, actorId: { not: null } }, _max: { createdAt: true } });
    const quiet = new Set((await prisma.user.findMany({ where: { collegeId: c.id, lastActiveAt: null, id: { in: acts.map((a) => a.actorId!) } }, select: { id: true } })).map((u) => u.id));
    const stamp = acts.filter((a) => quiet.has(a.actorId!));
    say(`set "last active" for ${stamp.length} people at ${c.name} (their latest action)`);
    if (APPLY) for (const a of stamp) await prisma.user.update({ where: { id: a.actorId! }, data: { lastActiveAt: a._max.createdAt! } });
  }
  console.log(APPLY ? '\nDone.' : '\nNothing was changed.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
