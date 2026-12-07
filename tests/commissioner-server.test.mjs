import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, memoryDatabase } from './helpers/commissioner-module.cjs';
import * as token from '../lib/commissionerToken.mjs';
import { SLOTS } from '../lib/lineupRules.mjs';

const env = { NODE_ENV: 'production', COMMISSIONER_PIN: '1234', COMMISSIONER_SECRET: 'test-only-secret-at-least-16' };
const config = token.commissionerConfig(env);

test('commissioner tokens stop working at the exact twelve-hour boundary', () => {
  const issued = 1_000_000;
  const expires = issued + 12 * 3600_000;
  const value = token.issueToken(config, issued);
  assert.equal(token.verifyToken(value, config, expires - 1), true);
  assert.equal(token.verifyToken(value, config, expires), false);
});

function authFixture({ member = null, cookie, settings = env } = {}) {
  const values = new Map(cookie ? [[token.COMMISSIONER_COOKIE, cookie]] : []);
  const writes = [];
  const store = {
    get: (name) => values.has(name) ? { value: values.get(name) } : undefined,
    set: (name, value, options) => { values.set(name, value); writes.push({ name, value, options }); },
    delete: (options) => { values.delete(options.name); writes.push({ delete: options }); }
  };
  return {
    writes,
    auth: loadModule('lib/commissionerAuth.js', {
      'next/headers': { cookies: async () => store },
      './auth': { currentMember: async () => member },
      './commissionerToken.mjs': { ...token, commissionerConfig: () => token.commissionerConfig(settings) }
    }, settings)
  };
}

test('actual commissioner access rejects missing, tampered, expired and rotated sessions', async () => {
  const valid = token.issueToken(config);
  for (const cookie of [undefined, `${valid}x`, token.issueToken(config, Date.now() - 13 * 3600_000)]) {
    assert.equal(await authFixture({ cookie }).auth.commissionerAccess(), null);
  }
  for (const settings of [{ ...env, COMMISSIONER_PIN: '9876' }, { ...env, COMMISSIONER_SECRET: 'a-different-test-secret' }, {}]) {
    assert.equal(await authFixture({ cookie: valid, settings }).auth.commissionerAccess(), null);
  }
  assert.deepEqual(await authFixture({ cookie: valid }).auth.commissionerAccess(), { kind: 'commissioner' });
  for (const member of ['Andrew', 'Sam']) {
    assert.deepEqual(await authFixture({ member, settings: {} }).auth.commissionerAccess(), { kind: 'member', name: member });
  }
});

test('PIN entry sets the production cookie flags; wrong PIN sets nothing; leave clears the same path', async () => {
  const { auth, writes } = authFixture();
  assert.equal(await auth.startCommissionerSession('9999'), false);
  assert.equal(writes.length, 0);
  assert.equal(await auth.startCommissionerSession('1234'), true);
  assert.equal(token.verifyToken(writes[0].value, config), true);
  assert.equal(writes[0].name, token.COMMISSIONER_COOKIE);
  assert.deepEqual(writes[0].options, { httpOnly: true, sameSite: 'lax', secure: true, path: '/commissioner', maxAge: 43200 });
  assert.equal(Object.hasOwn(writes[0].options, 'domain'), false);
  await auth.endCommissionerSession();
  assert.deepEqual(writes[1], { delete: { name: token.COMMISSIONER_COOKIE, path: '/commissioner' } });
  assert.equal(await auth.commissionerAccess(), null);
});

const window = { season: 2026, season_type: 'christmas', week: 1, start_date: '2026-11-30', end_date: '2026-12-06' };
const version = '2026-12-05T12:34:56.123456+00:00';
const entries = () => SLOTS.map((s, i) => ({ slot: s.slot, playerId: i + 1, gm: '' }));
function tablesFixture() {
  return {
    fantasy_weeks: [window],
    fantasy_teams: Array.from({ length: 8 }, (_, i) => ({ fantasy_team_id: i + 1, short_code: ['AS', 'BJ', 'SL', 'MB', 'John B', 'DD', 'Len', 'Brandon'][i], name: `Team ${i + 1}` })),
    draft_selections: SLOTS.map((s, i) => ({ season: 2026, pick_number: i + 1, player_id: i + 1, team_code: 'A/S', player_name: `Player ${i + 1}`, drafted_position: s.letter })),
    // Profile and height disagree with the drafted position on purpose: only the drafted position counts.
    players: SLOTS.map((s, i) => ({ player_id: i + 1, team_id: 10, first_name: 'First', last_name: i === 0 ? 'Smith Jr.' : `Last${i + 1}`, position: i === 1 ? 'G' : s.letter, height: i === 1 ? 84 : 78 })),
    player_source_listings: [{ player_id: 2, season: 2027, position: 'C', height_in: 86 }],
    teams: [{ team_id: 10, abbreviation: 'TEST' }],
    fantasy_lineups: [{ ...window, fantasy_team_id: 1, created_at: version, ...Object.fromEntries(SLOTS.flatMap((s, i) => [[`${s.column}_id`, i + 1], [`${s.column}_game_id`, null]])) }],
    games: [
      { game_id: 101, game_date: '2026-12-07', game_datetime: '2026-12-07T04:59:00Z', home_team_id: 10, away_team_id: 11, status: 'scheduled', is_exhibition: false },
      { game_id: 102, game_date: '2026-11-30', game_datetime: '2026-11-30T04:59:00Z', home_team_id: 10, away_team_id: 11, status: 'scheduled', is_exhibition: false },
      { game_id: 103, game_date: '2026-12-07', game_datetime: '2026-12-07T05:00:00Z', home_team_id: 10, away_team_id: 11, status: 'scheduled', is_exhibition: false },
      { game_id: 104, game_date: '2026-12-06', game_datetime: '2026-12-06T18:00:00Z', home_team_id: 10, away_team_id: 11, status: 'scheduled', is_exhibition: true }
    ]
  };
}

function dataFixture(access, tables = tablesFixture(), rpc) {
  const db = memoryDatabase(tables, rpc);
  const data = loadModule('lib/commissionerData.js', {
    './supabase': { supabase: db, hasSupabase: true },
    './commissionerAuth': { commissionerAccess: async () => access }
  });
  return { data, db };
}

test('each data loader denies a missing/invalid session before touching service-role storage', async () => {
  for (const cookie of [undefined, 'tampered', token.issueToken(config, Date.now() - 13 * 3600_000)]) {
    const access = await authFixture({ cookie }).auth.commissionerAccess();
    for (const method of ['listWeeks', 'loadWindow']) {
      const { data, db } = dataFixture(access);
      await assert.rejects(() => data[method]('christmas', 1), /allowed|unauthor|access/i);
      assert.equal(db.calls.length, 0, `${method} queried without access`);
    }
  }
});

test('member and token loaders retain all teams, eligibility comes from the drafted position, and the Eastern window filters', async () => {
  for (const access of [{ kind: 'member', name: 'Andrew' }, { kind: 'commissioner' }]) {
    const { data } = dataFixture(access);
    const loaded = await data.loadWindow('christmas', 1);
    assert.equal(loaded.teams.length, 8);
    assert.equal(loaded.pairs.filter((p) => p.opponentId === null).length, 8);
    assert.deepEqual(loaded.games.map((g) => g.game_id), [101]);
    const roster = loaded.teams[0].roster;
    // Drafted position only: player 2 (drafted F) is not made a C or G by profile or height.
    assert.equal(roster.find((p) => p.playerId === 1).lastName, 'Smith'); // sheet shows last names without Jr.
    assert.deepEqual([...roster.find((p) => p.playerId === 2).letters], ['F']);
    assert.deepEqual([...roster.find((p) => p.playerId === 3).letters], ['F']);
    assert.equal(loaded.teams[0].version, version);
  }
});

test('loading an observed automatic lock persists it before a schedule change can reopen the page', async () => {
  const tables = tablesFixture();
  tables.games[0].game_datetime = '2026-11-30T18:00:00Z';
  tables.games[0].game_date = '2026-11-30';
  const { data, db } = dataFixture({ kind: 'commissioner' }, tables, async () => {
    tables.fantasy_window_locks = [{ ...window, reason: 'tip-off' }];
    return { data: true, error: null };
  });
  const loaded = await data.loadWindow('christmas', 1);
  assert.equal(loaded.locked, true);
  assert.ok(db.calls.some((c) => c.rpc), 'a computed badge alone does not persist a lock');
  tables.games = [];
  assert.equal((await data.loadWindow('christmas', 1)).locked, true);
});

test('lock synchronization failure fails closed instead of serving an editable week', async () => {
  const { data } = dataFixture({ kind: 'commissioner' }, tablesFixture(), async () => ({ error: { message: 'database unavailable' } }));
  await assert.rejects(() => data.loadWindow('christmas', 1), /database unavailable/);
});

test('prefill preserves the identity of an explicit saved game that left the schedule', async () => {
  const tables = tablesFixture();
  tables.fantasy_lineups[0].center_game_id = 999;
  const { data } = dataFixture({ kind: 'commissioner' }, tables);
  const slot = (await data.loadWindow('christmas', 1)).teams[0].slots[0];
  assert.equal(slot.staleGame, true);
  assert.equal(slot.savedGameId, 999, 'the UI must be able to identify the unresolved saved game');
});

async function actionFixture({ access = { kind: 'commissioner' }, data, rpcResult = { ok: true, version }, rpcError = null } = {}) {
  const loaded = data || await dataFixture({ kind: 'commissioner' }).data.loadWindow('christmas', 1);
  const calls = [];
  const actions = loadModule('app/commissioner/actions.js', {
    'next/cache': { revalidatePath: () => {} },
    'next/navigation': { redirect: (url) => { throw new Error(`redirect:${url}`); } },
    '../../lib/commissionerAuth': { commissionerAccess: async () => access },
    '../../lib/commissionerData': { FANTASY_SEASON: 2026, loadWindow: async () => { calls.push({ read: true }); return loaded; } },
    '../../lib/supabase': { hasSupabase: true, supabase: { rpc: async (name, args) => { calls.push({ rpc: name, args }); return { data: rpcResult, error: rpcError }; } } }
  });
  const save = (patch = {}) => actions.saveTeamLineup({ seasonType: 'christmas', week: 1, teamId: 1, version, entries: entries(), ...patch });
  return { actions, save, calls, loaded };
}

test('save and lock actions authorize themselves before any read or RPC', async () => {
  const { actions, save, calls } = await actionFixture({ access: null });
  assert.match((await save()).error, /allowed/i);
  assert.match((await actions.lockWindow({ seasonType: 'christmas', week: 1 })).error, /allowed/i);
  assert.deepEqual(calls, []);
});

test('save resolves gm server-side and preserves microseconds through request and result JSON', async () => {
  const { save, calls } = await actionFixture();
  const selected = entries(); selected[0].gm = '1';
  assert.deepEqual(await save({ entries: selected }), { ok: true, version });
  const request = JSON.parse(JSON.stringify(calls.find((c) => c.rpc).args));
  assert.equal(request.p_expected_version, version);
  assert.equal(request.p_lineup.center_game_id, 101);
  assert.equal(request.p_lineup.forward1_game_id, null);
});

test('save refuses off-roster, duplicate, wrong-position and out-of-window game choices without a write', async () => {
  for (const change of [
    (e) => { e[0].playerId = 999; },
    (e) => { e[1].playerId = e[0].playerId; },
    (e) => { e[0].playerId = 4; },
    (e) => { e[0].gm = '2'; }
  ]) {
    const { save, calls } = await actionFixture();
    const selected = entries(); change(selected);
    assert.ok((await save({ entries: selected })).error);
    assert.equal(calls.filter((c) => c.rpc).length, 0);
  }
});

test('save refuses to silently clear a stale explicit game', async () => {
  const data = await dataFixture({ kind: 'commissioner' }).data.loadWindow('christmas', 1);
  Object.assign(data.teams[0].slots[0], { gm: null, staleGame: true, savedGameId: 999 });
  const { save, calls } = await actionFixture({ data });
  assert.ok((await save()).error, 'blank gm from stale prefill needs an explicit decision');
  assert.equal(calls.filter((c) => c.rpc).length, 0);
});

test('save reports transaction conflicts, locks and storage errors as failures', async () => {
  for (const [rpcResult, expected] of [[{ ok: false, error: 'conflict' }, 'conflict'], [{ ok: false, error: 'locked' }, 'locked']]) {
    const { save } = await actionFixture({ rpcResult });
    const result = await save();
    assert.equal(result[expected], true);
    assert.ok(result.error);
    assert.equal(result.ok, undefined);
  }
  const { save } = await actionFixture({ rpcError: { message: 'offline' } });
  assert.ok((await save()).error);
});

const matchupSlots = () => [{ a: 1, b: 4 }, { a: 2, b: 3 }, { a: null, b: null }, { a: null, b: null }];
const saveMatchups = (actions, patch = {}) => actions.saveMatchups({ seasonType: 'christmas', week: 1, slots: matchupSlots(), version: [], ...patch });

test('the loader gives the matchup panel its saved pairs and the version a save must match', async () => {
  const tables = tablesFixture();
  tables.fantasy_matchups = [
    { ...window, fantasy_team_id: 1, opponent_fantasy_team_id: 4 },
    { ...window, fantasy_team_id: 4, opponent_fantasy_team_id: 1 }
  ];
  const { data } = dataFixture({ kind: 'commissioner' }, tables);
  const { matchups } = await data.loadWindow('christmas', 1);
  assert.deepEqual(matchups, { source: 'saved', pairs: [[1, 4]], version: [[1, 4], [4, 1]] });
});

test('matchup save authorizes itself before any read or RPC', async () => {
  const { actions, calls } = await actionFixture({ access: null });
  assert.match((await saveMatchups(actions)).error, /allowed/i);
  assert.deepEqual(calls, []);
});

test('a PIN holder can save matchups; only complete pairs and the loaded version are sent', async () => {
  const { actions, calls } = await actionFixture({ rpcResult: { ok: true } });
  assert.deepEqual(await saveMatchups(actions, { version: [[1, 4], [4, 1]] }), { ok: true });
  const call = calls.find((c) => c.rpc);
  assert.equal(call.rpc, 'commissioner_save_matchups');
  assert.deepEqual(call.args, { p_season: 2026, p_season_type: 'christmas', p_week: 1, p_pairs: [[1, 4], [2, 3]], p_expected: [[1, 4], [4, 1]] });
});

test('matchup save refuses bad pairings, a bad version and a locked week without an RPC', async () => {
  for (const patch of [
    { slots: [{ a: 1, b: 1 }] },
    { slots: [{ a: 1, b: 4 }, { a: 4, b: 2 }] },
    { slots: [{ a: 1, b: null }] },
    { version: 'anything' },
    { version: [[1, 'x']] }
  ]) {
    const { actions, calls } = await actionFixture();
    assert.ok((await saveMatchups(actions, patch)).error);
    assert.equal(calls.filter((c) => c.rpc).length, 0);
  }
  const data = await dataFixture({ kind: 'commissioner' }).data.loadWindow('christmas', 1);
  const { actions, calls } = await actionFixture({ data: { ...data, locked: true } });
  assert.equal((await saveMatchups(actions)).locked, true);
  assert.equal(calls.filter((c) => c.rpc).length, 0);
});

test('matchup save reports conflicts, locks and storage errors as failures', async () => {
  for (const [rpcResult, flag] of [[{ ok: false, error: 'conflict' }, 'conflict'], [{ ok: false, error: 'locked' }, 'locked']]) {
    const { actions } = await actionFixture({ rpcResult });
    const result = await saveMatchups(actions);
    assert.equal(result[flag], true);
    assert.equal(result.ok, undefined);
  }
  const { actions } = await actionFixture({ rpcError: { message: 'offline' } });
  assert.ok((await saveMatchups(actions)).error);
});
