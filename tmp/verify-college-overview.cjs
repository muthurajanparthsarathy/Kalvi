const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const collegeId = 'cmvjq8jgw003tekikac17dedk';
const college = {
  id: collegeId, code: 'DEMO', name: 'Example college', shortName: 'Example', workspace: 'example.kalvi.app',
  stage: 'LIVE', stageLabel: 'Live', stageColor: '#2f7a4d', city: 'Chennai', state: 'Tamil Nadu',
  createdAt: '2026-01-01T00:00:00.000Z', students: 1000, renewsOn: '2027-01-31T00:00:00.000Z',
  subscription: { status: 'ACTIVE', startsOn: '2026-01-31T00:00:00.000Z', renewsOn: '2027-01-31T00:00:00.000Z', termMonths: 12 },
  requests: [], setupModules: [], setupSteps: [{ n: 1, key: 'profile', title: 'College profile', done: true }, { n: 2, key: 'people', title: 'Add people', done: false }], accountOwner: 'Account owner',
};
const overview = {
  tiles: { students: 820, staff: 45, active7: 156, licensed: 1000, renewsIn: 79, acv: 240000 },
  alerts: [], admin: { name: 'College administrator', email: 'admin@example.edu', status: 'ACTIVE', lastSignIn: '2026-11-24T12:00:00Z' },
  lastUsed: '2026-11-24T12:00:00Z', recent: [],
  daily: Array.from({ length: 30 }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, signIns: (i * 7) % 91 })),
  modules: [{ key: 'lms', name: 'Learning', shortName: 'LMS', icon: '', status: 'active', trialEndsOn: null, failed: false, insights: { stats: [{ label: 'Courses', value: 24 }, { label: 'Attendance', value: 83, format: 'pct' }], activity: { label: 'Submissions', unit: ['submission', 'submissions'], points: Array.from({ length: 30 }, (_, i) => i % 5) }, top: null, columns: [] } }, { key: 'hostel', name: 'Hostel', shortName: 'Hostel', icon: '', status: 'off', trialEndsOn: null, insights: null, failed: false }],
};

async function run() {
  const outfile = path.join(__dirname, 'college-overview-render.cjs');
  await esbuild.build({ entryPoints: [path.join(__dirname, 'render-college-overview.tsx')], outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', loader: { '.css': 'empty' }, tsconfig: path.join(root, 'client/tsconfig.json'), packages: 'external', logLevel: 'silent' });
  await esbuild.build({ entryPoints: [path.join(root, 'client/src/app/platform/colleges/[id]/Overview.module.css'), path.join(root, 'client/src/app/platform/colleges/[id]/OverviewCharts.module.css')], outdir: path.join(__dirname, 'college-overview-css'), bundle: true, write: false, logLevel: 'silent' });
  console.log('PASS component bundle and both CSS modules compile');
  const { render } = require(outfile);
  const real = render(college, overview);
  for (const title of ['Enrolled students', 'Weekly active users', 'Annual contract value', 'Platform engagement', 'Campus readiness', 'Recent activity']) assert.ok(real.includes(title), `Rendered ${title}`);
  assert.ok(!/WORKSPACE AT A GLANCE|College overview|A clear view of adoption|Updated \d|No account alerts|College attention summary/i.test(real), 'Healthy overview opens with metrics and omits the introduction and alert banner');
  for (const module of overview.modules) assert.ok(real.includes(module.name), `Rendered module ${module.key}`);
  assert.ok(!/NaN|undefined%|Infinity/.test(real), 'No invalid computed numbers');
  assert.ok(real.includes('820') && real.includes('82%'), 'Actual enrolment and licensed seats stay distinct');
  console.log(`PASS populated rendering (${overview.modules.length} modules, ${overview.daily.length} chart days)`);

  const emptyCollege = { ...college, stage: 'SETTING_UP', subscription: null, renewsOn: null, requests: [], setupSteps: [], setupModules: [], admin: null };
  const emptyData = { ...overview, tiles: { students: 0, staff: 0, active7: 0, licensed: 0, renewsIn: null, acv: null }, alerts: [], admin: null, lastUsed: null, daily: [], modules: [], recent: [] };
  const empty = render(emptyCollege, emptyData);
  for (const text of ['No College Admin assigned', 'No current quoted annual value', 'No current term', 'No activity recorded yet', 'No setup checklist is available']) assert.ok(empty.includes(text), `Empty state: ${text}`);
  assert.ok(!/NaN|undefined%|Infinity/.test(empty), 'Empty data has no invalid numbers');
  console.log('PASS empty college, missing admin, no subscription and missing checklist');

  const mod = { key: 'lms', name: 'Learning', shortName: 'LMS', icon: '', status: 'off', trialEndsOn: null, failed: false, insights: { stats: [{ label: 'Courses', value: 0 }], activity: { label: 'Submissions', unit: ['submission', 'submissions'], points: [0, 3] }, top: { title: 'Top courses', kind: 'course', unit: ['submission', 'submissions'], rows: Array.from({ length: 5 }, (_, i) => ({ id: `course-${i}`, name: `Historical course ${i + 1}`, sub: 'Course', value: i + 1, collegeId })) }, columns: [] } };
  const historical = render(college, { ...overview, modules: [mod] });
  assert.ok(historical.includes('Historical data'), 'Activity-only historical data remains visible');
  assert.ok(historical.includes('Historical course 5'), 'All top results remain accessible');
  console.log('PASS historical activity without current headline metrics and all top results');

  const failed = render(college, { ...overview, modules: [{ ...mod, status: 'active', insights: null, failed: true }] });
  assert.ok(failed.includes('Metrics couldn’t be loaded') && failed.includes('Retry metrics'), 'Module failure offers recovery');
  const unavailable = render(college, { ...overview, modules: [{ ...mod, status: 'active', insights: null }] });
  assert.ok(unavailable.includes('Usage reporting not available yet'), 'Missing reporting is explicit');
  const suspended = render({ ...college, stage: 'SUSPENDED', subscription: { ...college.subscription, status: 'EXPIRED' } }, { ...overview, alerts: [], tiles: { ...overview.tiles, students: 12, licensed: 10, renewsIn: -2 } });
  assert.ok(suspended.includes('This college is suspended') && suspended.includes('Subscription is expired') && suspended.includes('2 students over capacity'), 'Suspension, expiry and capacity display accurately');
  console.log('PASS failed reporting, unavailable reporting, suspended and expired states, seat overflow');
}

run().catch((error) => { console.error(error.stack); process.exitCode = 1; });
