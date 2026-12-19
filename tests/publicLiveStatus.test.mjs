import test from 'node:test';
import assert from 'node:assert/strict';
import { publicLiveStatus } from '../lib/publicLiveStatus.mjs';

test('internal fields and error text are not exposed', () => {
  const out = publicLiveStatus({
    checked_at: '2026-12-19T15:00:00.000Z', source: 'collector', live_games: 2, live_rows: 20, finalized_games: 1,
    errors: ['secret failure text'], scoreboard_error: 'ESPN 503', lineup_players: 40, relevant_games: 5
  });
  assert.deepEqual(Object.keys(out).sort(), ['checked_at', 'finalized_games', 'live_games', 'live_rows', 'source']);
  assert.equal(JSON.stringify(out).includes('secret'), false);
});

test('empty or odd input gives safe defaults', () => {
  assert.deepEqual(publicLiveStatus(null), { checked_at: null, source: null, live_games: 0, live_rows: 0, finalized_games: 0 });
  assert.equal(publicLiveStatus({ live_games: 'x' }).live_games, 0);
});
