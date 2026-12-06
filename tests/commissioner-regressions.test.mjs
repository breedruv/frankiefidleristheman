import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveOwners, rosterFor } from '../lib/effectiveRoster.mjs';
import { SLOTS, gamesInWindow, validateLineup } from '../lib/lineupRules.mjs';
import { firstTipOff, lockState } from '../lib/windowLock.mjs';

const teams = [
  { fantasy_team_id: 1, short_code: 'AS' },
  { fantasy_team_id: 2, short_code: 'BJ' },
  { fantasy_team_id: 3, short_code: 'SL' }
];

function validLineup() {
  const entries = SLOTS.map((def, i) => ({ slot: def.slot, playerId: i + 1, gm: '' }));
  const players = new Map(SLOTS.map((def, i) => [i + 1, {
    collegeTeamId: 100,
    letters: new Set(def.letter ? [def.letter] : [])
  }]));
  return { entries, players, rosterIds: new Set(players.keys()), games: [] };
}

for (const [i, slot] of ['C', 'F1', 'F2', 'G1', 'G2'].entries()) {
  test(`${slot} requires positive position eligibility, not an empty source set`, () => {
    const fixture = validLineup();
    fixture.players.get(i + 1).letters.clear();
    const result = validateLineup(fixture.entries, fixture);
    assert.ok(result.errors.some((error) => error.startsWith(`${slot}:`)),
      `${slot} must reject a roster player with no known eligible position`);
  });
}

test('T1 and T2 accept unique roster players without position evidence', () => {
  const fixture = validLineup();
  assert.equal(fixture.players.get(6).letters.size, 0);
  assert.equal(fixture.players.get(7).letters.size, 0);
  const result = validateLineup(fixture.entries, fixture);
  assert.deepEqual(result.errors, []);
  assert.equal(result.lineup.t1_id, 6);
  assert.equal(result.lineup.t2_id, 7);
});

test('a drafted player can be reassigned after a dated null-recipient move', () => {
  const picks = [{ player_id: 10, team_code: 'AS' }];
  const moves = [
    { id: 1, player_id: 10, to_team_id: null, move_date: '2026-12-01' },
    { id: 2, player_id: 10, to_team_id: 2, move_date: '2026-12-02' },
    { id: 3, player_id: 10, to_team_id: 3, move_date: '2026-12-07' },
    { id: 4, player_id: 99, to_team_id: 2, move_date: '2026-12-02' }
  ];
  const owners = effectiveOwners(picks, moves, teams, '2026-12-06');
  assert.equal(owners.get(10), 2, 'reassignment restores the original drafted player');
  assert.deepEqual(rosterFor(owners, 2), [10]);
  assert.equal(owners.has(99), false, 'reassignment must not admit an undrafted free agent');
  assert.equal(effectiveOwners(picks, moves, teams, '2026-12-08').get(10), 3);
});

test('undated removal and reassignment apply in id order after dated trades', () => {
  const picks = [{ player_id: 10, team_code: 'BJ' }];
  const moves = [
    { id: 3, player_id: 10, to_team_id: 1, move_date: null },
    { id: 2, player_id: 10, to_team_id: null, move_date: null },
    { id: 1, player_id: 10, to_team_id: 3, move_date: '2026-12-01' }
  ];
  const owners = effectiveOwners(picks, moves, teams, '2026-12-06');
  assert.equal(owners.get(10), 1);
  assert.deepEqual(rosterFor(owners, 3), []);
});

test('block awards belong to the receiving team code, including A/S normalization', () => {
  const picks = [{
    player_id: 10, team_code: 'A/S', initiated_by: 'BJ', blocked_team_code: 'SL'
  }];
  const owners = effectiveOwners(picks, [], teams, '2026-12-06');
  assert.equal(owners.get(10), 1);
  assert.deepEqual(rosterFor(owners, 2), []);
  assert.deepEqual(rosterFor(owners, 3), []);
});

const collegeByPlayer = new Map([[10, 100]]);
const startedTip = '2000-12-02T23:00:00.000Z';
const startedGame = {
  game_id: 2, game_date: '2000-12-02', game_datetime: startedTip,
  home_team_id: 100, away_team_id: 200, status: 'In Progress'
};

test('an untimed first scheduled game cannot hide a later game that has started', () => {
  const untimed = {
    game_id: 1, game_date: '2000-12-01', game_datetime: null,
    home_team_id: 100, away_team_id: 300, status: 'Scheduled'
  };
  const cutoff = firstTipOff([{ center_id: 10 }], collegeByPlayer, [untimed, startedGame]);
  assert.equal(cutoff, startedTip);
  assert.equal(lockState(null, cutoff, Date.parse(startedTip) + 1).locked, true);
});

for (const gameId of [null, 2]) {
  test(`a game suspended after tip retains its cutoff with ${gameId ? 'specified' : 'blank'} gm`, () => {
    const suspended = { ...startedGame, status: 'Suspended - first half' };
    const lineup = { center_id: 10, center_game_id: gameId };
    const cutoff = firstTipOff([lineup], collegeByPlayer, [suspended]);
    assert.equal(cutoff, startedTip, 'a suspension after play began must not reopen entry');
    assert.equal(lockState(null, cutoff, Date.parse(startedTip) + 1).locked, true);
  });
}

for (const [day, start, end] of [
  ['2027-03-14', '2027-03-14T05:00:00Z', '2027-03-15T04:00:00Z'],
  ['2026-11-01', '2026-11-01T04:00:00Z', '2026-11-02T05:00:00Z']
]) {
  test(`Eastern window boundaries include the full DST change day ${day}`, () => {
    const timestamps = [Date.parse(start) - 1, Date.parse(start), Date.parse(end) - 1, Date.parse(end)];
    const games = timestamps.map((time, i) => ({
      game_id: i + 1,
      game_date: new Date(time).toISOString().slice(0, 10),
      game_datetime: new Date(time).toISOString()
    }));
    assert.deepEqual(gamesInWindow(games, day, day).map((game) => game.game_id), [2, 3]);
  });
}
