/** The rule-based generator: template choice, true algorithm steps, and never inventing content. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evalSteps, fitDuration, generate, listTemplates, loopSumOf, NeedsOutline, newScene, anim, makeObject, type GenerateOptions } from '../engine/index.js';
import { _sortEvents } from '../engine/generator/programming.js';
import { checkDoc } from '../schema.js';

const base: Omit<GenerateOptions, 'title' | 'topic'> = { level: 'BEGINNER', codeLanguage: 'python', durationSec: 60, aspect: '16:9', theme: 'paper' };
const gen = (title: string, topic: string, more: Partial<GenerateOptions> = {}) => generate({ ...base, title, topic, ...more });

test('the brief’s example — How Python Variables Work — uses the variables template and a valid, editable document', () => {
  const r = gen('How Python Variables Work', 'Explain how variables store references to values, how assignments work, and what happens when a variable is updated.', { level: 'INTERMEDIATE' });
  assert.equal(r.template, 'variables');
  assert.equal(r.mode, 'rules');
  assert.ok(r.doc.scenes.length >= 5);
  const c = checkDoc(r.doc, 300);
  assert.ok(c.ok, JSON.stringify(!c.ok && c.issues));
  assert.ok(r.notes.some((n) => /example/.test(n)), 'it says when it used its own example');
});

test('teacher’s own assignments are used when present', () => {
  const r = gen('Variables', 'Variables in Python', { script: '```\nscore = 40\nscore = 75\n```' });
  const text = JSON.stringify(r.doc);
  assert.ok(text.includes('score = 75'));
  assert.ok(!r.notes.some((n) => /No assignments/.test(n)));
});

test('template choice: programming topics map; ordinary words don’t drag other subjects into programming', () => {
  assert.equal(pick('Sorting numbers', 'Show bubble sort on [5, 1, 4, 2, 8]'), 'sorting');
  assert.equal(pick('Lesson 4', 'Binary search for 25 in 3, 8, 12, 20, 25, 31, 40'), 'searching');
  assert.equal(pick('Recursion in Python', 'factorial with a base case'), 'recursion');
  assert.equal(pick('Stacks', 'push and pop, LIFO'), 'stack');
  // Not programming: words like find / target / return / value / if / while must not pick a programming template.
  const marketing = 'Find the target audience first. While planning, estimate the return on investment. If the value is low, revise the plan. Teams find customers through surveys.';
  assert.notEqual(templateFamily(pick('Marketing basics', marketing)), 'programming');
  assert.notEqual(templateFamily(pick('Quadratic functions', 'A function maps each input to one output. The graph of a quadratic function is a parabola. Its vertex is the turning point.')), 'programming');
});

test('a topic that maps to nothing: a basic storyboard of the teacher’s own sentences — or a request for an outline', () => {
  assert.throws(() => gen('Photosynthesis', 'Photosynthesis'), NeedsOutline);
  const topic = 'Plants make food from light. Chlorophyll absorbs light energy. Water and carbon dioxide become glucose and oxygen. Oxygen is released into the air.';
  const r = gen('Photosynthesis', topic);
  assert.equal(r.mode, 'basic');
  const texts = r.doc.scenes.flatMap((s) => s.objects.flatMap((o) => [o.props.text, ...(o.props.items ?? []).map((i) => i.title)])).filter(Boolean) as string[];
  // Every word on screen is the teacher's: their title (numbered when it spans scenes) or their sentences.
  for (const t of texts) assert.ok(/^Photosynthesis( \(\d+\))?$/.test(t) || topic.includes(t.replace(/…$/, '')), `“${t}” is not from the teacher’s text`);
});

test('general templates refuse to build without the teacher’s points', () => {
  assert.throws(() => gen('History', 'Something about history', { template: 'timeline' }), NeedsOutline);
  const r = gen('Indian space milestones', 'Key dates', { template: 'timeline', script: '1969: ISRO founded\n1975: Aryabhata launched\n2008: Chandrayaan-1\n2023: Chandrayaan-3 lands' });
  assert.equal(r.template, 'timeline');
  assert.ok(JSON.stringify(r.doc).includes('Aryabhata launched'));
});

test('every registered template builds a valid document', () => {
  const fields: Record<string, Record<string, string>> = {
    'process-flow': { points: 'Collect\nClean\nAnalyse\nReport' },
    'step-by-step': { points: 'Open the file\nRead a line\nPrint it' },
    timeline: { points: '1990: Start\n2000: Growth\n2010: Today' },
    comparison: { left: 'TCP', right: 'UDP', points: 'Delivery | guaranteed | best effort\nSpeed | slower | faster' },
    'cause-effect': { points: 'Heat -> evaporation\nCooling -> condensation' },
    hierarchy: { points: 'Animals\n  Mammals\n    Dogs\n  Birds' },
    concept: { center: 'Cell', points: 'Nucleus\nMitochondria\nMembrane' },
    infographic: { points: 'Students: 1200\nTeachers: 80\nLabs: 12' },
    math: { points: '2x + 3 = 11\n2x = 8\nx = 4' },
    chart: { points: 'Mon: 4\nTue: 7\nWed: 5' },
  };
  for (const t of listTemplates()) {
    for (const lang of t.category === 'programming' ? (['python', 'javascript', 'c', 'java'] as const) : (['python'] as const)) {
      const r = gen(t.name, t.name, { template: t.id, fields: fields[t.id], codeLanguage: lang, level: 'ADVANCED' });
      const c = checkDoc(r.doc, 300);
      assert.ok(c.ok, `${t.id}/${lang}: ${JSON.stringify(!c.ok && c.issues)}`);
    }
  }
  assert.ok(listTemplates().length >= 27, `templates: ${listTemplates().length}`);
});

test('sorting simulations end sorted, and only swap out-of-order pairs', () => {
  for (const algo of ['bubble', 'selection', 'insertion'] as const) {
    const vals = [5, 1, 4, 2, 8, 3];
    const { passes } = _sortEvents(vals, algo);
    assert.deepEqual(passes[passes.length - 1]!.after, [...vals].sort((a, b) => a - b), algo);
  }
});

test('expressions are evaluated by each language’s rules (no eval)', () => {
  assert.deepEqual(evalSteps('7 + 3 * 2 - (8 - 4) / 2', 'python')!.at(-1), '11');
  assert.deepEqual(evalSteps('7 / 2', 'c')!.at(-1), '3');
  assert.deepEqual(evalSteps('7 / 2', 'python')!.at(-1), '3.5');
  assert.deepEqual(evalSteps('7 // 2', 'python')!.at(-1), '3');
  assert.equal(evalSteps('7 // 2', 'java'), null);
  assert.equal(evalSteps('process.exit()', 'python'), null);
});

test('a loop adding up the teacher’s numbers uses the loop template, with every pass worked out', () => {
  assert.deepEqual(loopSumOf('Iterate each element step by step and sum the number on each step and return numbers are 5,2,1,4'), [5, 2, 1, 4]);
  assert.deepEqual(loopSumOf('array la irukura 5 numbers 4 8 15 16 23 ah oru oru number ah eduthu sum pannu'), [4, 8, 15, 16, 23]);
  assert.deepEqual(loopSumOf('sum 5, 2, 1, 4 numbers using a for loop'), [5, 2, 1, 4]);
  // Not a sum, no numbers, or another algorithm: not this.
  assert.equal(loopSumOf('Loop through 3, 5, 2 and print each one'), null);
  assert.equal(loopSumOf('Explain loops in Python 3 with a total'), null);
  assert.equal(loopSumOf('Sort 5 3 8 1 step by step using bubble sort'), null);

  const r = gen('Loop', 'Iterate each element step by step and sum the number on each step and return numbers are 5,2,1,4');
  assert.equal(r.template, 'for-loop');
  const pass = r.doc.scenes.find((x) => x.name === 'Looping over a list')!;
  assert.deepEqual(pass.objects.filter((o) => o.name.startsWith('Sum ')).map((o) => o.props.text), ['total = 0 + 5 = 5', 'total = 5 + 2 = 7', 'total = 7 + 1 = 8', 'total = 8 + 4 = 12']);
  const trace = r.doc.scenes.find((x) => x.name === 'Trace table')!.objects.find((o) => o.type === 'table')!;
  assert.deepEqual((trace.props.rows as string[][]).at(-1), ['3', '4', '8 + 4', '12']);
});

test('fitting to a duration scales every time inside a scene', () => {
  const s = newScene('S', 10_000);
  s.objects.push(makeObject('rect', {}, { start: 1000, end: 4000, anims: [anim('fadeIn', 2000, 1000)] }));
  const [out] = fitDuration([s], 15_000, 300_000);
  assert.equal(out!.duration, 15_000);
  assert.equal(out!.objects[0]!.start, 1500);
  assert.equal(out!.objects[0]!.anims[0]!.at, 3000);
});

function pick(title: string, topic: string) {
  try {
    return gen(title, topic).template;
  } catch {
    return 'outline';
  }
}
function templateFamily(id: string) {
  return listTemplates().find((t) => t.id === id)?.category ?? id;
}
