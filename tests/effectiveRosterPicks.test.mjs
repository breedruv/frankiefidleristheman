import test from 'node:test';
import assert from 'node:assert/strict';
import { picksForTeam } from '../lib/effectiveRoster.mjs';

const teams = [{ fantasy_team_id: 1, short_code: 'AS' }, { fantasy_team_id: 2, short_code: 'BJ' }];
const picks = [
  { player_id: 10, team_code: 'AS', drafted_position: 'C' },
  { player_id: 11, team_code: 'AS', drafted_position: 'G' },
  { player_id: 20, team_code: 'BJ', drafted_position: 'F' }
];

test('without trades a team keeps its drafted players', () => {
  assert.deepEqual(picksForTeam(picks, [], teams, 'AS', '2026-12-31').map((p) => p.player_id), [10, 11]);
});

test('a traded-away player leaves and a received player arrives', () => {
  const moves = [
    { id: 1, player_id: 11, to_team_id: 2, move_date: '2026-12-10' },
    { id: 2, player_id: 20, to_team_id: 1, move_date: '2026-12-10' }
  ];
  assert.deepEqual(picksForTeam(picks, moves, teams, 'AS', '2026-12-31').map((p) => p.player_id), [10, 20]);
});

test('a trade after the window end does not count yet', () => {
  const moves = [{ id: 1, player_id: 11, to_team_id: 2, move_date: '2027-01-05' }];
  assert.deepEqual(picksForTeam(picks, moves, teams, 'AS', '2026-12-31').map((p) => p.player_id), [10, 11]);
});

test('the team code matches however it is written (A/S, as)', () => {
  assert.equal(picksForTeam(picks, [], [{ fantasy_team_id: 1, short_code: 'A/S' }], 'as', '2026-12-31').length, 2);
});

test('an empty team list falls back to the draft owner', () => {
  assert.deepEqual(picksForTeam(picks, [], [], 'AS', '2026-12-31').map((p) => p.player_id), [10, 11]);
});
