// Installs the languages the LMS runs programs in — Python, C and C++ (gcc), Java, JavaScript (node) — into a running
// Piston (the code runner, PISTON_URL — default http://localhost:2000), each at the newest version Piston offers, then
// lists what's installed. Safe to run again: a language already installed is left as it is.
//   node server/scripts/piston-install.mjs
const base = (process.env.PISTON_URL || 'http://localhost:2000').replace(/\/$/, '');
const WANT = ['python', 'gcc', 'java', 'node'];

const num = (v) => v.split(/[^0-9]+/).filter(Boolean).map(Number);
const newer = (a, b) => {
  const x = num(a.language_version);
  const y = num(b.language_version);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

let packages;
try {
  const res = await fetch(`${base}/api/v2/packages`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  packages = await res.json();
} catch (e) {
  console.error(`Piston isn't answering at ${base} (${e.message}). Start it first (docker run …), then run this again.`);
  process.exit(1);
}

for (const name of WANT) {
  const all = packages.filter((p) => p.language === name);
  if (!all.length) {
    console.log(`✗ ${name}: Piston's package list has no ${name}`);
    continue;
  }
  const done = all.find((p) => p.installed);
  if (done) {
    console.log(`✓ ${name} ${done.language_version} — already installed`);
    continue;
  }
  const pick = all.reduce((a, b) => (newer(b, a) ? b : a));
  process.stdout.write(`… installing ${name} ${pick.language_version} (a few minutes for some) … `);
  const res = await fetch(`${base}/api/v2/packages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: name, version: pick.language_version }) });
  const out = await res.json().catch(() => ({}));
  console.log(res.ok ? 'done' : `failed: ${out.message ?? `HTTP ${res.status}`}`);
}

const runtimes = await (await fetch(`${base}/api/v2/runtimes`)).json();
console.log('\nPiston can now run:');
for (const r of runtimes) console.log(`  ${r.language} ${r.version}${r.aliases?.length ? `  (also: ${r.aliases.join(', ')})` : ''}`);
