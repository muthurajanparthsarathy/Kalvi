/**
 * Dev helper: one Live sample college whose subscription renews 30 days from today,
 * so Colleges › "Renewing in 60 days" has something to show.
 *   npm run sample:renewal            add (or refresh) it
 *   npm run sample:renewal -- remove  delete it again
 */
import { prisma } from '../src/db/prisma.js';
import { clock } from '../src/lib/clock.js';
import { addDays, addMonths, today } from '../src/lib/businessDate.js';

const CODE = 'SRC';
const remove = process.argv.includes('remove');

const SLUG = 'src-sample';
const existing = await prisma.college.findUnique({ where: { slug: SLUG } });
const taken = await prisma.college.findUnique({ where: { code: CODE }, select: { slug: true, name: true } });
if (taken && taken.slug !== SLUG) {
  console.error(`✗ Code ${CODE} already belongs to ${taken.name}; not touching it.`);
  process.exit(1);
}
// A college with people in it isn't a sample any more (one was renamed and set up for real) — never wiped from here.
if (existing && (await prisma.user.count({ where: { collegeId: existing.id } }))) {
  console.error(`✗ ${existing.name} (${SLUG}) has people in it — not touching it.`);
  process.exit(1);
}
if (existing) await prisma.college.delete({ where: { id: existing.id } }); // subscriptions + items cascade

if (remove) {
  console.log(existing ? `✓ Removed ${existing.name}` : 'Nothing to remove');
  await prisma.$disconnect();
  process.exit(0);
}

const day = 86_400_000;
const now = clock.now();
const liveAt = new Date(now.getTime() - 335 * day); // live ~11 months ago
// A 12-month term whose last day is 30 days from today (IST): it starts the day after that, a year earlier.
const renewsOn = addDays(today(), 30);
const startsOn = addMonths(addDays(renewsOn, 1), -12);
const students = 500;
const owner = await prisma.user.findFirst({ where: { collegeId: null }, orderBy: { createdAt: 'asc' }, select: { name: true } });

const college = await prisma.college.create({
  data: {
    code: CODE,
    slug: SLUG,
    name: 'Sample Renewal College',
    shortName: 'Sample Renewal',
    type: 'Engineering',
    city: 'Chennai',
    state: 'Tamil Nadu',
    emailDomain: 'src-sample.test',
    affiliation: 'Anna University',
    draft: { institution: 'AFFILIATED' },
    stage: 'LIVE',
    stageChangedAt: liveAt,
    activatedAt: new Date(liveAt.getTime() - 20 * day),
    liveAt,
    studentsLicensed: students,
    enrolledStudents: students,
    setupDone: 8,
    accountOwner: owner?.name ?? null,
  },
});

await prisma.subscription.create({
  data: {
    collegeId: college.id,
    status: 'ACTIVE',
    studentCount: students,
    startsOn,
    renewsOn,
    items: {
      create: [
        { collegeId: college.id, moduleKey: 'placement', status: 'ACTIVE', pricingModel: 'PER_STUDENT', unitPrice: 60, quantity: students, enabledAt: liveAt },
        { collegeId: college.id, moduleKey: 'lms', status: 'ACTIVE', pricingModel: 'PER_STUDENT', unitPrice: 120, quantity: students, enabledAt: liveAt },
      ],
    },
  },
});

console.log(`✓ ${college.name} (${CODE}) — Live, renews ${renewsOn.toISOString().slice(0, 10)}`);
await prisma.$disconnect();
