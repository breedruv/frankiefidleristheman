import test from 'node:test';
import assert from 'node:assert/strict';
import { playerStats, rankPlayers, rankValues } from '../lib/tradeTracker.mjs';
import { requiresMember } from '../lib/access.mjs';

// Oldest first, as the workbook's Data tab lists them.
const games = (points, minutes = []) => points.map((pts, index) => ({
  game_id: index + 1, game_date: `2026-11-${String(index + 1).padStart(2, '0')}`, pts, minutes: minutes[index] ?? 30
}));

test('last three, PPG, max, min and adjusted PPG follow the workbook', () => {
  const stats = playerStats(games([10, 14, 20, 35, 27]));
  assert.deepEqual(stats.recent, [27, 35, 20]);
  assert.equal(stats.last3, 27.3);
  assert.equal(stats.ppg, 21.2);
  assert.equal(stats.max, 35);
  assert.equal(stats.min, 10);
  assert.equal(stats.adj, 20.3); // (106 - 35 - 10) / 3
});

test('0-minute games count as zeros unless switched off', () => {
  const list = games([20, 0, 10], [30, 0, 30]);
  assert.equal(playerStats(list).ppg, 10);
  assert.equal(playerStats(list).min, 0);
  const without = playerStats(list, false);
  assert.equal(without.ppg, 15);
  assert.equal(without.min, 10);
  assert.deepEqual(without.recent, [10, 20]);
  assert.equal(without.zeroGames, 1);
});

test('too few games to trim uses PPG, and no games stays blank', () => {
  assert.equal(playerStats(games([8, 12])).adj, 10);
  assert.deepEqual(playerStats([]).ppg, null);
});

test('ties share a rank like Excel RANK', () => {
  assert.deepEqual(rankValues([20, 25, 20, null, 10]), [2, 1, 2, null, 4]);
  assert.deepEqual(rankValues([3, 1, 2], 'asc'), [3, 1, 2]);
});

test('players are ordered by average rank, compared with draft order', () => {
  const rows = rankPlayers([
    { player_id: 1, pickNumber: 4, games: games([5, 5, 5]) },
    { player_id: 2, pickNumber: 9, games: games([30, 30, 30]) },
    { player_id: 3, pickNumber: 12, games: [] }
  ]);
  assert.deepEqual(rows.map((row) => row.player_id), [2, 1, 3]);
  assert.equal(rows[0].avgRank, 1);
  assert.equal(rows[0].value, 1); // second drafted of this group, ranked first
  assert.equal(rows[1].value, -1);
  assert.equal(rows[2].standing, null);
});

test('the trade tracker is member-only', () => {
  assert.equal(requiresMember('/trade-tracker', 'GET', false), true);
  assert.equal(requiresMember('/trade-tracker', 'GET', true), true);
});
