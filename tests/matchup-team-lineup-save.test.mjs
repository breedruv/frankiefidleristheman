import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

// Explicit opt-in only (npm run test:db): a disposable loopback PostgreSQL, never the league's Supabase.
const databaseUrl = process.env.COMMISSIONER_TEST_DATABASE_URL;
const season = -20261206;
const phase = 'christmas';
const week = 1;
const slots = ['center', 'forward1', 'forward2', 'guard1', 'guard2', 't1', 't2'];
const lineup = (first = 1, gameId = null) => Object.fromEntries(slots.flatMap((slot, i) => [
  [`${slot}_id`, first + i], [`${slot}_game_id`, gameId]
]));

test('matchup team-lineup save obeys the commissioner lock (isolated local PostgreSQL)', {
  skip: !databaseUrl && 'Set COMMISSIONER_TEST_DATABASE_URL to a disposable loopback PostgreSQL database.',
  timeout: 60000
}, async (t) => {
  const url = new URL(databaseUrl);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Tests require a loopback database.');
  const pg = await import('pg');
  const Client = pg.Client ?? pg.default.Client;
  const schema = `matchup_lock_test_${randomUUID().replaceAll('-', '')}`;
  const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  await client.connect();
  t.after(async () => {
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await client.end();
  });
  await client.query(`CREATE SCHEMA ${schema}`);
  await client.query(`SET search_path = ${schema}, pg_catalog`);
  await client.query(`
    CREATE TABLE players (player_id INTEGER PRIMARY KEY, team_id INTEGER);
    CREATE TABLE games (game_id INTEGER PRIMARY KEY, home_team_id INTEGER, away_team_id INTEGER,
      game_datetime TIMESTAMPTZ, game_date DATE, status TEXT, is_exhibition BOOLEAN DEFAULT FALSE);
    CREATE TABLE fantasy_weeks (season INTEGER, season_type TEXT, week INTEGER, start_date DATE, end_date DATE,
      PRIMARY KEY (season, season_type, week));
    CREATE TABLE fantasy_lineups (season INTEGER, season_type TEXT, week INTEGER, fantasy_team_id INTEGER,
      ${slots.map((slot) => `${slot}_id INTEGER REFERENCES players(player_id), ${slot}_game_id INTEGER REFERENCES games(game_id)`).join(',\n')},
      created_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY (season, season_type, week, fantasy_team_id));
  `);
  const localize = (sql) => sql.replace(/^\s*(?:GRANT|REVOKE)\s+[^;]+;/gm, '')
    .replaceAll('SET search_path = public', `SET search_path = ${schema}`);
  await client.query(localize(await readFile(new URL('../db/commissioner-lineups.sql', import.meta.url), 'utf8')));
  await client.query(localize(await readFile(new URL('../db/matchup-team-lineup-save.sql', import.meta.url), 'utf8')));
  const matchupSave = async (team, value) => (await client.query(
    'SELECT matchup_save_team_lineup($1,$2,$3,$4,$5) AS result', [season, phase, week, team, JSON.stringify(value)])).rows[0].result;
  const commissionerSave = async (team, value, version) => (await client.query(
    'SELECT commissioner_save_lineup($1,$2,$3,$4,$5,$6) AS result', [season, phase, week, team, JSON.stringify(value), version])).rows[0].result;
  const rows = async () => (await client.query('SELECT * FROM fantasy_lineups ORDER BY fantasy_team_id')).rows;
  const reset = async (tipIn = '1 day') => {
    await client.query('TRUNCATE fantasy_lineups, fantasy_window_locks, games, players, fantasy_weeks CASCADE');
    await client.query('INSERT INTO players SELECT id, 101 FROM generate_series(1,14) id');
    await client.query(`INSERT INTO fantasy_weeks VALUES ($1,$2,$3,
      (clock_timestamp() AT TIME ZONE 'America/New_York')::DATE - 1,
      (clock_timestamp() AT TIME ZONE 'America/New_York')::DATE + 3)`, [season, phase, week]);
    await client.query(`INSERT INTO games (game_id,home_team_id,away_team_id,game_datetime,game_date,status)
      VALUES (1,101,999,clock_timestamp() + $1::interval, CURRENT_DATE + 1, 'scheduled')`, [tipIn]);
  };

  await t.test('an unlocked window saves and bumps the version on every save', async () => {
    await reset();
    const first = await matchupSave(1, lineup());
    assert.equal(first.ok, true);
    const second = await matchupSave(1, { ...lineup(), center_id: 8 });
    assert.equal(second.ok, true);
    assert.notEqual(second.version, first.version);
    assert.equal((await rows())[0].center_id, 8);
  });

  await t.test('a manual lock from /commissioner refuses the save and leaves the lineup unchanged', async () => {
    await reset();
    assert.equal((await matchupSave(1, lineup())).ok, true);
    const before = await rows();
    await client.query('SELECT commissioner_lock_window($1,$2,$3,$4)', [season, phase, week, 'manual']);
    assert.deepEqual(await matchupSave(1, { ...lineup(), center_id: 8 }), { ok: false, error: 'locked' });
    assert.deepEqual(await rows(), before);
  });

  await t.test('a passed first tip-off records an automatic lock and refuses the save', async () => {
    await reset('1 day');
    assert.equal((await matchupSave(1, lineup(1, 1))).ok, true);
    await client.query("UPDATE games SET game_datetime = clock_timestamp() - INTERVAL '1 hour'");
    const before = await rows();
    assert.deepEqual(await matchupSave(1, { ...lineup(), center_id: 8 }), { ok: false, error: 'locked' });
    assert.deepEqual(await rows(), before);
    const locks = (await client.query('SELECT reason FROM fantasy_window_locks')).rows;
    assert.deepEqual(locks, [{ reason: 'tip-off' }]);
  });

  await t.test('a stale /commissioner form reports a conflict after a Matchup save', async () => {
    await reset();
    const seeded = await commissionerSave(1, lineup(), null);
    assert.equal(seeded.ok, true);
    const stale = JSON.parse(JSON.stringify(seeded.version));
    assert.equal((await matchupSave(1, { ...lineup(), center_id: 9 })).ok, true);
    assert.deepEqual(await commissionerSave(1, { ...lineup(), center_id: 10 }, stale), { ok: false, error: 'conflict' });
    assert.equal((await rows())[0].center_id, 9);
  });

  await t.test('an incomplete or duplicate lineup is refused without writing', async () => {
    await reset();
    assert.deepEqual(await matchupSave(1, { ...lineup(), t2_id: null }), { ok: false, error: 'invalid' });
    assert.deepEqual(await matchupSave(1, { ...lineup(), t2_id: 1 }), { ok: false, error: 'invalid' });
    assert.deepEqual(await rows(), []);
  });
});
