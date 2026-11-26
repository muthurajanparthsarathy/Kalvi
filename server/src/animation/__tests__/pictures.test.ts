/** The checks a picture program's run must pass before it's animated (pictureCheck.ts) — held to the teacher's words. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tracePython } from '../engine/index.js';
import { pictureChecker } from '../pictureCheck.js';

const check = (request: string, pictures: string[], code: string) => pictureChecker(request, pictures)(tracePython(code), code);
const fruits = ['basket', 'apple', 'mango', 'banana', 'grapes', 'orange'];

test('adding a thing on every turn of a loop: the places start empty, one more each turn', () => {
  // "Each iteration one balloon" is a turn of the loop, not "each place holds one" — and the start is the list as it was
  // first made (empty), not after the first balloon went in.
  const request = '1 to 4 each iteration one balloon add pannanum. At the end people see 4 balloons';
  assert.equal(check(request, ['balloon'], "places = ['', '', '', '']\nfor i in range(len(places)):\n    places[i] = 'balloon'\nprint(places)"), null);
  assert.equal(check(request, ['balloon'], "balloons = []\nfor i in range(4):\n    balloons.append('balloon')\nprint(balloons)"), null);
  assert.equal(check('Go from 1 to 4. Every time, add a balloon in the next empty place.', ['balloon'], "places = ['', '', '', '']\nfor i in range(4):\n    places[i] = 'balloon'\nprint(places)"), null);
  // Already one there, and the request adds another each step: more at the end is what it asks.
  assert.equal(check('Start with one balloon, then add another balloon each step until there are 4', ['balloon'], "places = ['balloon', '', '', '']\nfor i in range(1, 4):\n    places[i] = 'balloon'\nprint(places)"), null);
});

test('each basket holding one still means every place is full at the start', () => {
  const r = check('5 baskets, each basket one fruit, remove the apple', fruits, "baskets = ['apple', '', 'banana', 'grapes', 'orange']\nbaskets[0] = ''\nprint(baskets)");
  assert.match(r ?? '', /each place holds one thing/);
  assert.equal(check('5 baskets, each basket one fruit, remove the apple', fruits, "baskets = ['apple', 'mango', 'banana', 'grapes', 'orange']\nfor i in range(len(baskets)):\n    if baskets[i] == 'apple':\n        baskets[i] = ''\nprint(baskets)"), null);
});

test('a move written as a copy is still caught; the real move passes', () => {
  const request = 'move the apple from the 1st basket to the empty 3rd basket';
  assert.match(check(request, fruits, "baskets = ['apple', 'mango', '']\nbaskets[2] = baskets[0]\nprint(baskets)") ?? '', /more 'apple' than at the start/);
  assert.equal(check(request, fruits, "baskets = ['apple', 'mango', '']\nbaskets[2] = baskets[0]\nbaskets[0] = ''\nprint(baskets)"), null);
});

test('nothing may be lost unless the request takes something out', () => {
  assert.match(check('swap the first and the last basket', fruits, "baskets = ['apple', 'mango', 'banana']\nbaskets[0] = baskets[2]\nprint(baskets)") ?? '', /gone/);
  assert.equal(check('swap the first and the last basket', fruits, "baskets = ['apple', 'mango', 'banana']\nbaskets[0], baskets[2] = baskets[2], baskets[0]\nprint(baskets)"), null);
});
