import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadModule } = require('./helpers/commissioner-module.cjs');

// The Matchup page's team-lineup writes must go through the lock-checked database function,
// never straight into fantasy_lineups (tasks/commissioner-lock-matchup.md).
function setup({ startDate = '2999-01-01', rpcResult = { ok: true } } = {}) {
  const calls = { rpc: [], upserts: [], redirects: [] };
  const query = (table) => {
    const q = {
      select: () => q, eq: () => q,
      maybeSingle: async () => ({ data: table === 'fantasy_weeks' ? (startDate ? { start_date: startDate } : null) : table === 'fantasy_lineup_proposals' ? PROPOSAL : null, error: null }),
      upsert: async (rows) => { calls.upserts.push({ table, rows }); return { error: null }; }
    };
    return q;
  };
  const supabase = {
    from: query,
    rpc: async (name, args) => { calls.rpc.push({ name, args }); return { data: rpcResult, error: null }; }
  };
  const redirect = (url) => { calls.redirects.push(url); throw new Error(`redirect:${url}`); };
  const stubs = {
    'next/cache': { revalidatePath: () => {} },
    'next/navigation': { redirect },
    '../components/RosterGroup': {}, '../components/LineupSelector': {}, '../components/CopyProposalButton': {}, '../components/AutoSubmitSelect': {},
    '../../lib/auth': { currentMember: async () => 'Andrew' },
    '../../lib/queries': {}, '../../lib/draftState': {},
    '../../lib/teamRoster': { currentTeamPicks: async () => [], easternToday: () => '2026-12-19' },
    '../../lib/supabase': { hasSupabase: true, supabase }
  };
  const actions = loadModule('app/matchup/page.jsx', stubs, {}, ['saveLineup', 'copyProposalToTeam']);
  return { actions, calls };
}

const PROPOSAL = Object.fromEntries(['center', 'forward1', 'forward2', 'guard1', 'guard2', 't1', 't2']
  .flatMap((slot, i) => [[`${slot}_id`, i + 1], [`${slot}_game_id`, null]]));
const form = (extra = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    season: '2026', season_type: 'christmas', week: '1', fantasy_team_id: '1', lineup_mode: 'team',
    center_id: '1', forward1_id: '2', forward2_id: '3', guard1_id: '4', guard2_id: '5', t1_id: '6', t2_id: '7', ...extra
  })) data.set(key, value);
  return data;
};
const run = async (fn, data) => { try { await fn(data); } catch (error) { return error.message; } return null; };

test('a team save goes through matchup_save_team_lineup and never writes fantasy_lineups directly', async () => {
  const { actions, calls } = setup();
  const result = await run(actions.saveLineup, form());
  assert.match(result, /saved=1/);
  assert.deepEqual(calls.rpc.map((c) => c.name), ['matchup_save_team_lineup']);
  assert.equal(calls.rpc[0].args.p_team, 1);
  assert.equal(calls.rpc[0].args.p_lineup.center_id, 1);
  assert.equal(calls.upserts.filter((u) => u.table === 'fantasy_lineups').length, 0);
});

test('a window locked on /commissioner is refused with its own message', async () => {
  const { actions } = setup({ rpcResult: { ok: false, error: 'locked' } });
  assert.match(await run(actions.saveLineup, form()), /save_error=commissionerlocked/);
});

test('copying a proposal to the team lineup also goes through the lock-checked function', async () => {
  const { actions, calls } = setup();
  assert.match(await run(actions.copyProposalToTeam, form()), /saved=copied/);
  assert.deepEqual(calls.rpc.map((c) => c.name), ['matchup_save_team_lineup']);
  assert.equal(calls.upserts.filter((u) => u.table === 'fantasy_lineups').length, 0);
  const locked = setup({ rpcResult: { ok: false, error: 'locked' } });
  assert.match(await run(locked.actions.copyProposalToTeam, form()), /save_error=commissionerlocked/);
});

test('the 1:00 PM start-date lock and an unknown window are refused before the database function is called', async () => {
  const past = setup({ startDate: '2020-01-01' });
  assert.match(await run(past.actions.saveLineup, form()), /save_error=locked/);
  assert.match(await run(past.actions.copyProposalToTeam, form()), /save_error=locked/);
  assert.equal(past.calls.rpc.length, 0);
  const none = setup({ startDate: null });
  assert.match(await run(none.actions.saveLineup, form()), /save_error=week/);
  assert.equal(none.calls.rpc.length, 0);
});

test('a proposal save ignores the commissioner lock (only the 1:00 PM rule applies)', async () => {
  const { actions, calls } = setup({ rpcResult: { ok: false, error: 'locked' } });
  assert.match(await run(actions.saveLineup, form({ lineup_mode: 'proposal' })), /saved=1/);
  assert.equal(calls.rpc.length, 0);
  assert.equal(calls.upserts.filter((u) => u.table === 'fantasy_lineup_proposals').length, 1);
});
