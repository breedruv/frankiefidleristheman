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
  const stats = 'game_id INTEGER, player_id INTEGER, team_id INTEGER, pts INTEGER, minutes NUMERIC, fga INTEGER, fta INTEGER, reb INTEGER, ast INTEGER, pf INTEGER, game_date DATE, PRIMARY KEY (game_id, player_id)';
  await db.query(`
    CREATE TABLE fantasy_teams (fantasy_team_id INTEGER PRIMARY KEY, short_code TEXT);
    INSERT INTO fantasy_teams SELECT n, 'T' || n FROM generate_series(1, 8) n;
    CREATE TABLE fantasy_weeks (season INTEGER, season_type TEXT, week INTEGER, start_date DATE, end_date DATE, PRIMARY KEY (season, season_type, week));
    CREATE TABLE fantasy_matchups (season INTEGER, season_type TEXT, week INTEGER, fantasy_team_id INTEGER, opponent_fantasy_team_id INTEGER,
      PRIMARY KEY (season, season_type, week, fantasy_team_id));
    CREATE TABLE players (player_id INTEGER PRIMARY KEY, team_id INTEGER, first_name TEXT, last_name TEXT, headshot TEXT);
    CREATE TABLE teams (team_id INTEGER PRIMARY KEY, abbreviation TEXT);
    CREATE TABLE games (game_id INTEGER PRIMARY KEY, home_team_id INTEGER, away_team_id INTEGER, game_datetime TIMESTAMPTZ,
      game_date DATE, status TEXT, is_exhibition BOOLEAN DEFAULT FALSE, home_team_name TEXT, away_team_name TEXT);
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
  const pinnedGame = live.match(/CREATE OR REPLACE FUNCTION fantasy_pinned_game[\s\S]*?\$\$;/);
  assert.ok(pinnedGame, 'fantasy_pinned_game must stay in db/live-scoring.sql');
  await db.query(pinnedGame[0]);
  const details = live.match(/CREATE OR REPLACE FUNCTION fantasy_lineup_details[\s\S]*?\n\$\$;/);
  assert.ok(details, 'fantasy_lineup_details must stay in db/live-scoring.sql');
  await db.query(details[0]);
  const source = await readFile(new URL('../db/matchup-results.sql', import.meta.url), 'utf8');
  await db.query(source.replace(/^\s*(?:GRANT|REVOKE)\s+[^;]+;/gm, '').replaceAll('SET search_path = public', `SET search_path = ${schema}`));

  // Fixtures: player p plays for college 1000 + p, so every slot has its own games.
  const reset = () => db.query(`TRUNCATE fantasy_weeks, fantasy_matchups, players, games, player_games, live_player_games, fantasy_lineups,
    fantasy_result_windows, fantasy_team_window_scores, fantasy_matchup_results, fantasy_results_runs`);
  const snapshotOf = async (n) => (await db.query('SELECT snapshot FROM fantasy_result_windows WHERE week=$1', [n])).rows[0].snapshot;
  const confirm = async (n, snapshot, by = 'Andrew') => (await db.query(
    "SELECT results_confirm_window(2026,'christmas',$1,$2,$3) AS r", [n, by, snapshot])).rows[0].r;
  const week = (type, n, start, end) => db.query('INSERT INTO fantasy_weeks VALUES (2026,$1,$2,$3,$4)', [type, n, start, end]);
  const pair = (type, n, a, b) => db.query('INSERT INTO fantasy_matchups VALUES (2026,$1,$2,$3,$4),(2026,$1,$2,$4,$3)', [type, n, a, b]);
  const player = (p) => db.query('INSERT INTO players (player_id, team_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [p, 1000 + p]);
  const game = (id, p, tip, status) => db.query(`INSERT INTO games (game_id, home_team_id, away_team_id, game_datetime, game_date, status, is_exhibition)
    VALUES ($1,$2,9999,$3,($3::timestamptz AT TIME ZONE 'America/New_York')::date,$4,FALSE)`, [id, 1000 + p, tip, status]);
  const stat = (g, p, pts, minutes = 20, table = 'player_games') => db.query(
    `INSERT INTO ${table} (game_id, player_id, team_id, pts, minutes, fga, fta, reb, ast, pf) VALUES ($1,$2,$3,$4,$5,0,0,0,0,0) ON CONFLICT (game_id, player_id) DO UPDATE SET pts = EXCLUDED.pts, minutes = EXCLUDED.minutes`,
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
      await scoredTeam(extra.type || 'christmas', n, team, [s, 0, 0, 0, 0, extra.t1?.[team - 1] ?? 5, extra.t2?.[team - 1] ?? 5]);
    }
    for (const [a, b] of extra.pairs || [[1, 4], [2, 3], [5, 7], [6, 8]]) await pair(extra.type || 'christmas', n, a, b);
  };

  await t.test('slot states: played, specified DNP, DNP waiting for a later game, all-DNP, no box score, stale, postponed', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    for (const p of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) await player(p);
    await game(11, 1, ET(8, '19:00'), 'Final'); await stat(11, 1, 17);                      // C played
    await game(20, 2, ET(7, '19:00'), 'Final'); await stat(20, 2, 8);                        // F1's game 1
    await game(21, 2, ET(8, '19:00'), 'Final'); await stat(21, 2, 0, 0);                    // F1 specified game 2, DNP
    await game(101, 10, ET(8, '19:00'), 'Final'); await stat(101, 10, 0, 0);                // team 2 T1: saved game 1, DNP
    await game(102, 10, ET(12, '19:00'), '12/12 - 7:00 PM EST');
    await game(31, 3, ET(8, '19:00'), 'Final'); await stat(31, 3, 0, 0);                    // F2 DNP, a later game remains
    await game(32, 3, ET(12, '19:00'), '12/12 - 7:00 PM EST');
    await game(41, 4, ET(8, '19:00'), 'Final'); await stat(41, 4, 0, 0);                    // G1 DNP in every game
    await game(42, 4, ET(10, '19:00'), 'Final'); await stat(42, 4, 0, 0);
    await game(51, 5, ET(8, '19:00'), 'Final');                                             // G2 final with no box score
    await game(61, 6, ET(8, '19:00'), 'Final'); await stat(61, 6, 30);                      // T1 specifies a game outside the window
    await game(62, 6, ET(20, '19:00'), 'Final');
    await game(70, 7, ET(7, '19:00'), 'Final'); await stat(70, 7, 6);
    await game(71, 7, ET(9, '19:00'), 'Postponed');                                         // T2 specified postponed game 2
    await lineup('christmas', 2, 1, [1, 2, 3, 4, 5, 6, 7], [null, 21, null, null, null, 62, 71]);
    await game(81, 8, ET(9, '19:00'), 'Final'); await stat(81, 8, 0, 12);                  // played zero points
    await lineup('christmas', 2, 2, [8, 9, null, null, null, 10], [null, null, null, null, null, 101]); // player 9 has no game at all
    const during = await states(ET(10));
    assert.deepEqual(during['1:C'], ['final', 17]);
    assert.deepEqual(during['1:F1'], ['final', 0]);
    assert.deepEqual(during['1:F2'], ['waiting', 0]);
    assert.deepEqual(during['1:G1'], ['final', 0]);
    assert.deepEqual(during['1:G2'], ['waiting', 0], 'a final game waits for its box score while the window is open');
    assert.deepEqual(during['1:T1'], ['stale', 0]);
    assert.deepEqual(during['1:T2'], ['final', 0]);
    assert.deepEqual(during['2:C'], ['final', 0], 'a zero-point player who played is final');
    assert.deepEqual(during['2:F1'], ['waiting', 0], 'no game yet, window still open');
    assert.deepEqual(during['2:F2'], ['missing', 0], 'empty slot');
    assert.deepEqual(during['3:C'], ['missing', 0], 'no lineup at all');
    assert.deepEqual(during['2:T1'], ['waiting', 0], 'a DNP in a saved game 1 waits for the next game, tiebreakers too');
    const after = await states(ET(14, '07:00'));
    assert.deepEqual(after['2:F1'], ['no_game', 0], 'no game in an ended window scores 0');
    assert.deepEqual(after['1:G2'], ['missing', 0], 'still no box score after the window: review');
    await db.query("UPDATE games SET status='Final' WHERE game_id=32"); await stat(32, 3, 9);
    assert.deepEqual((await states(ET(13)))['1:F2'], ['final', 9], 'the later game counts once played');
    await db.query("UPDATE games SET status='Final' WHERE game_id=102"); await stat(102, 10, 11);
    assert.deepEqual((await states(ET(13)))['2:T1'], ['final', 11]);
    const shown = (await db.query("SELECT points FROM fantasy_lineup_details(2026,2,2,'christmas') WHERE slot='T1'")).rows[0];
    assert.equal(shown.points, 11, 'the scoreboard shows the same game');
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
    assert.equal((await db.query('SELECT count(*)::int AS n FROM fantasy_team_window_scores WHERE overall_win IS NOT NULL')).rows[0].n, 0,
      'Christmas windows never get an OW');
    await record(ET(14, '05:45'));
    assert.equal((await results())[0].winner, 4);
    await stat(20100, 100, 100);                                   // a correction at 5:50, after the last capture, still counts
    assert.equal((await record(ET(14, '06:00'))).frozen, 1);
    assert.equal((await results())[0].winner, 1);
    const frozen = await windowState();
    assert.equal(frozen.state, 'frozen'); assert.equal(frozen.late, false); assert.equal(frozen.frozen_by, 'schedule');
    await stat(20400, 400, 500);                                   // after the freeze: never counts
    await record(ET(14, '09:00'));
    assert.equal((await results())[0].winner, 1);
    assert.equal((await db.query('SELECT starter_points FROM fantasy_team_window_scores WHERE fantasy_team_id=4')).rows[0].starter_points, 93);
  });

  await t.test('an OW tie goes to T1, then T2; undecided while a tied team\'s tiebreaker is unfinished', async () => {
    const owOf = async () => (await db.query('SELECT fantasy_team_id, overall_win FROM fantasy_team_window_scores ORDER BY 1')).rows
      .map((r) => [r.fantasy_team_id, r.overall_win]);
    const only = (ids) => [1, 2, 3, 4, 5, 6, 7, 8].map((id) => [id, ids.includes(id)]);
    await reset();
    await week('regular', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 93], { type: 'regular', t1: [5, 5, 5, 9, 5, 5, 5, 3] });
    await record(ET(9));
    assert.deepEqual(await owOf(), only([4]), 'T1 breaks the tie');

    await reset();
    await week('regular', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 93], { type: 'regular', t2: [5, 5, 5, 2, 5, 5, 5, 7] });
    await record(ET(9));
    assert.deepEqual(await owOf(), only([8]), 'T1 tied, so T2 breaks it');

    await reset();
    await week('regular', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [93, 67, 72, 93, 93, 63, 82, 78], { type: 'regular', t1: [5, 5, 5, 9, 9, 5, 5, 5], t2: [5, 5, 5, 4, 8, 5, 5, 5] });
    await record(ET(9));
    assert.deepEqual(await owOf(), only([5]), 'three tied: T1 narrows to two, T2 picks one');

    await reset();
    await week('regular', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 93], { type: 'regular' });
    await record(ET(9));
    assert.deepEqual(await owOf(), only([4, 8]), 'tied through T2 share the OW');

    await reset();
    await week('regular', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [0, 0, 0, 0, 0, 0, 0, 0], { type: 'regular', t1: [1, 2, 3, 4, 5, 6, 7, 9] });
    await record(ET(9));
    assert.deepEqual(await owOf(), only([8]), 'an all-zero week still has an OW, decided by T1');

    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
    await record(ET(9));
    assert.ok((await owOf()).every(([, ow]) => ow === null), 'a Christmas window never gets an OW');

    await reset();
    await week('regular', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 93], { type: 'regular' });
    await db.query("UPDATE games SET status='12/13 - 7:00 PM EST' WHERE game_id=20405");   // team 4's T1 game is unfinished
    await record(ET(9));
    assert.deepEqual(await owOf(), [[1, false], [2, false], [3, false], [4, null], [5, false], [6, false], [7, false], [8, null]],
      'tied teams wait for T1; teams that cannot win are decided');
  });

  await t.test('unfinished and missing data become review; a missed 6 AM run and a never-recorded window wait for a member', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [70, 60, 50, 40, 30, 20, 10, 5]);
    await db.query("UPDATE games SET status='12/13 - 7:00 PM EST' WHERE game_id=20700");  // team 7's center never finishes (team 7 trails, so no early decision)
    await db.query('DELETE FROM fantasy_lineups WHERE fantasy_team_id=8');               // team 8 never saved a lineup
    await record(ET(14, '05:45'));
    assert.equal((await record(ET(14, '06:01'))).frozen, 1, 'the 6:00 run may start a little late');
    const byPair = Object.fromEntries((await results()).map((r) => [`${r.team_a}-${r.team_b}`, r]));
    assert.equal(byPair['5-7'].status, 'review'); assert.equal(byPair['5-7'].review_reason, 'Unfinished at the freeze');
    assert.equal(byPair['6-8'].status, 'review'); assert.match(byPair['6-8'].review_reason, /Missing/);
    assert.equal(byPair['1-4'].status, 'decided');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM fantasy_team_window_scores WHERE week=2 AND overall_win IS NOT NULL')).rows[0].n, 0,
      'no OW while any starting five is unresolved');

    await week('christmas', 3, '2026-12-14', '2026-12-20');
    await eightTeams(3, [71, 61, 51, 41, 31, 21, 11, 6]);
    await record(ET(18));                                          // last capture Dec. 18, then the job misses 6 AM on Dec. 21
    assert.equal((await record(ET(21, '06:15'))).needs_confirmation, 1);
    const missed = await windowState(3);
    assert.equal(missed.state, 'needs_confirmation'); assert.equal(missed.late, true);

    await week('christmas', 1, '2026-11-30', '2026-12-06');
    await eightTeams(1, [77, 67, 72, 93, 91, 63, 82, 78], { pairs: [[1, 2], [3, 4], [5, 6], [7, 8]] });
    await record(ET(21, '09:15'));
    const historical = await windowState(1);
    assert.equal(historical.state, 'needs_confirmation'); assert.equal(historical.late, false);
    await record(ET(21, '09:30'));
    assert.equal((await windowState(1)).state, 'needs_confirmation', 'the schedule never freezes it');
    const shown = await snapshotOf(1);
    await stat(10201, 201, 200);                                   // BJ's T1... and starters change after the member loaded the page
    await stat(10200, 200, 200);
    assert.deepEqual(await confirm(1, shown), { ok: false, error: 'changed' }, 'never freezes numbers the member did not see');
    assert.equal((await windowState(1)).state, 'needs_confirmation');
    assert.deepEqual((await results(1)).map((r) => r.winner), [2, 4, 5, 7], 'the refreshed preview');
    assert.deepEqual(await confirm(1, await snapshotOf(1)), { ok: true });
    const confirmed = await windowState(1);
    assert.equal(confirmed.state, 'frozen'); assert.equal(confirmed.frozen_by, 'Andrew');
    assert.deepEqual(await confirm(1, await snapshotOf(1), 'Sam'), { ok: false, error: 'not_pending' });
  });

  await t.test('the real Round 1 scores confirm to the real Round 1 winners', async () => {
    await reset();
    await week('christmas', 1, '2026-11-30', '2026-12-06');
    await eightTeams(1, [77, 67, 72, 93, 91, 63, 82, 78], { pairs: [[1, 2], [3, 4], [5, 6], [7, 8]] });
    await record(ET(8));
    assert.deepEqual(await confirm(1, await snapshotOf(1)), { ok: true });
    assert.deepEqual((await results(1)).map((r) => r.winner), [1, 4, 5, 7]);
  });

  await t.test('a final game counts only with its final box score, not live rows', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await player(1); await game(11, 1, ET(8, '19:00'), 'Final');
    await stat(11, 1, 5, 10, 'live_player_games');
    await lineup('christmas', 2, 1, [1]);
    assert.deepEqual((await states(ET(9)))['1:C'], ['waiting', 5], 'live points shown, not final');
    assert.deepEqual((await states(ET(14, '07:00')))['1:C'], ['missing', 5]);
    await stat(11, 1, 21);
    assert.deepEqual((await states(ET(9)))['1:C'], ['final', 21], 'the final box score settles it');
  });

  await t.test('a blank slot whose only games are cancelled or postponed waits for the window, then scores 0', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await player(1); await game(11, 1, ET(8, '19:00'), 'Canceled');
    await player(2); await game(21, 2, ET(8, '19:00'), 'Postponed');
    await lineup('christmas', 2, 1, [1, 2]);
    const during = await states(ET(9));
    assert.deepEqual([during['1:C'], during['1:F1']], [['waiting', 0], ['waiting', 0]]);
    const after = await states(ET(14, '07:00'));
    assert.deepEqual([after['1:C'], after['1:F1']], [['final', 0], ['final', 0]]);
    await game(22, 2, ET(12, '19:00'), '12/12 - 7:00 PM EST');   // rescheduled inside the window
    assert.deepEqual((await states(ET(10)))['1:F1'], ['waiting', 0]);
    await db.query("UPDATE games SET status='Final' WHERE game_id=22"); await stat(22, 2, 14);
    assert.deepEqual((await states(ET(13)))['1:F1'], ['final', 14]);
  });

  await t.test('scores match the scoreboard function for a finished lineup', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await scoredTeam('christmas', 2, 1, [12, 9, 0, 22, 7, 3, 15]);
    const ours = (await db.query("SELECT slot, points FROM fantasy_slot_states(2026,'christmas',2,$1) WHERE fantasy_team_id=1", [ET(9)])).rows;
    const board = (await db.query("SELECT slot, points FROM fantasy_lineup_details(2026,2,1,'christmas')")).rows;
    assert.deepEqual(ours.map((r) => [r.slot, r.points]), board.map((r) => [r.slot, r.points]));
  });

  await t.test('one failing window is logged and the others are still recorded', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await week('christmas', 3, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
    // Make every write for window 3 fail.
    await db.query(`CREATE FUNCTION fail_week_3() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN IF NEW.week = 3 THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $f$;
      CREATE TRIGGER fail_week_3 BEFORE INSERT OR UPDATE ON fantasy_team_window_scores FOR EACH ROW EXECUTE FUNCTION fail_week_3();`);
    let run;
    try { run = await record(ET(9)); }
    finally { await db.query('DROP TRIGGER fail_week_3 ON fantasy_team_window_scores; DROP FUNCTION fail_week_3();'); }
    assert.equal(run.captured, 1);
    assert.equal(run.errors.length, 1); assert.match(run.errors[0].window, /christmas:3/); assert.match(run.errors[0].error, /injected/);
    assert.equal((await results()).length, 4);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM fantasy_team_window_scores WHERE week=3')).rows[0].n, 0, 'the failed window left nothing behind');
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
    const set = async (winner, version) => (await db.query(
      "SELECT results_set_override(2026,'christmas',2,1,2,$1,'Sam',$2) AS r", [winner, version])).rows[0].r;
    const v1 = Number((await results())[0].version);
    assert.equal((await results())[0].review_reason, 'Tied through T2');
    assert.deepEqual(await set(3, v1), { ok: false, error: 'invalid' });
    const saved = await set(2, v1);
    assert.equal(saved.ok, true); assert.notEqual(saved.version, v1);
    assert.deepEqual(await set(1, v1), { ok: false, error: 'conflict' }, 'a stale page cannot overwrite');
    await record(ET(10)); await record(ET(14, '06:00'));
    const row = (await results())[0];
    assert.equal(row.override_winner, 2); assert.equal(row.status, 'review');
    assert.equal((await set(null, Number(row.version))).ok, true);
    assert.equal((await results())[0].override_winner, null);
    assert.deepEqual(await db.query("SELECT results_set_override(2026,'christmas',2,5,6,5,'Sam',1) AS r").then((x) => x.rows[0].r), { ok: false, error: 'unknown' });
  });

  await t.test('a recomputed result or a re-created pairing invalidates an old override form', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
    await record(ET(9));
    const before = await results();
    const old = Number(before[0].version);
    await record(ET(9, '12:15'));
    assert.equal(Number((await results())[0].version), old, 'an unchanged result keeps its version');
    await stat(20100, 100, 150);                                   // AS now beats MB
    await record(ET(9, '12:30'));
    const after = (await results())[0];
    assert.equal(after.winner, 1); assert.notEqual(Number(after.version), old);
    assert.deepEqual(await db.query("SELECT results_set_override(2026,'christmas',2,1,4,4,'Sam',$1) AS r", [old]).then((x) => x.rows[0].r),
      { ok: false, error: 'conflict' });
    const v2 = Number((await results())[1].version);
    await db.query('DELETE FROM fantasy_matchups WHERE fantasy_team_id IN (2, 3)');
    await record(ET(9, '12:45'));
    await pair('christmas', 2, 2, 3);
    await record(ET(9, '13:00'));
    assert.notEqual(Number((await results())[1].version), v2, 'a re-created pair never reuses a version');
  });

  await t.test('the cutoff is when the 6:00 run reads the data, within 2 minutes; at 6:02 a member confirms', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
    await record(ET(14, '05:45'));
    await stat(20100, 100, 150);                                   // a correction at 6:00:30, before the run reads it (amended Confirmed 7)
    assert.equal((await record('2026-12-14T06:01:59-05:00')).frozen, 1);
    assert.equal((await results())[0].winner, 1);

    await week('christmas', 3, '2026-12-14', '2026-12-20');
    await eightTeams(3, [71, 61, 51, 41, 31, 21, 11, 6]);
    await record(ET(21, '05:45'));
    const atLimit = await record(ET(21, '06:02'));                  // exactly at the tolerance limit: no automatic freeze
    assert.equal(atLimit.frozen, 0); assert.equal(atLimit.needs_confirmation, 1);
    const w = await windowState(3);
    assert.equal(w.state, 'needs_confirmation'); assert.equal(w.late, true);
  });

  await t.test('a first-ever run after the freeze time waits for a member, even inside the 6:00 tolerance', async () => {
    for (const time of ['06:00', '06:01', '06:02']) {
      await reset();
      await week('christmas', 2, '2026-12-07', '2026-12-13');
      await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
      const run = await record(ET(14, time));
      assert.equal(run.frozen, 0, `first run at ${time}`); assert.equal(run.needs_confirmation, 1);
      const w = await windowState();
      assert.equal(w.state, 'needs_confirmation'); assert.equal(w.late, false, 'historical, not a missed tracked freeze');
    }
  });

  await t.test('a confirmation is refused after an override or reopen the member did not see', async () => {
    await reset();
    await week('christmas', 1, '2026-11-30', '2026-12-06');
    await eightTeams(1, [77, 67, 72, 93, 91, 63, 82, 78], { pairs: [[1, 2], [3, 4], [5, 6], [7, 8]] });
    await record(ET(8));
    const shown = await snapshotOf(1);                             // Andrew loads the page: AS (1) beats BJ (2)
    const set = async (winner) => (await db.query("SELECT results_set_override(2026,'christmas',1,1,2,$1,'Sam',$2) AS r",
      [winner, Number((await results(1))[0].version)])).rows[0].r;
    assert.equal((await set(2)).ok, true);                         // Sam overrides to BJ
    assert.deepEqual(await confirm(1, shown), { ok: false, error: 'changed' });
    assert.equal((await windowState(1)).state, 'needs_confirmation');
    const withOverride = await snapshotOf(1);
    assert.notEqual(withOverride, shown, 'the stored snapshot follows the override');
    assert.equal((await set(null)).ok, true);                      // and a reopen is a change too
    assert.deepEqual(await confirm(1, withOverride), { ok: false, error: 'changed' });
    assert.equal((await set(2)).ok, true);
    assert.deepEqual(await confirm(1, await snapshotOf(1)), { ok: true });
    assert.equal((await results(1))[0].override_winner, 2, 'the confirmed window keeps the override it showed');
  });

  await t.test('the page preview is one read: an override then a reopen in between cannot confirm a winner not shown', async () => {
    await reset();
    await week('christmas', 1, '2026-11-30', '2026-12-06');
    await eightTeams(1, [77, 67, 72, 93, 91, 63, 82, 78], { pairs: [[1, 2], [3, 4], [5, 6], [7, 8]] });
    await record(ET(8));
    const preview = async () => (await db.query('SELECT results_preview() AS p')).rows[0].p;
    const set = async (winner) => (await db.query("SELECT results_set_override(2026,'christmas',1,1,2,$1,'Sam',$2) AS r",
      [winner, Number((await results(1))[0].version)])).rows[0].r;
    const before = await preview();
    assert.equal(before.windows[0].snapshot, await snapshotOf(1), 'the preview token is the stored one for the same rows');
    assert.equal(before.results.find((r) => r.team_a === 1).override_winner, null);
    assert.equal(before.results[0].inputs_hash, undefined, 'internal hash not sent to the page');
    assert.equal((await set(2)).ok, true);                          // Sam overrides to BJ: Andrew's page shows BJ
    const shown = await preview();
    assert.equal(shown.results.find((r) => r.team_a === 1).override_winner, 2);
    assert.notEqual(shown.windows[0].snapshot, before.windows[0].snapshot);
    assert.equal((await set(null)).ok, true);                       // Sam reopens: back to the original contents
    assert.deepEqual(await confirm(1, shown.windows[0].snapshot), { ok: false, error: 'changed' },
      'the page showed BJ; the window now says AS');
    const now = await preview();
    assert.deepEqual(await confirm(1, now.windows[0].snapshot), { ok: true });
    assert.equal((await results(1))[0].override_winner, null);
    assert.equal(now.scores.length, 8);
  });

  await t.test('a score or lineup change that keeps the same winner still invalidates an old override form', async () => {
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
    await record(ET(9));
    const v0 = Number((await results())[0].version);
    await stat(20100, 100, 90);                                    // AS corrected 77 -> 90, MB (93) still wins
    await record(ET(9, '12:15'));
    const v1 = Number((await results())[0].version);
    assert.equal((await results())[0].winner, 4); assert.notEqual(v1, v0);
    assert.deepEqual(await db.query("SELECT results_set_override(2026,'christmas',2,1,4,1,'Sam',$1) AS r", [v0]).then((x) => x.rows[0].r),
      { ok: false, error: 'conflict' });
    // Swap AS's center for a new player who scored the same 90: totals equal, inputs differ.
    await player(150); await game(20150, 150, ET(8, '19:00'), 'Final'); await stat(20150, 150, 90);
    await db.query('UPDATE fantasy_lineups SET center_id=150 WHERE week=2 AND fantasy_team_id=1');
    await record(ET(9, '12:30'));
    const v2 = Number((await results())[0].version);
    assert.notEqual(v2, v1, 'an equal-score lineup change is still a change');
    await record(ET(9, '12:45'));
    assert.equal(Number((await results())[0].version), v2, 'an identical recapture keeps the version');
  });

  await t.test('two members overriding from the same page version: exactly one wins', async () => {
    const a = await connect();
    const b = await connect();
    await reset();
    await week('christmas', 2, '2026-12-07', '2026-12-13');
    await eightTeams(2, [77, 67, 72, 93, 91, 63, 82, 78]);
    await record(ET(9));
    const version = Number((await results())[0].version);
    const run = (client, winner) => client.query("SELECT results_set_override(2026,'christmas',2,1,4,$1,'X',$2) AS r", [winner, version]).then((x) => x.rows[0].r);
    const outcome = await Promise.all([run(a, 1), run(b, 4)]);
    assert.equal(outcome.filter((r) => r.ok).length, 1);
    assert.equal(outcome.filter((r) => r.error === 'conflict').length, 1);
  });
});
