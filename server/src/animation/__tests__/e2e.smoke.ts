/**
 * End-to-end smoke test of the animation studio against a running Kalvi (npm run dev), through the web app's /api proxy.
 *
 *   SMOKE_BASE=http://localhost:3000 SMOKE_COURSE=<course id that takes videos> SMOKE_TEACHER=<email> \
 *   SMOKE_STUDENT=<email of an active student there> SMOKE_OTHER=<staff email of another course> \
 *   SMOKE_NOVIDEO_COURSE=<a course of SMOKE_TEACHER that doesn't take videos> SMOKE_PASSWORD=<demo password> \
 *   npx tsx --env-file=.env src/animation/__tests__/e2e.smoke.ts
 *
 * It creates its own projects (titles start "SMOKE ·") and removes them, and their lesson videos, at the end.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localStorage } from '../../services/storage.js';

/** It talks to the API only (no database pool of its own — a hosted pooler takes few clients). Storage keys come from
 *  the signed links the API hands out (local storage: /api/files?key=…). */
const keyOf = (url: string) => new URL(url, 'http://x').searchParams.get('key')!;

const BASE = process.env.SMOKE_BASE ?? 'http://localhost:3000';
const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Set ${k}`);
  return v;
};
const COURSE = env('SMOKE_COURSE');
const NOVIDEO = process.env.SMOKE_NOVIDEO_COURSE;
const PASSWORD = env('SMOKE_PASSWORD');

type Res = { status: number; body: any; headers: Headers };
class Session {
  cookie = '';
  constructor(readonly who: string) {}
  async signIn(email: string) {
    const r = await fetch(`${BASE}/api/auth/sign-in/email`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ email, password: PASSWORD }) });
    if (!r.ok) throw new Error(`${this.who} sign-in failed: ${r.status}`);
    this.cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    return this;
  }
  async req(method: string, path: string, body?: unknown, form?: FormData): Promise<Res> {
    const r = await fetch(`${BASE}/api${path}`, { method, redirect: 'manual', headers: { Cookie: this.cookie, Origin: BASE, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const ct = r.headers.get('content-type') ?? '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text(), headers: r.headers };
  }
}

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
async function check(name: string, fn: () => Promise<string | void>) {
  const t0 = Date.now();
  try {
    const d = await fn();
    results.push({ name, ok: true, detail: `${d ?? ''} (${Date.now() - t0} ms)`.trim() });
    console.log(`  ✓ ${name}${d ? ` — ${d}` : ''}`);
  } catch (e) {
    results.push({ name, ok: false, detail: (e as Error).message });
    console.log(`  ✗ ${name} — ${(e as Error).message}`);
  }
}
function assert(c: unknown, m: string): asserts c {
  if (!c) throw new Error(m);
}

async function waitRender(s: Session, pid: string, rid: string, ms = 300_000) {
  const t0 = Date.now();
  for (;;) {
    const r = await s.req('GET', `/lms/animations/${pid}/renders/${rid}`);
    const st = r.body.render?.status;
    if (['DONE', 'FAILED', 'CANCELLED'].includes(st)) return r.body.render;
    if (Date.now() - t0 > ms) throw new Error(`render ${rid} still ${st}`);
    await new Promise((x) => setTimeout(x, 1500));
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'kalvi-smoke-'));
const made: string[] = [];

async function main() {
  console.log(`Animation studio smoke test against ${BASE}\n`);
  const teacher = await new Session('teacher').signIn(env('SMOKE_TEACHER'));
  const student = await new Session('student').signIn(env('SMOKE_STUDENT'));
  const other = process.env.SMOKE_OTHER ? await new Session('other').signIn(process.env.SMOKE_OTHER) : null;
  const peer = process.env.SMOKE_PEER ? await new Session('peer').signIn(process.env.SMOKE_PEER) : null;

  let pid = '';
  let rev = 0;
  let doc: any;
  let narrationId = '';
  let resourceId = '';

  await check('capabilities: FFmpeg H.264 + AAC available', async () => {
    const r = await teacher.req('GET', `/lms/courses/${COURSE}/animations/capabilities`);
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.export.ok, r.body.export.error);
    return `encoder ${r.body.export.encoder}, ${r.body.export.height}p@${r.body.export.fps}; local LLM ${r.body.llm.enabled ? 'on' : 'off'}`;
  });

  await check('5. generate: Python topic → editable storyboard (rules, no AI service)', async () => {
    const r = await teacher.req('POST', `/lms/courses/${COURSE}/animations`, { title: 'SMOKE · How Python Variables Work', method: 'AUTO', aspect: '16:9', theme: 'paper', generator: { topic: 'Explain how variables store references to values, how assignments work, and what happens when a variable is updated.', level: 'INTERMEDIATE', codeLanguage: 'python', durationSec: 60 } });
    assert(r.status === 200, `${r.status} ${JSON.stringify(r.body)}`);
    pid = r.body.id;
    made.push(pid);
    const g = await teacher.req('GET', `/lms/animations/${pid}`);
    doc = g.body.doc;
    rev = g.body.project.revision;
    assert(g.body.project.generator.template === 'variables', `template ${g.body.project.generator.template}`);
    assert(doc.scenes.length >= 5, 'too few scenes');
    const types = new Set(doc.scenes.flatMap((s: any) => s.objects.map((o: any) => o.type)));
    assert(types.has('code') && types.has('memory') && types.has('connector'), `object types ${[...types]}`);
    return `${doc.scenes.length} scenes, ${doc.scenes.reduce((n: number, s: any) => n + s.objects.length, 0)} objects, types: ${[...types].join(', ')}`;
  });

  await check('15. an unmappable, too-short topic asks for an outline (nothing invented)', async () => {
    const r = await teacher.req('POST', `/lms/courses/${COURSE}/animations`, { title: 'SMOKE · Photosynthesis', method: 'AUTO', generator: { topic: 'Photosynthesis', durationSec: 60 } });
    assert(r.status === 422, `status ${r.status}`);
    return r.body.error.message.slice(0, 80);
  });

  await check('2/3/6. edit the generated project: add an object, a keyframe, an animation; save; reopen', async () => {
    const s0 = doc.scenes[0];
    s0.objects.push({ id: 'smokebox1', type: 'rect', name: 'Smoke box', x: 100, y: 100, w: 200, h: 100, rotation: 0, opacity: 1, start: 0, end: null, style: { fill: '#E8F1EE' }, props: { text: 'Added by hand' }, anims: [{ id: 'sa1', preset: 'fadeIn', at: 200, delay: 100, duration: 400, easing: 'easeOut' }], keyframes: [{ id: 'sk1', t: 0, prop: 'x', value: 100, easing: 'easeInOut' }, { id: 'sk2', t: 2000, prop: 'x', value: 600, easing: 'easeInOut' }] });
    doc.scenes.push({ id: 'smokescene', name: 'Added scene', duration: 3000, background: '', transition: { type: 'slide', duration: 400, direction: 'left' }, objects: [], narration: [], notes: '' });
    const r = await teacher.req('PUT', `/lms/animations/${pid}`, { revision: rev, doc, title: 'SMOKE · How Python Variables Work (edited)' });
    assert(r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    rev = r.body.revision;
    const g = await teacher.req('GET', `/lms/animations/${pid}`);
    const box = g.body.doc.scenes[0].objects.find((o: any) => o.id === 'smokebox1');
    assert(box && box.keyframes.length === 2 && box.anims[0].delay === 100, 'edits not kept');
    assert(g.body.doc.scenes.length === doc.scenes.length, 'scene not kept');
    return `revision ${rev}, ${g.body.doc.scenes.length} scenes after reopening`;
  });

  await check('saving over an older revision is refused (409), not silently overwritten', async () => {
    const r = await teacher.req('PUT', `/lms/animations/${pid}`, { revision: rev - 1, doc });
    assert(r.status === 409, `status ${r.status}`);
  });

  await check('15. invalid objects fail safely (422) and leave the saved project untouched', async () => {
    const bad = structuredClone(doc);
    bad.scenes[0].objects.push({ id: 'evil', type: 'script', name: 'x', x: 0, y: 0, w: 1, h: 1, rotation: 0, opacity: 1, start: 0, end: null, style: {}, props: { code: 'require("fs")' }, anims: [], keyframes: [] });
    const r = await teacher.req('PUT', `/lms/animations/${pid}`, { revision: rev, doc: bad });
    assert(r.status === 422, `status ${r.status}`);
    const huge = structuredClone(doc);
    huge.scenes[0].duration = 10_000_000;
    const r2 = await teacher.req('PUT', `/lms/animations/${pid}`, { revision: rev, doc: huge });
    assert(r2.status === 422, `oversize status ${r2.status}`);
    const g = await teacher.req('GET', `/lms/animations/${pid}`);
    assert(g.body.project.revision === rev, 'revision changed');
    return `${r.body.details?.[0]?.message ?? r.body.error.message}`;
  });

  await check('uploads are checked by content: a text file named .mp3 is refused', async () => {
    const f = new FormData();
    f.append('file', new Blob(['not audio at all, just text pretending']), 'fake.mp3');
    const r = await teacher.req('POST', `/lms/animations/${pid}/assets`, undefined, f);
    assert(r.status === 400, `status ${r.status}`);
  });

  await check('7. narration: upload audio, attach to a scene, save', async () => {
    const wav = join(tmp, 'narration.wav');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-ar', '22050', wav]);
    const f = new FormData();
    f.append('file', new Blob([readFileSync(wav)]), 'narration.wav');
    const r = await teacher.req('POST', `/lms/animations/${pid}/assets`, undefined, f);
    assert(r.status === 200, `${r.status} ${JSON.stringify(r.body)}`);
    narrationId = r.body.id;
    assert(Math.abs(r.body.durationMs - 3000) < 100, `duration ${r.body.durationMs}`);
    doc.scenes[1].narration.push({ id: 'smokeclip', assetId: narrationId, start: 1000, trim: 0, duration: 3000, volume: 1 });
    const s = await teacher.req('PUT', `/lms/animations/${pid}`, { revision: rev, doc });
    assert(s.status === 200, `save ${s.status}`);
    rev = s.body.revision;
    return `3.0 s clip at 1.0 s into scene 2`;
  });

  // A second project for the queue test.
  let pid2 = '';
  await check('1. manual project: create blank, add scenes and objects, save', async () => {
    const r = await teacher.req('POST', `/lms/courses/${COURSE}/animations`, { title: 'SMOKE · Manual stack demo', method: 'MANUAL', aspect: '16:9', theme: 'slate' });
    assert(r.status === 200, `${r.status}`);
    pid2 = r.body.id;
    made.push(pid2);
    const g = await teacher.req('GET', `/lms/animations/${pid2}`);
    const d = g.body.doc;
    d.scenes[0].duration = 4000;
    d.scenes[0].objects.push(
      { id: 'st1', type: 'stack', name: 'Stack', x: 500, y: 150, w: 260, h: 400, rotation: 0, opacity: 1, start: 0, end: null, style: {}, props: { values: ['10', '20', '30'] }, anims: [{ id: 'a1', preset: 'stagger', at: 0, delay: 0, duration: 1500, easing: 'easeOut', params: { step: 400 } }], keyframes: [] },
      { id: 't1', type: 'text', name: 'Title', x: 80, y: 40, w: 800, h: 60, rotation: 0, opacity: 1, start: 0, end: null, style: { fontSize: 40, fontWeight: 700 }, props: { text: 'Push and pop' }, anims: [{ id: 'a2', preset: 'typewriter', at: 0, delay: 0, duration: 1200, easing: 'linear' }], keyframes: [] },
    );
    d.scenes.push({ id: 's2x', name: 'Two', duration: 3000, background: '', transition: { type: 'fade', duration: 500 }, objects: [{ id: 'ar1', type: 'array', name: 'Array', x: 200, y: 300, w: 600, h: 100, rotation: 0, opacity: 1, start: 0, end: null, style: {}, props: { values: ['1', '2', '3'] }, anims: [{ id: 'a3', preset: 'highlight', at: 500, delay: 0, duration: 1500, easing: 'linear', params: { index: 1 } }], keyframes: [] }], narration: [] });
    const s = await teacher.req('PUT', `/lms/animations/${pid2}`, { revision: g.body.project.revision, doc: d });
    assert(s.status === 200, `save ${s.status} ${JSON.stringify(s.body).slice(0, 300)}`);
  });

  let render1: any;
  let render2: any;
  await check('10. two exports are queued, not run at once; a repeat request is not duplicated', async () => {
    const a = await teacher.req('POST', `/lms/animations/${pid}/export`);
    assert(a.status === 200, `export1 ${a.status} ${JSON.stringify(a.body)}`);
    const again = await teacher.req('POST', `/lms/animations/${pid}/export`);
    assert(again.body.reused && again.body.render.id === a.body.render.id, 'duplicate render created');
    const b = await teacher.req('POST', `/lms/animations/${pid2}/export`);
    assert(b.status === 200, `export2 ${b.status}`);
    const st = await teacher.req('GET', `/lms/animations/${pid2}/renders/${b.body.render.id}`);
    render1 = await waitRender(teacher, pid, a.body.render.id);
    render2 = await waitRender(teacher, pid2, b.body.render.id);
    assert(render1.status === 'DONE', `render1 ${render1.status}: ${render1.error}`);
    assert(render2.status === 'DONE', `render2 ${render2.status}: ${render2.error}`);
    assert(new Date(render2.startedAt) >= new Date(render1.finishedAt), 'second export started before the first finished');
    return `second waited (${st.body.render.status}, ${st.body.ahead} ahead); render 1 ${(render1.stats.wallMs / 1000).toFixed(1)} s for ${(render1.durationMs / 1000).toFixed(1)} s of video`;
  });

  await check('7/8. exported MP4: H.264 + AAC, right length, narration where the timeline puts it', async () => {
    const d = await teacher.req('GET', `/lms/animations/${pid}/download`);
    assert(d.status === 302, `download ${d.status}`);
    const file = join(tmp, 'out.mp4');
    const v = await fetch(new URL(d.headers.get('location')!, BASE), { headers: { Cookie: teacher.cookie } });
    writeFileSync(file, Buffer.from(await v.arrayBuffer()));
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]).toString());
    const vs = probe.streams.find((s: any) => s.codec_type === 'video');
    const as = probe.streams.find((s: any) => s.codec_type === 'audio');
    assert(vs?.codec_name === 'h264' && as?.codec_name === 'aac', 'codecs');
    assert(vs.width === 1280 && vs.height === 720, `${vs.width}x${vs.height}`);
    const total = doc.scenes.reduce((n: number, s: any) => n + s.duration, 0);
    assert(Math.abs(Number(probe.format.duration) * 1000 - total) < 150, `duration ${probe.format.duration} vs ${total / 1000}`);
    const err = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'silencedetect=noise=-40dB:d=0.3', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const end = Number(/silence_end: ([\d.]+)/.exec(err)?.[1]);
    const expect = (doc.scenes[0].duration + 1000) / 1000;
    assert(Math.abs(end - expect) < 0.06, `narration starts at ${end}s, timeline says ${expect}s`);
    return `${vs.width}x${vs.height} h264/aac, ${Number(probe.format.duration).toFixed(2)} s, narration at ${end.toFixed(3)} s (timeline ${expect.toFixed(3)} s)`;
  });

  await check('11. publish into the lesson: a video resource that plays the export (no copy)', async () => {
    const g = await teacher.req('GET', `/lms/animations/${pid}`);
    const node = g.body.outline[0]?.id ?? null;
    const r = await teacher.req('POST', `/lms/animations/${pid}/publish`, { title: 'SMOKE · Python variables', nodeId: node, element: g.body.course.pedagogy?.iDo?.[0] ?? null, visible: true });
    assert(r.status === 200, `${r.status} ${JSON.stringify(r.body)}`);
    resourceId = r.body.resourceId;
    const list = await teacher.req('GET', `/lms/courses/${COURSE}/resources`);
    const res = list.body.items.find((x: any) => x.id === resourceId);
    assert(res && res.kind === 'FILE' && res.mimeType === 'video/mp4' && res.animationId === pid, 'resource missing');
    const proj = await teacher.req('GET', `/lms/animations/${pid}`);
    assert(keyOf(res.fileUrl) === keyOf(proj.body.output.url), 'resource does not play the render itself');
    return `resource ${resourceId} on ${node ? 'the first outline item' : 'the course'}`;
  });

  if (NOVIDEO)
    await check('duplicate to another authorized course, export and publish there', async () => {
      const c = await teacher.req('POST', `/lms/animations/${pid2}/duplicate`, { courseId: NOVIDEO });
      assert(c.status === 200, `duplicate ${c.status} ${JSON.stringify(c.body)}`);
      made.push(c.body.id);
      const g = await teacher.req('GET', `/lms/animations/${c.body.id}`);
      assert(g.body.project.courseId === NOVIDEO && g.body.doc.scenes.length === 2, 'copy is not in the other course');
      const e = await teacher.req('POST', `/lms/animations/${c.body.id}/export`);
      const done = await waitRender(teacher, c.body.id, e.body.render.id);
      assert(done.status === 'DONE', 'export failed');
      const p = await teacher.req('POST', `/lms/animations/${c.body.id}/publish`, { title: 'SMOKE · copied animation' });
      // The course's Resource types decide: publish succeeds only where videos are taken (unit tests cover the refusal).
      assert(g.body.course.video ? p.status === 200 : p.status === 400, `publish ${p.status} with course.video=${g.body.course.video}`);
      return `copy published in the other course (it takes videos: ${g.body.course.video})`;
    });

  await check('12. student plays it through the normal resource list and progress is recorded', async () => {
    const list = await student.req('GET', `/lms/courses/${COURSE}/resources`);
    assert(list.status === 200, `list ${list.status}`);
    const res = list.body.items.find((x: any) => x.id === resourceId);
    assert(res && res.fileUrl && res.animationId === null, 'student does not see the video (or sees the project link)');
    const v = await fetch(new URL(res.fileUrl, BASE), { headers: { Cookie: student.cookie, Range: 'bytes=0-1023' } });
    assert(v.status === 200 || v.status === 206, `video ${v.status}`);
    const o = await student.req('POST', `/lms/courses/${COURSE}/resources/${resourceId}/opened`);
    assert(o.body.tracked === true, 'not tracked');
    const p = await teacher.req('GET', `/lms/courses/${COURSE}/resources/${resourceId}/progress`);
    assert(p.body.items.some((x: any) => x.openedAt), 'progress missing');
    return 'video served, opening tracked, teacher sees it';
  });

  await check('13. students and other courses’ staff can’t reach the studio or project', async () => {
    const s1 = await student.req('GET', `/lms/animations/${pid}`);
    const s2 = await student.req('GET', `/lms/courses/${COURSE}/animations`);
    const s3 = await student.req('POST', `/lms/animations/${pid}/export`);
    assert([403, 404].includes(s1.status) && [403, 404].includes(s2.status) && [403, 404].includes(s3.status), `student ${s1.status}/${s2.status}/${s3.status}`);
    let o = '';
    if (other) {
      const x = await other.req('GET', `/lms/animations/${pid}`);
      const y = await other.req('PUT', `/lms/animations/${pid}`, { revision: rev, doc });
      assert([403, 404].includes(x.status) && [403, 404].includes(y.status), `other teacher ${x.status}/${y.status}`);
      o = `; another department's teacher ${x.status}/${y.status}`;
    }
    if (peer) {
      // The studio follows the course's existing resource permissions exactly: same answer as the course itself gives.
      const c = await peer.req('GET', `/lms/courses/${COURSE}`);
      const may = c.status === 200 && (c.body.can.addResources || c.body.can.editResources);
      const x = await peer.req('GET', `/lms/animations/${pid}`);
      assert(may ? x.status === 200 : [403, 404].includes(x.status), `peer: course says ${may}, studio ${x.status}`);
      o += `; a teacher whose role reaches the course: ${may ? 'may' : 'may not'} manage resources → studio ${x.status}`;
    }
    return `student ${s1.status}/${s2.status}/${s3.status}${o}`;
  });

  await check('9. a failed render (asset file lost) is reported and the project is untouched', async () => {
    const before = (await teacher.req('GET', `/lms/animations/${pid}`)).body;
    const assetKey = keyOf(before.assets.find((a: any) => a.id === narrationId).url);
    const kept = await localStorage.get(assetKey);
    await localStorage.remove(assetKey);
    // A new revision, so the export isn't the already-finished one.
    const g = await teacher.req('GET', `/lms/animations/${pid}`);
    const d = g.body.doc;
    d.scenes[0].name = 'Title (failure test)';
    const s = await teacher.req('PUT', `/lms/animations/${pid}`, { revision: g.body.project.revision, doc: d });
    rev = s.body.revision;
    const e = await teacher.req('POST', `/lms/animations/${pid}/export`);
    const done = await waitRender(teacher, pid, e.body.render.id);
    await localStorage.put(assetKey, kept);
    assert(done.status === 'FAILED', `status ${done.status}`);
    const after = (await teacher.req('GET', `/lms/animations/${pid}`)).body;
    assert(after.project.revision === rev && JSON.stringify(after.doc) === JSON.stringify(d) && after.project.resourceId === before.project.resourceId, 'project changed');
    assert(after.project.status === 'PUBLISHED', `project status ${after.project.status}`);
    return `“${done.error.slice(0, 70)}”`;
  });

  await check('cancelling a waiting / running export', async () => {
    const e = await teacher.req('POST', `/lms/animations/${pid}/export`);
    const c = await teacher.req('POST', `/lms/animations/${pid}/renders/${e.body.render.id}/cancel`);
    assert(c.status === 200, `cancel ${c.status}`);
    const done = await waitRender(teacher, pid, e.body.render.id);
    assert(done.status === 'CANCELLED', `status ${done.status}`);
  });

  await check('14. existing uploads still work (a PDF through the normal resource upload)', async () => {
    const f = new FormData();
    f.append('file', new Blob([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')], { type: 'application/pdf' }), 'smoke.pdf');
    f.append('title', 'SMOKE · pdf');
    const r = await teacher.req('POST', `/lms/courses/${COURSE}/resources/upload`, undefined, f);
    assert(r.status === 200, `${r.status} ${JSON.stringify(r.body)}`);
    const del = await teacher.req('DELETE', `/lms/courses/${COURSE}/resources/${r.body.id}`);
    assert(del.status === 200, `delete ${del.status}`);
  });

  await check('removing the lesson video keeps the project and its export; deleting the project then cleans up', async () => {
    const outKey = keyOf((await teacher.req('GET', `/lms/animations/${pid}`)).body.output.url);
    const r = await teacher.req('DELETE', `/lms/courses/${COURSE}/resources/${resourceId}`);
    assert(r.status === 200, `delete resource ${r.status}`);
    const still = await localStorage.get(outKey).then(() => true).catch(() => false);
    assert(still, 'the export file was deleted with the resource');
    const g = await teacher.req('GET', `/lms/animations/${pid}`);
    assert(g.status === 200 && g.body.project.status === 'READY', `project ${g.status} ${g.body.project?.status}`);
    return 'project READY again, video kept for re-publishing';
  });
}

main()
  .catch((e) => {
    console.error(e);
    results.push({ name: 'run', ok: false, detail: (e as Error).message });
  })
  .finally(async () => {
    // Clean up everything this run made.
    const teacher = await new Session('cleanup').signIn(env('SMOKE_TEACHER')).catch(() => null);
    for (const id of made) await teacher?.req('DELETE', `/lms/animations/${id}?resource=true`).catch(() => null);
    rmSync(tmp, { recursive: true, force: true });
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
    process.exit(failed.length ? 1 : 0);
  });
