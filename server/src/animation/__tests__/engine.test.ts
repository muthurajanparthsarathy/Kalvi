/** The shared timing rules — what both the editor preview and the exporter rely on. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { anim, audioSchedule, docDuration, drawProject, EASINGS, ease, evaluate, frameCount, frameTime, locate, makeObject, newDoc, newScene, OBJECT_DEFAULTS, sceneStarts, type Ctx2D, type ObjectType } from '../engine/index.js';

test('every easing starts at 0 and ends at 1', () => {
  for (const e of EASINGS) {
    assert.equal(Math.round(ease(e, 0) * 1000) / 1000, 0, e);
    assert.equal(Math.round(ease(e, 1) * 1000) / 1000, 1, e);
  }
});

test('fade in honours start, delay and duration', () => {
  const s = newScene('S', 4000);
  const o = makeObject('rect', {}, { anims: [{ ...anim('fadeIn', 1000, 1000, undefined, 'linear'), delay: 500 }] });
  const at = (t: number) => evaluate(o, s, 1280, 720, t).opacity;
  assert.equal(at(0), 0);
  assert.equal(at(1500), 0);
  assert.ok(Math.abs(at(2000) - 0.5) < 1e-9);
  assert.equal(at(2500), 1);
});

test('exit presets hold their end state after they finish', () => {
  const s = newScene('S', 4000);
  const o = makeObject('rect', {}, { anims: [anim('fadeOut', 1000, 500, undefined, 'linear')] });
  assert.equal(evaluate(o, s, 1280, 720, 900).opacity, 1);
  assert.equal(evaluate(o, s, 1280, 720, 3000).opacity, 0);
});

test('keyframes interpolate per property and hold outside their range', () => {
  const s = newScene('S', 4000);
  const o = makeObject('rect', { x: 0 }, { keyframes: [{ id: 'a', t: 1000, prop: 'x', value: 100, easing: 'linear' }, { id: 'b', t: 3000, prop: 'x', value: 300, easing: 'linear' }] });
  assert.equal(evaluate(o, s, 1280, 720, 0).x, 100);
  assert.equal(evaluate(o, s, 1280, 720, 2000).x, 200);
  assert.equal(evaluate(o, s, 1280, 720, 3500).x, 300);
});

test('visibility window: shown from start until end', () => {
  const s = newScene('S', 4000);
  const o = makeObject('rect', {}, { start: 1000, end: 2000 });
  assert.equal(evaluate(o, s, 1280, 720, 999).visible, false);
  assert.equal(evaluate(o, s, 1280, 720, 1000).visible, true);
  assert.equal(evaluate(o, s, 1280, 720, 2000).visible, false);
  const always = makeObject('rect', {});
  assert.equal(evaluate(always, s, 1280, 720, 4000).visible, true, 'the very last frame still shows objects that run to the end');
});

test('stagger reveals parts one after another', () => {
  const s = newScene('S', 6000);
  const o = makeObject('array', {}, { props: { values: ['1', '2', '3', '4'] }, anims: [anim('stagger', 0, 2000, { step: 500 }, 'linear')] });
  const f = evaluate(o, s, 1280, 720, 750);
  assert.ok(f.parts);
  assert.ok(f.parts!(0) > f.parts!(1));
  assert.equal(f.parts!(3), 0);
  assert.equal(evaluate(o, s, 1280, 720, 2500).parts!(3), 1);
});

test('part highlights can light several parts at once (comparisons)', () => {
  const s = newScene('S', 3000);
  const o = makeObject('array', {}, { anims: [anim('highlight', 0, 1000, { index: 1 }, 'linear'), anim('highlight', 0, 1000, { index: 2 }, 'linear')] });
  const f = evaluate(o, s, 1280, 720, 500);
  assert.equal(f.partHl[1], 1);
  assert.equal(f.partHl[2], 1);
});

test('project clock: scenes back to back, frame times and counts, audio placed on scene offsets', () => {
  const d = newDoc();
  d.scenes = [newScene('A', 2000), newScene('B', 3000)];
  d.scenes[1]!.narration.push({ id: 'c', assetId: 'x', start: 500, trim: 100, duration: 4000, volume: 1 });
  assert.deepEqual(sceneStarts(d), [0, 2000]);
  assert.equal(docDuration(d), 5000);
  assert.deepEqual(locate(d, 2500), { index: 1, t: 500 });
  assert.deepEqual(locate(d, 5000), { index: 1, t: 3000 });
  assert.equal(frameTime(24, 24), 1000);
  assert.equal(frameCount(d, 24), 120);
  const [c] = audioSchedule(d);
  assert.equal(c!.at, 2500);
  assert.equal(c!.trim, 100);
  assert.equal(c!.duration, 2500, 'narration is cut at its scene’s end');
});

const host = { path: (d: string) => new Path2D(d), image: () => null };

test('every object type draws at every stage of its animations without throwing, and drawing is deterministic', () => {
  const d = newDoc();
  const s = d.scenes[0]!;
  s.duration = 3000;
  const types = Object.keys(OBJECT_DEFAULTS) as ObjectType[];
  let y = 0;
  for (const t of types) {
    if (t === 'connector') continue;
    s.objects.push(makeObject(t, { x: 20, y: (y += 20) }, { anims: [anim('fadeIn', 0, 400), anim('stagger', 0, 1200), anim('typewriter', 0, 1000), anim('draw', 0, 800), anim('highlight', 500, 800, { index: 1 }), anim('reveal', 200, 600), anim('rotate', 0, 3000, { degrees: 90 })] }));
  }
  s.objects.push(makeObject('connector', {}, { props: { from: s.objects[0]!.id, to: s.objects[1]!.id, headEnd: true } }));
  const c = createCanvas(320, 180);
  const ctx = c.getContext('2d');
  const frameAt = (t: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(320 / d.width, 180 / d.height);
    drawProject(ctx as unknown as Ctx2D, d, t, host);
    return Buffer.from(ctx.getImageData(0, 0, 320, 180).data);
  };
  for (const t of [0, 100, 600, 1500, 3000]) frameAt(t);
  assert.ok(frameAt(1234).equals(frameAt(1234)), 'the same moment draws the same pixels');
});

test('scene transitions draw both scenes during the transition', () => {
  const d = newDoc();
  d.scenes = [newScene('A', 1000), newScene('B', 1000)];
  d.scenes[0]!.background = '#ff0000';
  d.scenes[1]!.background = '#0000ff';
  d.scenes[1]!.transition = { type: 'fade', duration: 400 };
  const c = createCanvas(64, 36);
  const ctx = c.getContext('2d');
  const px = (T: number) => {
    ctx.setTransform(64 / d.width, 0, 0, 36 / d.height, 0, 0);
    drawProject(ctx as unknown as Ctx2D, d, T, host);
    return [...ctx.getImageData(32, 18, 1, 1).data.slice(0, 3)];
  };
  assert.deepEqual(px(500), [255, 0, 0]);
  const mid = px(1200);
  assert.ok(mid[0]! > 40 && mid[2]! > 40, `mid-transition blends: ${mid}`);
  assert.deepEqual(px(1600), [0, 0, 255]);
});

test('step-through player: a pause before each group of animations, teacher marks replace them, the end is last', async () => {
  const { stepPoints, autoSteps } = await import('../engine/index.js');
  const d = newDoc();
  d.scenes = [newScene('A', 6000), newScene('B', 2000)];
  d.scenes[0]!.objects.push(makeObject('code', {}, { anims: [anim('fadeIn', 300, 400), anim('highlight', 2000, 1000, { index: 0 }), anim('highlight', 2100, 900, { index: 1 }), anim('highlight', 4000, 1000, { index: 2 })] }));
  assert.deepEqual(autoSteps(d.scenes[0]!), [300, 2000, 4000], 'groups closer than 350 ms are one step');
  assert.deepEqual(stepPoints(d).map((p) => p.T), [300, 2000, 4000, 6000, 8000]);
  d.scenes[0]!.steps = [3000];
  assert.deepEqual(stepPoints(d).map((p) => p.T), [3000, 6000, 8000]);
});
