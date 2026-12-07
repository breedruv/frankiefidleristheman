import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

// Explicit opt-in only. Never load .env.local or reuse the league's Supabase connection.
const databaseUrl = process.env.COMMISSIONER_TEST_DATABASE_URL;
const season = -20261205;
const phase = 'christmas';
const week = 1;
const slots = ['center', 'forward1', 'forward2', 'guard1', 'guard2', 't1', 't2'];
const lineup = (first = 1) => Object.fromEntries(slots.flatMap((slot, i) => [
  [`${slot}_id`, first + i], [`${slot}_game_id`, null]
]));

test('commissioner SQL transaction regressions (isolated local PostgreSQL)', {
  skip: !databaseUrl && 'Set COMMISSIONER_TEST_DATABASE_URL to a disposable loopback PostgreSQL database.',
  timeout: 60000
}, async (t) => {
  const url = new URL(databaseUrl);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol), 'Use a PostgreSQL URL.');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Tests require a loopback database.');
  assert.equal(url.search, '', 'Use a plain URL without query overrides such as host or search_path.');
  const pg = await import('pg');
  const Client = pg.Client ?? pg.default.Client; // pg is CommonJS: Client is on the default export
  const schema = `commissioner_test_${randomUUID().replaceAll('-', '')}`;
  assert.match(schema, /^commissioner_test_[a-f0-9]{32}$/);
  const clients = new Set();
  let created = false;
  const connect = async () => {
    const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5000,
      options: '-c statement_timeout=8000 -c lock_timeout=5000' });
    clients.add(client);
    await client.connect();
    await client.query(`SET search_path = ${schema}, pg_catalog`);
    return client;
  };
  const admin = await connect();
  t.after(async () => {
    // Release any test-held transaction before dropping only this run's schema.
    for (const client of clients) await client.query('ROLLBACK').catch(() => {});
    try {
      if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await Promise.all([...clients].map((client) => client.end()));
    }
  });
  await admin.query(`CREATE SCHEMA ${schema}`);
  created = true;
  // Minimal relational fixtures; the functions themselves come from the real migration below.
  await admin.query(`
    CREATE TABLE players (player_id INTEGER PRIMARY KEY, team_id INTEGER);
    CREATE TABLE games (game_id INTEGER PRIMARY KEY, home_team_id INTEGER, away_team_id INTEGER,
      game_datetime TIMESTAMPTZ, game_date DATE, status TEXT, is_exhibition BOOLEAN DEFAULT FALSE);
    CREATE TABLE fantasy_weeks (season INTEGER, season_type TEXT, week INTEGER, start_date DATE, end_date DATE,
      PRIMARY KEY (season, season_type, week));
    CREATE TABLE fantasy_lineups (season INTEGER, season_type TEXT, week INTEGER, fantasy_team_id INTEGER,
      ${slots.map((slot) => `${slot}_id INTEGER REFERENCES players(player_id), ${slot}_game_id INTEGER REFERENCES games(game_id)`).join(',\n')},
      created_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY (season, season_type, week, fantasy_team_id));
    CREATE TABLE fantasy_teams (fantasy_team_id INTEGER PRIMARY KEY);
    INSERT INTO fantasy_teams SELECT generate_series(1, 8);
    CREATE TABLE fantasy_matchups (season INTEGER NOT NULL, season_type TEXT NOT NULL, week INTEGER NOT NULL,
      fantasy_team_id INTEGER NOT NULL REFERENCES fantasy_teams(fantasy_team_id),
      opponent_fantasy_team_id INTEGER NOT NULL REFERENCES fantasy_teams(fantasy_team_id),
      PRIMARY KEY (season, season_type, week, fantasy_team_id));
  `);
  const source = await readFile(new URL('../db/commissioner-lineups.sql', import.meta.url), 'utf8');
  // Local PostgreSQL need not have Supabase roles. Grants/RLS exposure are a separate deployment check.
  const localize = (sql) => sql.replace(/^\s*(?:GRANT|REVOKE)\s+[^;]+;/gm, '')
    .replaceAll('SET search_path = public', `SET search_path = ${schema}`);
  await admin.query(localize(source));
  await admin.query(localize(await readFile(new URL('../db/commissioner-matchups.sql', import.meta.url), 'utf8')));
  const hasCutoffArgument = /p_cutoff\s+TIMESTAMPTZ/i.test(source);
  const save = async (client, team, value = lineup(), version = null, cutoff = null) => {
    const args = [season, phase, week, team, JSON.stringify(value), version];
    if (hasCutoffArgument) args.push(cutoff);
    const { rows } = await client.query(
      `SELECT commissioner_save_lineup(${args.map((_, i) => `$${i + 1}`).join(',')}) AS result`, args);
    return rows[0].result;
  };
  const lock = (client) => client.query('SELECT commissioner_lock_window($1,$2,$3,$4)', [season, phase, week, 'manual']);
  const reset = async () => {
    await admin.query('TRUNCATE fantasy_lineups, fantasy_matchups, fantasy_window_locks, games, players, fantasy_weeks CASCADE');
    await admin.query(`INSERT INTO players SELECT id, CASE WHEN id <= 7 THEN 101 ELSE 102 END FROM generate_series(1,14) id`);
    await admin.query(`INSERT INTO fantasy_weeks VALUES ($1,$2,$3,
      (clock_timestamp() AT TIME ZONE 'America/New_York')::DATE - 1,
      (clock_timestamp() AT TIME ZONE 'America/New_York')::DATE + 3)`, [season, phase, week]);
    await admin.query(`INSERT INTO games (game_id,home_team_id,away_team_id,game_datetime,game_date,status) VALUES
      (1,101,999,clock_timestamp() + INTERVAL '1 day',CURRENT_DATE + 1,'scheduled'),
      (2,102,999,clock_timestamp() + INTERVAL '2 days',CURRENT_DATE + 2,'scheduled')`);
  };
  const savedRows = async () => (await admin.query('SELECT * FROM fantasy_lineups ORDER BY fantasy_team_id')).rows;
  const lockedRows = async () => (await admin.query('SELECT * FROM fantasy_window_locks')).rows;
  const holdWindow = async (client) => {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('window:' || $1::text || ':' || $2 || ':' || $3::text))",
      [season, phase, week]);
  };
  const waitForAdvisory = async (client) => {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const { rows } = await admin.query('SELECT wait_event FROM pg_stat_activity WHERE pid=$1', [client.processID]);
      if (rows[0]?.wait_event === 'advisory') return;
      await delay(20);
    }
    assert.fail('The save never reached the advisory-lock wait; the concurrency test did not run its scenario.');
  };

  await t.test('microsecond versions survive RPC JSON and reject a stale form without altering the saved row', async () => {
    await reset();
    const seeded = await save(admin, 1);
    assert.equal(seeded.ok, true);
    await admin.query("UPDATE fantasy_lineups SET created_at='2026-12-05T12:34:56.123456+00:00'");
    const { rows } = await admin.query("SELECT to_jsonb(created_at) AS version FROM fantasy_lineups");
    const version = JSON.parse(JSON.stringify(rows[0].version));
    assert.match(version, /\.123456/);
    const updated = await save(admin, 1, lineup(), version);
    assert.equal(updated.ok, true);
    assert.equal(typeof updated.version, 'string');
    const before = await savedRows();
    const stale = await save(admin, 1, { ...lineup(), center_id: 8 }, version);
    assert.deepEqual(stale, { ok: false, error: 'conflict' });
    assert.deepEqual(await savedRows(), before);
    assert.deepEqual(await lockedRows(), []);
    assert.equal((await save(admin, 1, lineup(), JSON.parse(JSON.stringify(updated.version)))).ok, true);
  });

  await t.test('two simultaneous first saves for the same team have exactly one winner', async () => {
    await reset();
    const a = await connect();
    const b = await connect();
    const result = await Promise.all([save(a, 1), save(b, 1)]);
    assert.equal(result.filter((r) => r.ok).length, 1);
    assert.equal(result.filter((r) => r.error === 'conflict').length, 1);
    assert.equal((await savedRows()).length, 1);
  });

  await t.test('a manual lock committed while a save waits prevents that save', async () => {
    await reset();
    const blocker = await connect();
    const writer = await connect();
    await blocker.query('BEGIN');
    let pending;
    try {
      await lock(blocker);
      pending = save(writer, 1);
      // Attach a rejection handler immediately while orchestrating the other transaction.
      pending.catch(() => {});
      await waitForAdvisory(writer);
      await blocker.query('COMMIT');
      assert.deepEqual(await pending, { ok: false, error: 'locked' });
      assert.deepEqual(await savedRows(), []);
      assert.equal((await lockedRows())[0].reason, 'manual');
    } finally {
      await blocker.query('ROLLBACK');
      await pending?.catch(() => {});
    }
  });

  await t.test('a save waiting across tip-off uses the clock after acquiring the lock', async () => {
    await reset();
    const seeded = await save(admin, 1);
    assert.equal(seeded.ok, true);
    const blocker = await connect();
    const writer = await connect();
    await holdWindow(blocker);
    try {
      const { rows } = await admin.query("UPDATE games SET game_datetime=clock_timestamp() + INTERVAL '1 second' WHERE game_id=1 RETURNING game_datetime::text AS cutoff");
      await writer.query('BEGIN');
      const pending = save(writer, 2, lineup(8), null, rows[0].cutoff);
      pending.catch(() => {});
      await waitForAdvisory(writer);
      await admin.query("SELECT pg_sleep(GREATEST(0, EXTRACT(EPOCH FROM ($1::timestamptz - clock_timestamp()))) + 0.05)", [rows[0].cutoff]);
      await blocker.query('COMMIT');
      const result = await pending;
      await writer.query('COMMIT');
      assert.deepEqual(result, { ok: false, error: 'locked' });
      assert.equal((await savedRows()).length, 1);
      assert.equal((await lockedRows())[0].reason, 'tip-off');
    } finally {
      await blocker.query('ROLLBACK');
      await writer.query('ROLLBACK');
    }
  });

  await t.test('another team cannot use an old later cutoff after a saved team has tipped', async () => {
    await reset();
    const { rows } = await admin.query("SELECT (clock_timestamp() + INTERVAL '2 days')::text AS old_cutoff");
    assert.equal((await save(admin, 1)).ok, true);
    await admin.query("UPDATE games SET game_datetime=clock_timestamp() - INTERVAL '1 second' WHERE game_id=1");
    const result = await save(admin, 2, lineup(8), null, rows[0].old_cutoff);
    assert.deepEqual(result, { ok: false, error: 'locked' });
    assert.equal((await savedRows()).length, 1);
  });

  await t.test('an empty historical window accepts its first save without locking from proposed values', async () => {
    await reset();
    const { rows } = await admin.query("UPDATE games SET game_datetime=clock_timestamp() - INTERVAL '1 hour' WHERE game_id=1 RETURNING game_datetime::text AS cutoff");
    assert.equal((await save(admin, 1, lineup(), null, rows[0].cutoff)).ok, true);
    assert.deepEqual(await lockedRows(), []);
  });

  await t.test('an observed automatic lock survives a later schedule and lineup correction', async () => {
    await reset();
    assert.equal((await save(admin, 1)).ok, true);
    await admin.query("UPDATE games SET game_datetime=clock_timestamp() - INTERVAL '1 second' WHERE game_id=1");
    assert.equal((await save(admin, 2, lineup(8))).error, 'locked');
    assert.equal((await lockedRows())[0].reason, 'tip-off');
    await admin.query("UPDATE games SET game_datetime=clock_timestamp() + INTERVAL '1 day' WHERE game_id=1");
    await admin.query('DELETE FROM fantasy_lineups');
    assert.deepEqual(await save(admin, 2, lineup(8)), { ok: false, error: 'locked' });
    assert.deepEqual(await savedRows(), []);
  });

  await t.test('synchronizing a page-read lock persists it without attempting a lineup save', async () => {
    await reset();
    assert.equal((await save(admin, 1)).ok, true);
    await admin.query("UPDATE games SET game_datetime=clock_timestamp() - INTERVAL '1 second' WHERE game_id=1");
    const sync = () => admin.query('SELECT commissioner_sync_lock($1,$2,$3) AS locked', [season, phase, week]);
    assert.equal((await sync()).rows[0].locked, true);
    assert.equal((await lockedRows())[0].reason, 'tip-off');
    await admin.query("UPDATE games SET game_datetime=clock_timestamp() + INTERVAL '1 day' WHERE game_id=1");
    assert.equal((await sync()).rows[0].locked, true);
    assert.equal((await lockedRows()).length, 1);
  });

  const saveMatchups = async (client, pairs, expected = [], targetWeek = week) => {
    const { rows } = await client.query('SELECT commissioner_save_matchups($1,$2,$3,$4,$5) AS result',
      [season, phase, targetWeek, JSON.stringify(pairs), JSON.stringify(expected)]);
    return rows[0].result;
  };
  const matchupRows = async () => (await admin.query(
    'SELECT fantasy_team_id AS t, opponent_fantasy_team_id AS o FROM fantasy_matchups ORDER BY 1')).rows.map((r) => [r.t, r.o]);

  await t.test('matchups: saves both directions, replaces the window and clears to unpaired', async () => {
    await reset();
    assert.deepEqual(await saveMatchups(admin, [[1, 4], [2, 3]]), { ok: true });
    assert.deepEqual(await matchupRows(), [[1, 4], [2, 3], [3, 2], [4, 1]]);
    assert.deepEqual(await saveMatchups(admin, [[1, 2]], await matchupRows()), { ok: true });
    assert.deepEqual(await matchupRows(), [[1, 2], [2, 1]]);
    assert.deepEqual(await saveMatchups(admin, [], await matchupRows()), { ok: true });
    assert.deepEqual(await matchupRows(), []);
    assert.deepEqual(await saveMatchups(admin, [[1, 2]], [], 99), { ok: false, error: 'unknown' });
  });

  await t.test('matchups: a repeated team or a self pair rolls the whole replacement back', async () => {
    await reset();
    assert.equal((await saveMatchups(admin, [[1, 4]])).ok, true);
    for (const pairs of [[[1, 2], [2, 3]], [[5, 5]]]) {
      await assert.rejects(() => saveMatchups(admin, pairs, [[1, 4], [4, 1]]), /duplicate key/);
      assert.deepEqual(await matchupRows(), [[1, 4], [4, 1]]);
    }
  });

  await t.test('matchups: a stale page version is a conflict and changes nothing', async () => {
    await reset();
    assert.equal((await saveMatchups(admin, [[1, 4]])).ok, true);
    assert.deepEqual(await saveMatchups(admin, [[2, 3]], []), { ok: false, error: 'conflict' });
    assert.deepEqual(await matchupRows(), [[1, 4], [4, 1]]);
  });

  await t.test('matchups: two simultaneous saves from the same page have exactly one winner', async () => {
    await reset();
    const a = await connect();
    const b = await connect();
    const result = await Promise.all([saveMatchups(a, [[1, 4]]), saveMatchups(b, [[2, 3]])]);
    assert.equal(result.filter((r) => r.ok).length, 1);
    assert.equal(result.filter((r) => r.error === 'conflict').length, 1);
    assert.equal((await matchupRows()).length, 2);
  });

  await t.test('matchups: a manual lock committed while a save waits prevents that save', async () => {
    await reset();
    const blocker = await connect();
    const writer = await connect();
    await blocker.query('BEGIN');
    let pending;
    try {
      await lock(blocker);
      pending = saveMatchups(writer, [[1, 4]]);
      pending.catch(() => {});
      await waitForAdvisory(writer);
      await blocker.query('COMMIT');
      assert.deepEqual(await pending, { ok: false, error: 'locked' });
      assert.deepEqual(await matchupRows(), []);
    } finally {
      await blocker.query('ROLLBACK');
      await pending?.catch(() => {});
    }
  });
});
