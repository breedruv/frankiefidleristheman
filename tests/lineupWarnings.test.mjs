import test from 'node:test';
import assert from 'node:assert/strict';
import { positionWarnings } from '../lib/lineupWarnings.mjs';

const positions = { 1: 'C', 2: 'F', 3: 'F', 4: 'G', 5: 'G', 6: 'G', 7: 'C' };
const slots = (ids) => ['C', 'F1', 'F2', 'G1', 'G2', 'T1', 'T2'].map((label, i) => ({ label, playerId: ids[i] }));

test('a correct lineup has no warnings, even with off-position tiebreakers', () => {
  assert.deepEqual(positionWarnings(slots([1, 2, 3, 4, 5, 6, 7]), positions), []);
});

test('a guard in the center slot warns', () => {
  const result = positionWarnings(slots([6, 2, 3, 4, 5, 1, 7]), positions);
  assert.deepEqual(result.map((w) => [w.slot, w.needed, w.found]), [['C', 'C', 'G']]);
});

test('empty slots and unknown players do not warn', () => {
  assert.deepEqual(positionWarnings(slots([null, 2, 3, 4, 99, '', '']), positions), []);
});

test('works with a Map and numeric ids', () => {
  const map = new Map([['1', 'F']]);
  assert.equal(positionWarnings([{ label: 'C', playerId: 1 }], map).length, 1);
});
