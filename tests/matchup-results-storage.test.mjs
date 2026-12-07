import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { DECISION_CASES } from './helpers/decisionCases.mjs';
import { decideFromParts } from '../lib/matchupResults.mjs';

// Explicit opt-in only, like tests/commissioner-storage.test.mjs. Never the league's Supabase.
const databaseUrl = process.env.COMMISSIONER_TEST_DATABASE_URL;
const SLOTS = ['center', 'forward1', 'forward2', 'guard1', 'guard2', 't1', 't2'];
const ET = (day, time = '12:00') => `2026-12-${String(day).padStart(2, '0')}T${time}:00-05:00`;

test('matchup results SQL (isolated local PostgreSQL)', {
  skip: !databaseUrl && 'Set COMMISSIONER_TEST_DATABASE_URL to a disposable loopback PostgreSQL database.',
  timeout: 120000
}, async (t) => {
  const url = new URL(databaseUrl);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Tests require a loopback database.');
  const pg = await import('pg');
  const Client = pg.Client ?? pg.default.Client;
  const schema = `results_test_${randomUUID().replaceAll('-', '')}`;
  const clients = new Set();
  let created = false;
  const connect = async () => {
    const client = new Client({ connectionString: databaseUrl, options: '-c statement_timeout=8000 -c lock_timeout=5000' });
    clients.add(client);
    await client.connect();
    await client.query(`SET search_path = ${schema}, pg_catalog`);
    return client;
  };
  const db = await connect();
  t.after(async () => {
    for (const client of clients) await client.query('ROLLBACK').catch(() => {});
    try { if (created) await db.query(`DROP SCHEMA ${schema} CASCADE`); }
    finally { await Promise.all([...clients].map((c) => c.end())); }
  });
  await db.query(`CREATE SCHEMA ${schema}`);
  created = true;
  const stats = 'game_id INTEGER, player_id INTEGER, team_id INTEGER, pts INTEGER, minutes NUMERIC, fga INTEGER, fta INTEGER, reb INTEGER, ast INTEGER, pf INTEGER, PRIMARY KEY (game_id, player_id)';
  await db.query(`
    CREATE TABLE fantasy_teams (fantasy_team_id INTEGER PRIMARY KEY, short_code TEXT);
    INSERT INTO fantasy_teams SELECT n, 'T' || n FROM generate_series(1, 8) n;
    CREATE TABLE fantasy_weeks (season INTEGER, season_type TEXT, week INTEGER, start_date DATE, end_date DATE, PRIMARY KEY (season, season_type, week));
    CREATE TABLE fantasy_matchups (season INTEGER, season_type TEXT, week INTEGER, fantasy_team_id INTEGER, opponent_fantasy_team_id INTEGER,
      PRIMARY KEY (season, season_type, week, fantasy_team_id));
    CREATE TABLE players (player_id INTEGER PRIMARY KEY, team_id INTEGER);
    CREATE TABLE games (game_id INTEGER PRIMARY KEY, home_team_id INTEGER, away_team_id INTEGER, game_datetime TIMESTAMPTZ,
      game_date DATE, status TEXT, is_exhibition BOOLEAN DEFAULT FALSE);
    CREATE TABLE player_games (${stats});
    CREATE TABLE live_player_games (${stats});
    CREATE TABLE fantasy_lineups (season INTEGER, season_type TEXT, week INTEGER, fantasy_team_id INTEGER,
      ${SLOTS.map((s) => `${s}_id INTEGER, ${s}_game_id INTEGER`).join(', ')}, created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (season, season_type, week, fantasy_team_id));
  `);
  const live = await readFile(new URL('../db/live-scoring.sql', import.meta.url), 'utf8');
  const defaultGame = live.match(/CREATE OR REPLACE FUNCTION fantasy_default_game[\s\S]*?\$\$;/);
  assert.ok(defaultGame, 'fantasy_default_game must stay in db/live-scoring.sql');
  await db.query(defaultGame[0]);
  const source = await readFile(new URL('../db/matchup-results.sql', import.meta.url), 'utf8');
  await db.query(source.replace(/^\s*(?:GRANT|REVOKE)\s+[^;]+;/gm, '').replaceAll('SET search_path = public', `SET search_path = ${schema}`));

  // Fixtures: player p plays for college 1000 + p, so every slot has its own games.
  const reset = () => db.query(`TRUNCATE fantasy_weeks, fantasy_matchups, players, games, player_games, live_player_games, fantasy_lineups,
    fantasy_result_windows, fantasy_team_window_scores, fantasy_matchup_results, fantasy_results_runs`);
  const week = (type, n, start, end) => db.query('INSERT INTO fantasy_weeks VALUES (2026,$1,$2,$3,$4)', [type, n, start, end]);
  const pair = (type, n, a, b) => db.query('INSERT INTO fantasy_matchups VALUES (2026,$1,$2,$3,$4),(2026,$1,$2,$4,$3)', [type, n, a, b]);
  const player = (p) => db.query('INSERT INTO players VALUES ($1,$2) ON CONFLICT DO NOTHING', [p, 1000 + p]);
  const game = (id, p, tip, status) => db.query('INSERT INTO games VALUES ($1,$2,9999,$3,($3::timestamptz AT TIME ZONE \'America/New_York\')::date,$4,FALSE)', [id, 1000 + p, tip, status]);
  const stat = (g, p, pts, minutes = 20, table = 'player_games') => db.query(
    `INSERT INTO ${table} VALUES ($1,$2,$3,$4,$5,0,0,0,0,0) ON CONFLICT (game_id, player_id) DO UPDATE SET pts = EXCLUDED.pts, minutes = EXCLUDED.minutes`,
    [g, p, 1000 + p, pts, minutes]);
  const lineup = (type, n, team, players, games = []) => db.query(
    `INSERT INTO fantasy_lineups (season, season_type, week, fantasy_team_id, ${SLOTS.map((s) => `${s}_id, ${s}_game_id`).join(', ')})
     VALUES (2026,$1,$2,$3,${SLOTS.map((_, i) => `$${4 + i * 2},$${5 + i * 2}`).join(',')})
     ON CONFLICT (season, season_type, week, fantasy_team_id) DO UPDATE SET center_id = EXCLUDED.center_id`,
    [type, n, team, ...SLOTS.flatMap((_, i) => [players[i] ?? null, games[i] ?? null])]);
  // A team whose seven players each scored the given points in one final game on Dec. 8.
  const scoredTeam = async (type, n, team, points) => {
    const ids = points.map((_, i) => team * 100 + i);
    for (const [i, p] of ids.entries()) {
      // Game ids are unique per window: n * 10000 + player.
      await player(p); await game(n * 10000 + p, p, ET(n === 1 ? 1 : n === 3 ? 15 : 8, '19:00'), 'Final'); await stat(n * 10000 + p, p, points[i]);
    }
    await lineup(type, n, team, ids);
  };
  const states = async (asOf, type = 'christmas', n = 2) => Object.fromEntries((await db.query(
    'SELECT fantasy_team_id, slot, points, state FROM fantasy_slot_states(2026,$1,$2,$3)', [type, n, asOf])).rows
    .map((r) => [`${r.fantasy_team_id}:${r.slot}`, [r.state, r.points]]));
  const record = async (asOf, client = db) => (await client.query('SELECT record_matchup_results($1) AS r', [asOf])).rows[0].r;
  const results = async (n = 2) => (await db.query(
    'SELECT team_a, team_b, status, winner, decided_by, review_reason, waiting_for, override_winner, inputs_changed, version FROM fantasy_matchup_results WHERE week=$1 ORDER BY team_a', [n])).rows;
  const windowState = async (n = 2) => (await db.query('SELECT * FROM fantasy_result_windows WHERE week=$1', [n])).rows[0];
  const eightTeams = async (n, starters, extra = {}) => {
    for (let team = 1; team <= 8; team += 1) {
      const s = starters[team - 1];
      await scoredTeam('christmas', n, team, [s, 0, 0, 0, 0, extra.t1?.[team - 1] ?? 5, extra.t2?.[team - 1] ?? 5]);
    }
    for (const [a, b] of extra.pairs || [[1, 4], [2, 3], [5, 7], [6, 8]]) await pair('christmas', n, a, b);
  };

  await t.test('slot states: played, specified DNP, DNP waiting for a later game, all-DNP, no box score, stale, postponed', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    for (const p of [1, 2, 3, 4, 5, 6, 7, 8, 9]) await player(p);
    await game(11, 1, ET(8, '19:00'), 'Final'); await stat(11, 1, 17);                      // C played
    await game(21, 2, ET(8, '19:00'), 'Final'); await stat(21, 2, 0, 0);                    // F1 specified, DNP
    await game(31, 3, ET(8, '19:00'), 'Final'); await stat(31, 3, 0, 0);                    // F2 DNP, a later game remains
    await game(32, 3, ET(12, '19:00'), '12/12 - 7:00 PM EST');
    await game(41, 4, ET(8, '19:00'), 'Final'); await stat(41, 4, 0, 0);                    // G1 DNP in every game
    await game(42, 4, ET(10, '19:00'), 'Final'); await stat(42, 4, 0, 0);
    await game(51, 5, ET(8, '19:00'), 'Final');                                             // G2 final with no box score
    await game(61, 6, ET(8, '19:00'), 'Final'); await stat(61, 6, 30);                      // T1 specifies a game outside the window
    await game(62, 6, ET(20, '19:00'), 'Final');
    await game(71, 7, ET(9, '19:00'), 'Postponed');                                         // T2 specified postponed game
    await lineup('christmas', 2, 1, [1, 2, 3, 4, 5, 6, 7], [null, 21, null, null, null, 62, 71]);
    await game(81, 8, ET(9, '19:00'), 'Final'); await stat(81, 8, 0, 12);                  // played zero points
    await lineup('christmas', 2, 2, [8, 9]);                                                 // player 9 has no game at all
    const during = await states(ET(10));
    assert.deepEqual(during['1:C'], ['final', 17]);
    assert.deepEqual(during['1:F1'], ['final', 0]);
    assert.deepEqual(during['1:F2'], ['waiting', 0]);
    assert.deepEqual(during['1:G1'], ['final', 0]);
    assert.deepEqual(during['1:G2'], ['missing', 0]);
    assert.deepEqual(during['1:T1'], ['stale', 0]);
    assert.deepEqual(during['1:T2'], ['final', 0]);
    assert.deepEqual(during['2:C'], ['final', 0], 'a zero-point player who played is final');
    assert.deepEqual(during['2:F1'], ['waiting', 0], 'no game yet, window still open');
    assert.deepEqual(during['2:F2'], ['missing', 0], 'empty slot');
    assert.deepEqual(during['3:C'], ['missing', 0], 'no lineup at all');
    const after = await states(ET(14, '07:00'));
    assert.deepEqual(after['2:F1'], ['no_game', 0], 'no game in an ended window scores 0');
    await db.query("UPDATE games SET status='Final' WHERE game_id=32"); await stat(32, 3, 9);
    assert.deepEqual((await states(ET(13)))['1:F2'], ['final', 9], 'the later game counts once played');
  });

  await t.test('the SQL decision matches the JavaScript decision for every shared case', async () => {
    for (const [a, b] of DECISION_CASES) {
      const { rows } = await db.query('SELECT fantasy_decide_matchup($1,$2) AS d', [JSON.stringify(a), JSON.stringify(b)]);
      assert.deepEqual(rows[0].d, decideFromParts(a, b));
    }
  });

  await t.test('live capture, OW ties, freeze at 6 AM, and nothing after the freeze counts', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 93]);
    assert.equal((await record(ET(9))).captured, 1);
    assert.equal((await windowState()).state, 'live');
    assert.deepEqual((await results()).map((r) => [r.team_a, r.team_b, r.status, r.winner, r.decided_by]),
      [[1, 4, 'decided', 4, 'starters'], [2, 3, 'decided', 3, 'starters'], [5, 7, 'decided', 5, 'starters'], [6, 8, 'decided', 8, 'starters']]);
    const ow = (await db.query('SELECT fantasy_team_id FROM fantasy_team_window_scores WHERE overall_win ORDER BY 1')).rows.map((r) => r.fantasy_team_id);
    assert.deepEqual(ow, [4, 8], 'every team tied for the top starting five gets an OW');
    await stat(20100, 100, 100);                                   // a correction before the freeze counts
    await record(ET(14, '05:45'));
    assert.equal((await results())[0].winner, 1);
    assert.equal((await record(ET(14, '06:00'))).frozen, 1);
    const frozen = await windowState();
    assert.equal(frozen.state, 'frozen'); assert.equal(frozen.late, false); assert.equal(frozen.frozen_by, 'schedule');
    await stat(20400, 400, 500);                                   // after the freeze: never counts
    await record(ET(14, '09:00'));
    assert.equal((await results())[0].winner, 1);
    assert.equal((await db.query('SELECT starter_points FROM fantasy_team_window_scores WHERE fantasy_team_id=4')).rows[0].starter_points, 93);
  });

  await t.test('unfinished, missing data and a late freeze become review; a never-captured window waits for a member', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [70, 60, 50, 40, 30, 20, 10, 5]);
    await db.query("UPDATE games SET status='12/13 - 7:00 PM EST' WHERE game_id=20500");  // team 5's center never finishes
    await db.query('DELETE FROM fantasy_lineups WHERE fantasy_team_id=8');               // team 8 never saved a lineup
    await record(ET(14, '05:50'));
    await record(ET(14, '06:05'));
    const byPair = Object.fromEntries((await results()).map((r) => [`${r.team_a}-${r.team_b}`, r]));
    assert.equal(byPair['5-7'].status, 'review'); assert.equal(byPair['5-7'].review_reason, 'Unfinished at the freeze');
    assert.equal(byPair['6-8'].status, 'review'); assert.match(byPair['6-8'].review_reason, /Missing/);
    assert.equal(byPair['1-4'].status, 'decided');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM fantasy_team_window_scores WHERE overall_win IS NOT NULL')).rows[0].n, 0,
      'no OW while any starting five is unresolved');

    await week('christmas', 3, '2026-12-14', '2026-12-20');
    await eightTeams(3, [70, 60, 50, 40, 30, 20, 10, 5].map((x) => x + 1));
    await record(ET(18));                                          // last capture Dec. 18, then the job stops
    await record(ET(21, '09:00'));
    assert.equal((await windowState(3)).late, true);
    assert.ok((await results(3)).every((r) => r.status === 'review' && r.review_reason === 'Recorder missed the freeze time'));

    await week('christmas', 1, '2026-11-30', '2026-12-06');
    await eightTeams(1, [77, 67, 72, 93, 91, 63, 82, 78], { pairs: [[1, 2], [3, 4], [5, 6], [7, 8]] });
    assert.equal((await record(ET(21, '09:15'))).needs_confirmation, 1);
    assert.equal((await windowState(1)).state, 'needs_confirmation');
    await record(ET(21, '09:30'));
    assert.equal((await windowState(1)).state, 'needs_confirmation', 'the schedule never freezes it');
    assert.deepEqual(await db.query("SELECT results_confirm_window(2026,'christmas',1,'Andrew') AS r").then((x) => x.rows[0].r), { ok: true });
    const confirmed = await windowState(1);
    assert.equal(confirmed.state, 'frozen'); assert.equal(confirmed.frozen_by, 'Andrew');
    assert.deepEqual((await results(1)).map((r) => r.winner), [1, 4, 5, 7], 'the real Round 1 winners');
    assert.deepEqual(await db.query("SELECT results_confirm_window(2026,'christmas',1,'Sam') AS r").then((x) => x.rows[0].r), { ok: false, error: 'not_pending' });
  });

  await t.test('pairings removed before the freeze drop their result; changes after the freeze are flagged, never rewritten', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
    await record(ET(9));
    await db.query("DELETE FROM fantasy_matchups WHERE fantasy_team_id IN (6, 8)");
    await record(ET(10));
    assert.deepEqual((await results()).map((r) => r.team_a), [1, 2, 5]);
    await pair('christmas', 2, 6, 8);
    await record(ET(14, '05:50'));
    await record(ET(14, '06:00'));
    await db.query('UPDATE fantasy_lineups SET center_id = 101 WHERE fantasy_team_id = 1');
    await db.query('DELETE FROM fantasy_matchups WHERE fantasy_team_id IN (5, 6, 7, 8)');
    await pair('christmas', 2, 5, 6);
    await record(ET(14, '07:00'));
    const byPair = Object.fromEntries((await results()).map((r) => [`${r.team_a}-${r.team_b}`, r]));
    assert.equal(byPair['1-4'].inputs_changed, true); assert.equal(byPair['1-4'].winner, 4, 'the frozen result stays');
    assert.equal(byPair['2-3'].inputs_changed, false);
    assert.equal(byPair['5-7'].inputs_changed, true);
    assert.equal(byPair['6-8'].inputs_changed, true);
    assert.equal(byPair['5-6'].status, 'review'); assert.equal(byPair['5-6'].review_reason, 'Paired after the freeze');
  });

  await t.test('overrides: versions, valid winners, reopen, and the recorder never clears them', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [80, 80, 72, 93, 91, 63, 82, 78], { t1: [5, 5, 5, 5, 5, 5, 5, 5], t2: [5, 5, 5, 5, 5, 5, 5, 5] });
    await db.query('DELETE FROM fantasy_matchups'); await pair('christmas', 2, 1, 2);
    await record(ET(9));
    const set = async (winner, version, client = db) => (await client.query(
      "SELECT results_set_override(2026,'christmas',2,1,2,$1,'Sam',$2) AS r", [winner, version])).rows[0].r;
    assert.equal((await results())[0].review_reason, 'Tied through T2');
    assert.deepEqual(await set(3, 1), { ok: false, error: 'invalid' });
    assert.deepEqual(await set(2, 1), { ok: true, version: 2 });
    assert.deepEqual(await set(1, 1), { ok: false, error: 'conflict' }, 'a stale page cannot overwrite');
    await record(ET(10)); await record(ET(14, '06:00'));
    const row = (await results())[0];
    assert.equal(row.override_winner, 2); assert.equal(row.status, 'review');
    assert.deepEqual(await set(null, 2), { ok: true, version: 3 });
    assert.equal((await results())[0].override_winner, null);
    assert.deepEqual(await db.query("SELECT results_set_override(2026,'christmas',2,5,6,5,'Sam',1) AS r").then((x) => x.rows[0].r), { ok: false, error: 'unknown' });
  });

  await t.test('two members overriding from the same page version: exactly one wins', async () => {
    const a = await connect();
    const b = await connect();
    const version = (await results())[0].version;
    const run = (client, winner) => client.query("SELECT results_set_override(2026,'christmas',2,1,2,$1,'X',$2) AS r", [winner, version]).then((x) => x.rows[0].r);
    const outcome = await Promise.all([run(a, 1), run(b, 2)]);
    assert.equal(outcome.filter((r) => r.ok).length, 1);
    assert.equal(outcome.filter((r) => r.error === 'conflict').length, 1);
  });
});
