import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

// Explicit opt-in only (npm run test:db); a disposable loopback PostgreSQL, never Supabase.
const databaseUrl = process.env.COMMISSIONER_TEST_DATABASE_URL;

test('game dates follow the schedule (isolated local PostgreSQL)', {
  skip: !databaseUrl && 'Set COMMISSIONER_TEST_DATABASE_URL to a disposable loopback PostgreSQL database.',
  timeout: 60000
}, async (t) => {
  const url = new URL(databaseUrl);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Tests require a loopback database.');
  const pg = await import('pg');
  const Client = pg.Client ?? pg.default.Client;
  const schema = `gamedate_test_${randomUUID().replaceAll('-', '')}`;
  const db = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  await db.connect();
  t.after(async () => {
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await db.end();
  });
  await db.query(`CREATE SCHEMA ${schema}`);
  await db.query(`SET search_path = ${schema}, pg_catalog`);
  await db.query(`
    CREATE TABLE games (game_id INTEGER PRIMARY KEY, game_date DATE, game_datetime TIMESTAMPTZ);
    CREATE TABLE player_games (game_id INTEGER, player_id INTEGER, game_date DATE, PRIMARY KEY (game_id, player_id));
    CREATE TABLE live_player_games (game_id INTEGER, player_id INTEGER, game_date DATE, PRIMARY KEY (game_id, player_id));
  `);
  await db.query(await readFile(new URL('../db/game-date-sync.sql', import.meta.url), 'utf8'));
  await db.query(await readFile(new URL('../db/game-date-sync.sql', import.meta.url), 'utf8')); // safe to run twice
  const date = async (table, id, player) => (await db.query(
    `SELECT game_date::text AS d FROM ${table} WHERE game_id = $1 ${player ? 'AND player_id = $2' : ''}`, player ? [id, player] : [id])).rows[0]?.d;

  await t.test('games.game_date becomes the Eastern day, even when the writer sends the UTC day', async () => {
    await db.query(`INSERT INTO games VALUES (1, '2026-12-01', '2026-12-01T00:30:00Z')`); // 7:30 PM ET Nov. 30
    assert.equal(await date('games', 1), '2026-11-30');
  });

  await t.test('a row with no tip time keeps its date', async () => {
    await db.query(`INSERT INTO games VALUES (2, '2026-12-05', NULL)`);
    assert.equal(await date('games', 2), '2026-12-05');
  });

  await t.test('stat rows copy the schedule date and overwrite a UTC date', async () => {
    await db.query(`INSERT INTO player_games VALUES (1, 10, '2026-12-01')`);
    await db.query(`INSERT INTO live_player_games VALUES (1, 10, '2026-12-01')`);
    assert.equal(await date('player_games', 1, 10), '2026-11-30');
    assert.equal(await date('live_player_games', 1, 10), '2026-11-30');
    await db.query(`UPDATE player_games SET game_date = '2026-12-01' WHERE game_id = 1`);
    assert.equal(await date('player_games', 1, 10), '2026-11-30');
  });

  await t.test('a stat row for a game with no schedule row keeps what was sent', async () => {
    await db.query(`INSERT INTO player_games VALUES (99, 10, '2026-12-09')`);
    assert.equal(await date('player_games', 99, 10), '2026-12-09');
  });

  await t.test('moving a game moves its stat rows in the same step', async () => {
    await db.query(`INSERT INTO player_games VALUES (2, 11, '2026-12-05')`);
    await db.query(`UPDATE games SET game_datetime = '2026-12-07T23:00:00Z' WHERE game_id = 2`); // 6 PM ET Dec. 7
    assert.equal(await date('games', 2), '2026-12-07');
    assert.equal(await date('player_games', 2, 11), '2026-12-07');
  });

  await t.test('a postponed game with no new time keeps its date', async () => {
    await db.query(`UPDATE games SET game_datetime = NULL WHERE game_id = 2`);
    assert.equal(await date('games', 2), '2026-12-07');
  });
});
