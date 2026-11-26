/** The server's check of project documents: what may be saved and rendered. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeObject, newDoc, type AnimationDoc } from '../engine/index.js';
import { assetIdsOf, checkDoc, migrateDoc } from '../schema.js';

const ok = (d: unknown) => checkDoc(d, 300).ok;
const withObject = (o: Record<string, unknown>) => {
  const d = newDoc() as unknown as { scenes: Array<{ objects: unknown[] }> };
  d.scenes[0]!.objects.push({ ...makeObject('rect'), ...o });
  return d;
};

test('a new document passes', () => assert.ok(ok(newDoc())));

test('unknown object types, presets, icons and colours are refused', () => {
  assert.equal(ok(withObject({ type: 'script' })), false);
  assert.equal(ok(withObject({ anims: [{ id: 'a', preset: 'explode', at: 0, delay: 0, duration: 100, easing: 'linear' }] })), false);
  assert.equal(ok(withObject({ props: { icon: 'not-an-icon' } })), false);
  assert.equal(ok(withObject({ style: { fill: 'url(javascript:alert(1))' } })), false);
  assert.equal(ok(withObject({ extra: 'field' })), false, 'unknown fields are refused, not stored');
});

test('bounds: numbers, sizes, counts and total length', () => {
  assert.equal(ok(withObject({ x: Number.POSITIVE_INFINITY })), false);
  assert.equal(ok(withObject({ props: { code: 'x'.repeat(7000) } })), false);
  const many = newDoc();
  many.scenes[0]!.objects = Array.from({ length: 251 }, () => makeObject('rect'));
  assert.equal(ok(many), false);
  const long = newDoc();
  long.scenes[0]!.duration = 301_000;
  assert.equal(ok(long), false, 'over ANIMATION_MAX_SECONDS');
  const wrongStage = { ...newDoc(), width: 4000 };
  assert.equal(ok(wrongStage), false);
});

test('connectors must name both ends; object ids must be unique', () => {
  assert.equal(ok(withObject({ type: 'connector', props: { from: 'a' } })), false);
  const d = newDoc();
  const o = makeObject('rect');
  d.scenes[0]!.objects = [o, { ...o }];
  assert.equal(ok(d), false);
});

test('version 1 documents are lifted to the current version', () => {
  const v1 = { ...newDoc(), version: 1, music: undefined, scenes: [{ ...newDoc().scenes[0], narration: undefined, audio: [{ id: 'c', assetId: 'x', start: 0, trim: 0, duration: 1000, volume: 1 }], objects: [{ ...makeObject('rect'), anims: [{ id: 'a', preset: 'fadeIn', at: 0, duration: 300, easing: 'linear' }] }] }] };
  const m = migrateDoc(v1) as AnimationDoc;
  assert.equal(m.version, 2);
  assert.equal(m.scenes[0]!.narration.length, 1);
  assert.equal(m.scenes[0]!.objects[0]!.anims[0]!.delay, 0);
  assert.ok(ok(v1));
});

test('asset ids in use are collected from images, narration and music', () => {
  const d = newDoc();
  d.scenes[0]!.objects.push(makeObject('image', {}, { props: { assetId: 'img1' } }));
  d.scenes[0]!.narration.push({ id: 'c', assetId: 'aud1', start: 0, trim: 0, duration: 100, volume: 1 });
  d.music.push({ id: 'm', assetId: 'aud2', start: 0, trim: 0, duration: 100, volume: 1 });
  assert.deepEqual([...assetIdsOf(d)].sort(), ['aud1', 'aud2', 'img1']);
});
