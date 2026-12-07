import test from 'node:test';
import assert from 'node:assert/strict';
import { MATCHUP_SLOTS, expectedMatchups, pairsFromRows, savedVersion, toSlots, validatePairings } from '../lib/matchupRules.mjs';

const ids = [1, 2, 3, 4, 5, 6, 7, 8];
const both = (a, b) => [{ fantasy_team_id: a, opponent_fantasy_team_id: b }, { fantasy_team_id: b, opponent_fantasy_team_id: a }];
// Christmas Round 2, 2026, as saved: AS-MB, BJ-SL, John B-Len, DD-Brandon.
const round2 = [...both(1, 4), ...both(2, 3), ...both(5, 7), ...both(6, 8)];

test('saved rows become one pair per matchup, both directions counted once', () => {
  assert.deepEqual(pairsFromRows(round2), [[1, 4], [2, 3], [5, 7], [6, 8]]);
  assert.deepEqual(pairsFromRows([{ fantasy_team_id: 4, opponent_fantasy_team_id: 1 }]), [[1, 4]], 'a one-sided row still shows');
});

test('the save version is the rows ordered by team, as the database function compares them', () => {
  assert.deepEqual(savedVersion(round2), [[1, 4], [2, 3], [3, 2], [4, 1], [5, 7], [6, 8], [7, 5], [8, 6]]);
  assert.deepEqual(savedVersion([]), []);
});

test('the panel starts from saved pairings, else the fixed regular schedule, else empty', () => {
  assert.deepEqual(expectedMatchups({ seasonType: 'christmas', week: 2, rows: round2, teamIds: ids }), { source: 'saved', pairs: [[1, 4], [2, 3], [5, 7], [6, 8]] });
  const week1 = expectedMatchups({ seasonType: 'regular', week: 1, rows: [], teamIds: ids });
  assert.equal(week1.source, 'schedule');
  assert.deepEqual(week1.pairs, [[1, 3], [2, 6], [4, 5], [7, 8]]);
  for (const [seasonType, week] of [['christmas', 3], ['regular', 15], ['playoffs', 1]]) {
    assert.deepEqual(expectedMatchups({ seasonType, week, rows: [], teamIds: ids }), { source: 'none', pairs: [] });
  }
});

test('slots always number four, padded with empty ones', () => {
  const slots = toSlots([[1, 4]]);
  assert.equal(slots.length, MATCHUP_SLOTS);
  assert.deepEqual(slots, [{ a: 1, b: 4 }, { a: null, b: null }, { a: null, b: null }, { a: null, b: null }]);
});

test('valid slots, including empty ones for unpaired teams, give the complete pairs', () => {
  assert.deepEqual(validatePairings(toSlots([[1, 4], [2, 3]]), ids), { errors: [], pairs: [[1, 4], [2, 3]] });
  assert.deepEqual(validatePairings([{ a: '5', b: '7' }, { a: '', b: '' }], ids), { errors: [], pairs: [[5, 7]] });
  assert.deepEqual(validatePairings(toSlots([]), ids), { errors: [], pairs: [] });
});

test('half-filled, self, unknown and repeated teams are refused with nothing to save', () => {
  const codes = new Map([[1, 'AS'], [4, 'MB']]);
  for (const [slots, pattern] of [
    [[{ a: 1, b: null }], /both teams/],
    [[{ a: 2, b: 2 }], /itself/],
    [[{ a: 1, b: 9 }], /unknown/],
    [[{ a: 'x', b: 2 }], /unknown/],
    [[{ a: 1, b: 4 }, { a: 4, b: 2 }], /MB is already in matchup 1/],
    [toSlots([[1, 2], [3, 4], [5, 6], [7, 8]]).concat({ a: null, b: null }), /at most four/],
    ['not a list', /at most four/]
  ]) {
    const result = validatePairings(slots, ids, codes);
    assert.match(result.errors.join(' '), pattern);
    assert.deepEqual(result.pairs, []);
  }
});
