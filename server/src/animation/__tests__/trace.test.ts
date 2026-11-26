/** The step-by-step Python run (engine/generator/trace): true output, the working shown, refusals, and valid scenes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, asksForProgram, generate, newDoc, PyError, recipeFor, standardRecipe, themeOf, tracePython, traceScenes, wantsNoCode } from '../engine/index.js';
import { checkDoc } from '../schema.js';

const out = (code: string) => tracePython(code).output.join('\n');

test('programs print what CPython prints', () => {
  // Each expected output was checked against CPython 3.
  assert.equal(out("numbers = [5, 2, 1, 4]\nproduct = 1\nfor n in numbers:\n    product *= n\nprint('Product:', product)"), 'Product: 40');
  assert.equal(out("marks = [78, 85, 92, 66]\ntotal = 0\nfor m in marks:\n    total += m\navg = total / len(marks)\nprint(f'Average: {avg:.2f}')\nprint(avg)"), 'Average: 80.25\n80.25');
  assert.equal(out('def factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)\n\nprint(factorial(5))'), '120');
  assert.equal(out("a, b = 0, 1\nfor _ in range(8):\n    print(a, end=' ')\n    a, b = b, a + b\nprint()"), '0 1 1 2 3 5 8 13 ');
  assert.equal(out("arr = [5, 1, 4, 2]\nn = len(arr)\nfor i in range(n):\n    for j in range(0, n - i - 1):\n        if arr[j] > arr[j + 1]:\n            arr[j], arr[j + 1] = arr[j + 1], arr[j]\nprint(arr)"), '[1, 2, 4, 5]');
  assert.equal(out("words = 'the cat and the hat'.split()\ncounts = {}\nfor w in words:\n    counts[w] = counts.get(w, 0) + 1\nprint(counts)"), "{'the': 2, 'cat': 1, 'and': 1, 'hat': 1}");
  assert.equal(out('print(7 / 2, 7 // 2, -7 // 2, -7 % 3, 7 % -3, 6 / 2, 2 ** 10, 2 ** -1)'), '3.5 3 -4 2 -2 3.0 1024 0.5');
  assert.equal(out("print(round(2.5), round(3.5), round(2.675, 2), round(7 / 3, 3))"), '2 4 2.67 2.333');
  assert.equal(out("print(0.1 + 0.2, 1e16, 1e-5, 2.0, 1 / 3, float('3.5'), int('42') + 1)"), '0.30000000000000004 1e+16 1e-05 2.0 0.3333333333333333 3.5 43');
  assert.equal(out("print('%.2f and %d and %s' % (3.14159, 7, 'hi'))\nprint('{} + {} = {}'.format(2, 3, 2 + 3))"), '3.14 and 7 and hi\n2 + 3 = 5');
  assert.equal(out("names = ['Asha', 'Ravi']\nmarks = [90, 85]\nfor n, m in zip(names, marks):\n    print(f'{n:<6}|{m:>4}')"), 'Asha  |  90\nRavi  |  85');
  assert.equal(out('f = 1\nfor i in range(1, 26):\n    f *= i\nprint(f)'), '15511210043330985984000000');
});

test('every step says what it worked out, with the list item in focus', () => {
  const t = tracePython('nums = [5, 2, 1, 4]\nproduct = 1\nfor n in nums:\n    product = product * n\nprint(product)');
  const texts = t.steps.map((s) => s.text);
  assert.deepEqual(
    texts.filter((x) => x.startsWith('product =')),
    ['product = 1', 'product = 1 × 5 = 5', 'product = 5 × 2 = 10', 'product = 10 × 1 = 10', 'product = 10 × 4 = 40'],
  );
  assert.equal(texts.at(-1), 'Output: 40');
  const third = t.steps.filter((s) => s.kind === 'loop')[2]!;
  assert.equal(third.text, 'Pass 3 of 4: n = 1');
  assert.deepEqual(third.focus, { name: 'nums', index: 2 });
  assert.equal(third.vars.find((v) => v.name === 'product')!.text, '10');

  const cond = tracePython('n = 8\nif n % 2 == 0:\n    print("even")').steps[1]!;
  assert.equal(cond.text, '8 % 2 == 0 is True');
  const rec = tracePython('def f(n):\n    if n == 0:\n        return 1\n    return n * f(n - 1)\nprint(f(3))').steps.filter((s) => s.kind === 'return').map((s) => s.text);
  assert.deepEqual(rec, ['f(0) returns 1', 'f(1) returns 1 × 1 = 1', 'f(2) returns 2 × 1 = 2', 'f(3) returns 3 × 2 = 6']);
});

test('what it can’t run is refused with a plain reason', () => {
  const refuses = (code: string, kind: PyError['kind']) =>
    assert.throws(
      () => tracePython(code),
      (e: unknown) => e instanceof PyError && e.kind === kind,
    );
  refuses('import math\nprint(math.sqrt(4))', 'unsupported');
  refuses('class A:\n    pass', 'unsupported');
  refuses('x = input()', 'runtime');
  refuses('print(1 / 0)', 'runtime');
  refuses('while True:\n    x = 1', 'limit');
  refuses('for i in range(3)\n    print(i)', 'syntax');
  refuses('x = [1, 2]\nprint(x[5])', 'runtime');
});

test('a traced program becomes valid scenes, one pause point per step', () => {
  const code = 'nums = [3, 8, 1, 6]\ncount = 0\nfor n in nums:\n    if n % 2 == 0:\n        count += 1\nprint("Even:", count)';
  const trace = tracePython(code);
  const doc = newDoc('16:9', 'paper');
  const input = { title: 'Count the even numbers', topic: '', script: null, level: 'BEGINNER' as const, codeLanguage: 'python' as const, durationSec: 60 };
  const ctx = { input, a: analyze(input), theme: themeOf('paper'), W: doc.width, H: doc.height, fields: {}, note: () => undefined };
  const scenes = traceScenes(ctx, { title: 'Count the even numbers', summary: 'Counts the even numbers in a list.', code }, trace);
  assert.deepEqual(
    scenes.map((s) => s.name),
    ['Title', 'The program', 'Running it', 'Trace table', 'Result'],
  );
  const run = scenes[2]!;
  assert.equal(run.steps!.length, trace.steps.length - 1);
  assert.ok(run.objects.some((o) => o.type === 'array' && (o.props.values as string[]).join() === '3,8,1,6'));
  assert.ok(run.objects.some((o) => o.type === 'callout' && o.props.text === 'count = 1 + 1 = 2'));

  const r = generate({ ...input, aspect: '16:9', theme: 'paper', program: { title: 'Count the even numbers', summary: 'Counts the even numbers.', code, trace } });
  assert.equal(r.template, 'program');
  assert.ok(checkDoc(r.doc, 300).ok);
});

test('requests with something to work out go to the program writer; plain concepts don’t', () => {
  assert.ok(asksForProgram('Iterate each element and multiply them, numbers are 5,2,1,4'));
  assert.ok(asksForProgram('Factorial of 5 using a loop'));
  assert.ok(asksForProgram('oru oru number ah eduthu perukku: 2 3 4'));
  assert.ok(asksForProgram('Convert 13 to binary step by step'));
  assert.ok(asksForProgram("how many letters in 'banana'"));
  assert.ok(!asksForProgram('Explain what object oriented programming is'));
  assert.ok(!asksForProgram('How does the internet work'));
});

test('without the AI, common requests are written by the rules and run — never an unrelated template', () => {
  const run = (ask: string) => {
    const r = recipeFor(ask);
    assert.ok(r, ask);
    return { id: r.id, out: tracePython(r.code).output.join(' / ') };
  };
  assert.deepEqual(run('Get the number two numbers 0 1 and start fibonacci series n = 10 first 10 series give using loop iterate and show step by step'), { id: 'fibonacci', out: '[0, 1, 1, 2, 3, 5, 8, 13, 21, 34]' });
  assert.deepEqual(run('factorial of 6'), { id: 'factorial', out: '6! = 720' });
  assert.deepEqual(run('oru oru number ah eduthu perukku: 2 3 4'), { id: 'product', out: 'Product: 24' });
  assert.deepEqual(run('intha numbers la periya number kandupidi 4 9 2 7'), { id: 'largest', out: 'Largest: 9' });
  assert.deepEqual(run('10 20 30 40 sarasari kandupidi'), { id: 'average', out: 'Average: 25.0' });
  assert.deepEqual(run('100 la irunthu 5, 10, 15 ah ovvonna kazhi'), { id: 'subtract', out: 'Result: 70' });
  assert.deepEqual(run('gcd of 84 and 36'), { id: 'gcd', out: 'GCD: 12' });
  assert.equal(recipeFor('Explain what a loop is'), null);

  // The rules alone (no AI): the Fibonacci program, not the for-loop template's demo.
  const g = generate({ title: 'Fibonacci Series', topic: 'start fibonacci series n = 10 using loop', script: '0 1 2', level: 'BEGINNER', codeLanguage: 'python', durationSec: 90, aspect: '16:9', theme: 'paper' });
  assert.equal(g.template, 'program:fibonacci');
  assert.ok(checkDoc(g.doc, 300).ok);
  // A plain loop sum still uses the loop template.
  assert.equal(generate({ title: 'Loop', topic: 'Iterate each element step by step and sum the number on each step and return numbers are 5,2,1,4', script: null, level: 'BEGINNER', codeLanguage: 'python', durationSec: 90, aspect: '16:9', theme: 'paper' }).template, 'for-loop');
});

test('"no code": the steps in boxes and words, and no code anywhere', () => {
  for (const ask of ['fibonacci 8 terms, no code', 'show it without any code', 'code venam, just animate', "don't show the code", 'code illama step by step', 'code-free please']) assert.ok(wantsNoCode(ask), ask);
  for (const ask of ['fibonacci 8 terms', 'code venum', 'show the code and the output']) assert.ok(!wantsNoCode(ask), ask);

  const base = { level: 'BEGINNER' as const, codeLanguage: 'python' as const, durationSec: 90, aspect: '16:9' as const, theme: 'paper' as const, noCode: true };
  const noCodeIn = (doc: { scenes: Array<{ name: string; objects: Array<{ type: string }> }> }) => doc.scenes.every((sc) => sc.name !== 'The program' && sc.objects.every((o) => o.type !== 'code'));

  // The AI's program: run, but not shown — the bar says each step in words.
  const code = 'nums = [3, 8, 1, 6]\ncount = 0\nfor n in nums:\n    if n % 2 == 0:\n        count += 1\nprint("Even:", count)';
  const trace = tracePython(code);
  const p = generate({ ...base, title: 'Even numbers', topic: 'count the even numbers in 3, 8, 1, 6, no code', script: null, program: { title: 'Even numbers', summary: 'Counts the even numbers.', code, trace } });
  assert.ok(noCodeIn(p.doc));
  const said = p.doc.scenes.flatMap((sc) => sc.objects.filter((o) => o.type === 'callout').map((o) => o.props.text));
  assert.ok(said.includes('remainder of 8 ÷ 2 = 0 — yes'));
  assert.ok(said.includes('count = 0 + 1 = 1'));
  assert.ok(!said.some((t) => /%|==|\bTrue\b|Output:/.test(String(t))));
  assert.ok(checkDoc(p.doc, 300).ok);

  // The rules' own programs, and a programming template that is all code boxes: no code either.
  assert.ok(noCodeIn(generate({ ...base, title: 'Fibonacci', topic: 'fibonacci series first 8 terms, no code', script: null }).doc));
  assert.ok(noCodeIn(generate({ ...base, title: 'Loop', topic: 'Iterate 5, 2, 1, 4 and sum each step, no code', script: null }).doc));
  const tpl = generate({ ...base, title: 'Python variables', topic: 'how variables store values, no code', script: null, template: 'variables' });
  assert.ok(noCodeIn(tpl.doc) && checkDoc(tpl.doc, 300).ok);

  // An AI scene plan with a code item: left out, and the arrow that pointed at it dropped.
  const plan = { title: 'Variables', summary: '', scenes: [{ title: 'A box', narration: 'age holds 21.', items: [{ kind: 'code' as const, code: 'age = 21' }, { kind: 'variable' as const, name: 'age', value: '21' }, { kind: 'arrow' as const, from: 1, to: 2 }] }] };
  const fromPlan = generate({ ...base, title: 'Variables', topic: 'no code', script: null, plan });
  assert.ok(noCodeIn(fromPlan.doc) && fromPlan.doc.scenes.some((sc) => sc.objects.some((o) => o.type === 'variable')));
});

test('standard requests are built from the exact programs; ones with a twist go to the AI', () => {
  assert.equal(standardRecipe('Fibonacci series first 8 terms, code venam, step by step animate pannu')?.id, 'fibonacci');
  assert.equal(standardRecipe('Find the largest number in 3, 7, 1, 9, 4 using a loop')?.id, 'largest');
  assert.equal(standardRecipe("Count the vowels in the word 'education' without any code")?.id, 'vowels');
  for (const ask of ['Find the second largest number in 4, 9, 2, 7, 5', 'fibonacci using recursion', 'print only the even fibonacci terms up to 50', 'find the sum and average of 4, 8, 6', 'factorial of 5 using a function'])
    assert.equal(standardRecipe(ask), null, ask);
  // "First 8 terms" is exactly 8 terms.
  assert.equal(tracePython(standardRecipe('Fibonacci series first 8 terms')!.code).output.join(), '[0, 1, 1, 2, 3, 5, 8, 13]');
});
