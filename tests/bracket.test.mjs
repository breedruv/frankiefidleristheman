import test from 'node:test';
import assert from 'node:assert/strict';
import { bracketGames, suggestionsForRound, tournamentLosses } from '../lib/bracket.mjs';

const fin = (round, a, b, winner) => ({ round, a, b, state: 'final', winner });
const byId = (games, id) => games.find((g) => g.id === id);

// The real 2026 Rounds 1-3 (starting-five points: 1v2 77-67, 3v4 72-93, 5v6 91-63, 7v8 82-78,
// 1v4 66-80, 5v7 112-106, 2v3 67-72, 6v8 71-98, 4v5 68-116, 3v7 51-49, 1v8 107-103).
const SAVED = {
  1: [[1, 2], [3, 4], [5, 6], [7, 8]],
  2: [[1, 4], [2, 3], [5, 7], [6, 8]],
  3: [[1, 8], [3, 7], [4, 5]]
};
const RESULTS = [
  fin(1, 1, 2, 1), fin(1, 3, 4, 4), fin(1, 5, 6, 5), fin(1, 7, 8, 7),
  fin(2, 1, 4, 4), fin(2, 5, 7, 5), fin(2, 2, 3, 3), fin(2, 6, 8, 8),
  fin(3, 4, 5, 5), fin(3, 3, 7, 3), fin(3, 1, 8, 1)
];

test('the real Rounds 1-3 match the saved pairings and suggest Round 4 as 1 vs 3', () => {
  const games = bracketGames({ savedPairs: SAVED, results: RESULTS });
  for (const id of ['R1-G1', 'W2-A', 'W2-B', 'L2-A', 'L2-B', 'W3', 'L3-A', 'L3-B']) {
    assert.equal(byId(games, id).state, 'decided', id);
    assert.equal(byId(games, id).saved, true, id);
  }
  const l4 = byId(games, 'L4');
  assert.deepEqual(l4.teams, [3, 1]);
  assert.equal(l4.state, 'suggested');
  assert.deepEqual(suggestionsForRound(games, 4).map((g) => g.teams), [[3, 1]]);
  assert.deepEqual(byId(games, 'L5').teams, null);
  assert.deepEqual(tournamentLosses(games), { 2: 2, 6: 2, 8: 2, 7: 2, 3: 1, 1: 1, 4: 1 });
});

test('Round 3 not final keeps Round 4 blank, with the reason', () => {
  const results = RESULTS.map((r) => (r.round === 3 && r.a === 3 ? { ...r, state: 'waiting' } : r));
  const games = bracketGames({ savedPairs: SAVED, results });
  assert.equal(byId(games, 'L3-A').state, 'waiting');
  assert.equal(byId(games, 'L4').state, 'blank');
  assert.match(byId(games, 'L4').reason, /Waiting on 3 vs 7/);
});

test('a result in review blocks only the games that depend on it', () => {
  const results = RESULTS.map((r) => (r.round === 3 && r.a === 1 ? { ...r, state: 'review' } : r));
  const games = bracketGames({ savedPairs: SAVED, results });
  assert.equal(byId(games, 'L3-B').state, 'review');
  assert.equal(byId(games, 'L4').state, 'blank');
  assert.match(byId(games, 'L4').reason, /Needs review: 8 vs 1/);
  assert.equal(byId(games, 'W3').state, 'decided');
});

test('a saved pairing that differs from the bracket is flagged and never rewritten', () => {
  const saved = { ...SAVED, 2: [[1, 4], [2, 3], [5, 6], [7, 8]] };
  const games = bracketGames({ savedPairs: saved, results: RESULTS });
  assert.equal(byId(games, 'W2-B').state, 'differs');
  assert.match(byId(games, 'W2-B').reason, /differs from the bracket/);
  assert.equal(byId(games, 'W3').state, 'blank');
});

test('a changed feeder winner flags the already-saved later pairing, not rewrite it', () => {
  const results = RESULTS.map((r) => (r.round === 1 && r.a === 1 ? { ...r, winner: 2 } : r));
  const games = bracketGames({ savedPairs: SAVED, results });
  assert.equal(byId(games, 'W2-A').state, 'differs');
});

test('later rounds: Round 4 to the final, winners-bracket champion wins Round 6 so Round 7 is not needed', () => {
  const saved = { ...SAVED, 4: [[3, 1]], 5: [[4, 3]], 6: [[5, 4]] };
  const results = [...RESULTS, fin(4, 3, 1, 3), fin(5, 4, 3, 4), fin(6, 5, 4, 5)];
  const games = bracketGames({ savedPairs: saved, results });
  assert.deepEqual(byId(games, 'L5').teams, [4, 3]);
  assert.deepEqual(byId(games, 'F6').teams, [5, 4]);
  assert.equal(byId(games, 'F7').state, 'not-needed');
});

test('Round 7 is needed only when the one-loss team beats the champion in Round 6', () => {
  const saved = { ...SAVED, 4: [[3, 1]], 5: [[4, 3]], 6: [[5, 4]] };
  const results = [...RESULTS, fin(4, 3, 1, 3), fin(5, 4, 3, 4), fin(6, 5, 4, 4)];
  const games = bracketGames({ savedPairs: saved, results });
  assert.deepEqual(byId(games, 'F7').teams, [5, 4]);
  assert.equal(byId(games, 'F7').state, 'suggested');
});

test('input order does not matter', () => {
  const a = bracketGames({ savedPairs: SAVED, results: RESULTS });
  const b = bracketGames({ savedPairs: SAVED, results: [...RESULTS].reverse().map((r) => ({ ...r, a: r.b, b: r.a })) });
  assert.deepEqual(a, b);
});

import { addSuggestedPairs } from '../lib/matchupRules.mjs';

test('adding suggestions keeps every existing pairing and only fills free slots with unpaired teams', () => {
  const slots = [{ a: 1, b: 3 }, { a: 2, b: 4 }, { a: null, b: null }, { a: null, b: null }];
  const out = addSuggestedPairs(slots, [[1, 2], [3, 4], [5, 6], [7, 8]]);
  assert.deepEqual(out, [{ a: 1, b: 3 }, { a: 2, b: 4 }, { a: 5, b: 6 }, { a: 7, b: 8 }]);
  assert.deepEqual(slots[2], { a: null, b: null }, 'the input is not changed');
  assert.deepEqual(addSuggestedPairs(out, [[5, 6]]), out, 'a pairing already there is not added twice');
  assert.deepEqual(addSuggestedPairs([{ a: 1, b: 2 }, { a: null, b: null }], [[1, 2], [3, 4]]), [{ a: 1, b: 2 }, { a: 3, b: 4 }]);
});

import { partsByTeam } from '../lib/bracket.mjs';
import { decideFromParts } from '../lib/matchupResults.mjs';

test('provisional parts follow the recorder: a missing box score is review, never a completed zero', () => {
  const rows = (team, states) => states.map((state, i) => ({ fantasy_team_id: team, part: i < 5 ? 'starters' : i === 5 ? 't1' : 't2', points: state === 'final' ? 16 : 0, state }));
  const parts = partsByTeam([
    ...rows(1, ['final', 'final', 'final', 'final', 'final', 'final', 'final']),
    ...rows(2, ['final', 'final', 'final', 'final', 'missing', 'final', 'final']),
    ...rows(3, ['final', 'final', 'final', 'final', 'waiting', 'final', 'final']),
    ...rows(4, ['final', 'final', 'final', 'final', 'no_game', 'final', 'final'])
  ]);
  assert.equal(parts.get(2).starters.state, 'review');
  assert.equal(parts.get(3).starters.state, 'waiting');
  assert.equal(parts.get(4).starters.state, 'final', 'no game after the window ended is a completed zero');
  assert.deepEqual(decideFromParts({ team: 1, ...parts.get(1) }, { team: 2, ...parts.get(2) }), { status: 'review', review_reason: 'Missing or stale starters data' });
  assert.deepEqual(decideFromParts({ team: 1, ...parts.get(1) }, { team: 4, ...parts.get(4) }).winner, 1);
});
