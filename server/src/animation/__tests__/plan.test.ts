/** "Follow my description": the plan builder and the rule-based repair of what the AI returns. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFromPlan, facts, generate, repairScene, scenePlan, splitDescription } from '../engine/index.js';
import { checkDoc } from '../schema.js';

test('descriptions split into the teacher’s scenes', () => {
  assert.equal(splitDescription('Scene 1: box age 21. Scene 2: age becomes 22').length, 2);
  assert.equal(splitDescription('1. a flowchart\n2. an array').length, 2);
  assert.equal(splitDescription('just one idea here').length, 1);
});

test('facts: assignments, changes, lists and highlights — English and Tanglish', () => {
  const en = facts('show age = 21, then age changes to 22; marks = [80, 92, 75], highlight index 1');
  assert.deepEqual(en.assigns.map((a) => `${a.name}=${a.value}`), ['age=21', 'marks=[80, 92, 75]']);
  assert.deepEqual(en.changes, [{ name: 'age', value: '22' }]);
  assert.deepEqual(en.lists, [['80', '92', '75']]);
  assert.deepEqual(en.hl, [2]);
  const ta = facts('apram age 22 aa change aagum, second value highlight pannu');
  assert.deepEqual(ta.changes, [{ name: 'age', value: '22' }]);
  assert.deepEqual(ta.hl, [2]);
});

test('repair: what the teacher wrote is always there, mangled values are cleaned, split arrays are merged', () => {
  const t = 'code age = 21, then age changes to 22. marks = [80, 92, 75], highlight index 1';
  const items = repairScene({ title: 's', narration: 'n', items: [{ kind: 'variable', name: 'age', value: '{old_value}', then: 'then 22' }, { kind: 'array', label: 'marks', highlight: [2] }, { kind: 'array', items: ['80', '92', '75'] }] }, t).items;
  const v = items.find((i) => i.kind === 'variable')!;
  assert.equal(v.value, '21');
  assert.equal(v.then, '22');
  assert.ok(items.find((i) => i.kind === 'code')!.code!.includes('age = 22'));
  const arrays = items.filter((i) => i.kind === 'array');
  assert.equal(arrays.length, 1);
  assert.deepEqual(arrays[0]!.highlight, [2]);
});

test('a plan with every kind of item builds a valid document; bad items are dropped, not saved', () => {
  const plan = scenePlan.parse({
    title: 'All kinds',
    summary: 'Everything',
    scenes: [
      { title: 'One', narration: 'Hello.', items: [{ kind: 'text', text: 'Hi' }, { kind: 'bullets', items: ['a', 'b'] }, { kind: 'code', code: 'x = 1', highlight: [1] }, { kind: 'variable', name: 'x', value: '1', then: '2' }, { kind: 'arrow', from: 3, to: 4 }, { kind: 'explode' }] },
      { title: 'Two', items: [{ kind: 'array', items: ['1', '2'], highlight: [2] }, { kind: 'linkedlist', items: ['1', '2'] }, { kind: 'stack', items: ['a'] }, { kind: 'queue', items: ['a', 'b'] }, { kind: 'memory', label: 'p', value: '0x1' }] },
      { title: 'Three', items: [{ kind: 'start_end', text: 'Start' }, { kind: 'decision', text: 'x > 1?' }, { kind: 'process', text: 'Do' }, { kind: 'table', rows: [['a', 'b'], ['1', '2']] }, { kind: 'chart', data: [{ label: 'a', value: 1 }, { label: 'b', value: 2 }] }, { kind: 'timeline', items: ['1990: a', '2000: b'] }] },
      { title: 'Four', items: [{ kind: 'steps', items: ['a', 'b'] }, { kind: 'callout', text: 'Key idea' }] },
    ],
  });
  assert.equal(plan.scenes[0]!.items.length, 5, 'the unknown kind was dropped');
  const r = generate({ title: 'All kinds', topic: '', level: 'BEGINNER', codeLanguage: 'python', durationSec: 60, aspect: '16:9', theme: 'paper', plan });
  assert.equal(r.template, 'plan');
  const c = checkDoc(r.doc, 300);
  assert.ok(c.ok, JSON.stringify(!c.ok && c.issues));
  // The changing variable: the old box ends where the new one starts.
  const objs = r.doc.scenes[1]!.objects.filter((o) => o.type === 'variable');
  assert.equal(objs.length, 2);
  assert.equal(objs[0]!.end, objs[1]!.start);
  assert.equal(objs[1]!.props.value, '2');
  // Everything fits on the stage.
  for (const s of r.doc.scenes) for (const o of s.objects) if (o.type !== 'connector') assert.ok(o.x >= 0 && o.y >= 0 && o.x + o.w <= r.doc.width + 1 && o.y + o.h <= r.doc.height + 1, `${s.name}/${o.name} off the stage`);
  assert.ok(buildFromPlan);
});
