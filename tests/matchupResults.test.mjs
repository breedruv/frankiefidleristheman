import test from 'node:test';
import assert from 'node:assert/strict';
import { DECISION_CASES } from './helpers/decisionCases.mjs';
import { asDecideMatchupInput, decideFromParts, decideMatchup, describeResult, effectiveResult, freezeLabel } from '../lib/matchupResults.mjs';

test('decisions follow starters, then T1, then T2, with waiting and review states', () => {
  for (const [a, b, expected] of DECISION_CASES) assert.deepEqual(decideFromParts(a, b), expected);
});

test('without review states the decision matches the existing decideMatchup helper', () => {
  for (const [a, b, expected] of DECISION_CASES) {
    if (expected.status === 'review' && expected.review_reason !== 'Tied through T2') continue;
    if ([a, b].some((s) => ['starters', 't1', 't2'].some((p) => s[p].state === 'review'))) continue;
    const old = decideMatchup(asDecideMatchupInput(a, b));
    const mapped = { decided: 'decided', pending: 'waiting', review: 'review' }[old.status];
    assert.equal(mapped, expected.status);
    if (old.status === 'decided') { assert.equal(old.winnerTeamId, expected.winner); assert.equal(old.decidedBy, expected.decided_by); }
    if (old.status === 'pending') assert.equal(old.waitingFor, expected.waiting_for);
  }
});

test('an override beats the computed result; clearing it returns to the computed one', () => {
  const row = { status: 'review', review_reason: 'Tied through T2', winner: null, decided_by: null, override_winner: null };
  assert.deepEqual(effectiveResult(row), { status: 'review', winner: null, decidedBy: null });
  assert.deepEqual(effectiveResult({ ...row, override_winner: 2, override_by: 'Sam' }), { status: 'decided', winner: 2, decidedBy: 'manual' });
  const codes = new Map([[1, 'AS (1)'], [4, 'MB (4)']]);
  assert.equal(describeResult({ status: 'decided', winner: 4, decided_by: 'starters' }, codes), 'MB (4) wins (on starters)');
  assert.equal(describeResult({ status: 'decided', winner: 4, decided_by: 'starters', override_winner: 1, override_by: 'Andrew' }, codes), 'AS (1) wins (set by Andrew)');
  assert.equal(describeResult({ status: 'waiting', waiting_for: 't1' }), 'Waiting on T1');
  assert.equal(describeResult(row), 'Needs review: Tied through T2');
});

test('the freeze label is 6 AM the day after the end date, across a month end', () => {
  assert.equal(freezeLabel('2026-12-13'), '12/14 6:00 AM ET');
  assert.equal(freezeLabel('2026-12-31'), '1/1 6:00 AM ET');
});

import { loadModule } from './helpers/commissioner-module.cjs';

function actionsFixture(member) {
  const calls = [];
  const actions = loadModule('app/admin/weeks/resultsActions.js', {
    'next/cache': { revalidatePath: () => {} },
    'next/navigation': { redirect: (url) => { throw new Error(`redirect:${decodeURIComponent(url)}`); } },
    '../../../lib/auth': { currentMember: async () => member },
    '../../../lib/supabase': { hasSupabase: true, supabase: { rpc: async (name, args) => { calls.push({ name, args }); return { data: { ok: true, version: 2 }, error: null }; } } }
  });
  return { actions, calls };
}
const form = (values) => ({ get: (k) => (k in values ? String(values[k]) : null) });
const override = { season: 2026, season_type: 'christmas', week: 1, team_a: 1, team_b: 2, version: 1, winner: 2, snapshot: '0123456789abcdef0123456789abcdef' };

test('override, reopen and confirm refuse anyone but a signed-in member before any RPC (a PIN session is not a member)', async () => {
  const { actions, calls } = actionsFixture(null);
  await assert.rejects(() => actions.setResultOverride(form(override)), /redirect:\/login/);
  await assert.rejects(() => actions.setResultOverride(form({ ...override, winner: '' })), /redirect:\/login/);
  await assert.rejects(() => actions.confirmResultsWindow(form(override)), /redirect:\/login/);
  assert.deepEqual(calls, []);
});

test('a member override sends the member name and the loaded version; reopen sends no winner', async () => {
  const { actions, calls } = actionsFixture('Sam');
  await assert.rejects(() => actions.setResultOverride(form(override)), /Winner set/);
  assert.deepEqual(calls[0], { name: 'results_set_override', args: { p_season: 2026, p_season_type: 'christmas', p_week: 1, p_team_a: 1, p_team_b: 2, p_winner: 2, p_by: 'Sam', p_version: 1 } });
  await assert.rejects(() => actions.setResultOverride(form({ ...override, winner: '' })), /Override cleared/);
  assert.equal(calls[1].args.p_winner, null);
  for (const bad of [{ season_type: 'preseason' }, { version: 0 }, { team_a: 'x' }, { winner: 'x' }]) {
    await assert.rejects(() => actions.setResultOverride(form({ ...override, ...bad })), /Invalid request/);
  }
  assert.equal(calls.length, 2);
});

test('the results list reads windows, snapshots, results and scores in one call, never as separate table reads', async () => {
  const tables = [];
  const rpcs = [];
  const query = (rows) => { const q = { order: () => q, limit: () => q, then: (ok) => Promise.resolve({ data: rows, error: null }).then(ok) }; return q; };
  const { loadResults } = loadModule('lib/resultsData.js', {
    './auth': { currentMember: async () => 'Andrew' },
    './supabase': { hasSupabase: true, supabase: {
      from: (table) => { tables.push(table); return { select: () => query(table === 'fantasy_teams' ? [{ fantasy_team_id: 1, short_code: 'AS' }] : []) }; },
      rpc: async (name) => { rpcs.push(name); return { data: {
        windows: [{ season: 2026, season_type: 'christmas', week: 1, state: 'needs_confirmation', snapshot: 'abc' }],
        results: [{ season: 2026, season_type: 'christmas', week: 1, team_a: 1, team_b: 2, override_winner: 2 }],
        scores: [{ season: 2026, season_type: 'christmas', week: 1, fantasy_team_id: 1, starter_points: 77 }]
      }, error: null }; }
    } }
  });
  const { windows } = await loadResults();
  assert.deepEqual(rpcs, ['results_preview']);
  for (const t of ['fantasy_result_windows', 'fantasy_matchup_results', 'fantasy_team_window_scores']) assert.ok(!tables.includes(t), t);
  assert.equal(windows[0].snapshot, 'abc');
  assert.equal(windows[0].results[0].override_winner, 2);
  assert.equal(windows[0].scores.get(1).starter_points, 77);
});

test('confirm sends the snapshot the member was shown and refuses a malformed one', async () => {
  const { actions, calls } = actionsFixture('Andrew');
  await assert.rejects(() => actions.confirmResultsWindow(form(override)), /confirmed and frozen/);
  assert.deepEqual(calls[0], { name: 'results_confirm_window', args: { p_season: 2026, p_season_type: 'christmas', p_week: 1, p_by: 'Andrew', p_snapshot: override.snapshot } });
  await assert.rejects(() => actions.confirmResultsWindow(form({ ...override, snapshot: 'x' })), /Invalid request/);
  assert.equal(calls.length, 1);
});
