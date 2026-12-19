import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { loadModule } from './helpers/commissioner-module.cjs';
import { issueToken } from '../lib/commissionerToken.mjs';
import { requiresMember } from '../lib/access.mjs';

const cookie = `commissioner_session=${issueToken({ pin: '1234', secret: 'test-only-commissioner-secret' })}`;
const rejectedRedirect = (url) => { throw new Error(`redirect:${url}`); };

// Call handlers without the proxy: a valid commissioner cookie must never become
// membership, even if a future path allowance accidentally reaches this code.
function routeFixture(file, member = null) {
  let dataCalls = 0;
  let memberChecks = 0;
  const read = async () => { dataCalls++; return []; };
  const query = new Proxy({}, {
    get(_, key) {
      if (key === 'then') return (resolve, reject) => Promise.resolve({ data: [], error: null }).then(resolve, reject);
      return () => query;
    }
  });
  const supabase = { from: () => { dataCalls++; return query; } };
  const stubs = {
    '../../../lib/auth': { currentMember: async () => { memberChecks++; return member; } },
    '../../../lib/commissionerAuth': { commissionerAccess: async () => ({ kind: 'commissioner' }) },
    '../../../lib/supabase': { hasSupabase: true, supabase },
    '../../../lib/queries': { getPlayerGameLog: read, getPlayerStatAverages: read, getDraftPool: read, getPoolPlayerIds: read },
    '../../../lib/pairwise': {
      getPairwiseState: read,
      getPairById: async () => { dataCalls++; return { 'Actual Winner': 'A' }; },
      savePick: async () => { dataCalls++; return { summary: {}, row: { Correct: true } }; }
    },
    '../../../lib/draftRoster': { searchDraftRoster: read },
    '../../../lib/draftState': { getDraftState: async () => { dataCalls++; return { picks: [], owners: {} }; } },
    '../../../lib/availability': { withAvailability: async (rows) => rows, getAvailability: read, clearAvailabilityCache: () => {} },
    '../../../lib/draftHistory': { getDraftHistory: read },
    '../../../lib/exhibitionStats': { getExhibitionStats: read },
    '../../../lib/sourceProfiles': { withSourceProfiles: async (rows) => rows },
    'node:fs': { existsSync: () => { dataCalls++; return false; } },
    'node:path': path,
    'csv-parse/sync': { parse: () => [] }
  };
  return { route: loadModule(file, stubs), counts: () => ({ dataCalls, memberChecks }) };
}

const privateHandlers = [
  ['app/api/draft-config/route.js', 'POST', {}],
  ['app/api/picks/route.js', 'POST', { pairId: 'test', pickSide: 'A', mode: 'collect' }],
  ['app/api/picks/route.js', 'GET'],
  ['app/api/draft-players/route.js', 'GET'],
  ['app/api/player-detail/route.js', 'GET'],
  ['app/api/player-shots/route.js', 'GET'],
  ['app/api/player-stat-averages/route.js', 'GET'],
  ['app/api/draft-picks/route.js', 'POST', {}],
  ['app/api/draft-picks/route.js', 'PATCH', {}],
  ['app/api/draft-picks/route.js', 'DELETE', {}],
  ['app/api/shortlists/route.js', 'GET'],
  ['app/api/shortlists/route.js', 'PUT', {}],
  ['app/api/injuries/route.js', 'PUT', {}],
  ['app/api/draft-board-research/route.js', 'GET']
];

for (const [file, method, body] of privateHandlers) {
  for (const commissioner of [false, true]) {
    test(`${method} ${file} rejects ${commissioner ? 'commissioner-only' : 'anonymous'} direct calls before reading or writing`, async () => {
      const { route, counts } = routeFixture(file);
      const request = new Request('http://localhost/api/test?playerId=1', {
        method,
        headers: { ...(commissioner ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const response = await route[method](request);
      assert.equal(response.status, 401, `${commissioner ? 'commissioner token' : 'no session'} is not membership`);
      assert.equal(counts().dataCalls, 0, 'denied handlers must not touch protected data');
      assert.ok(counts().memberChecks > 0, 'the handler must check membership itself');
    });
  }
}

test('a commissioner cookie cannot authorize either secret-only collection endpoint', async () => {
  let touched = 0;
  const cron = loadModule('app/api/cron/live-stats/route.js', {
    'node:crypto': { timingSafeEqual },
    '../../../../lib/liveStats': { refreshLiveStats: async () => { touched++; } }
  }, { CRON_SECRET: 'different-collector-secret' });
  const sync = loadModule('app/api/sync/live-stats/route.js', {
    '../../../../lib/supabase': { hasSupabase: true, supabase: { from: () => { touched++; } } }
  }, { LIVE_SYNC_TOKEN: 'different-sync-secret' });
  assert.equal((await cron.GET(new Request('http://localhost/api/cron/live-stats', { headers: { cookie } }))).status, 401);
  assert.equal((await sync.POST(new Request('http://localhost/api/sync/live-stats', { method: 'POST', headers: { cookie } }))).status, 401);
  assert.equal(touched, 0);
});

test('public draft configuration remains readable without a member', async () => {
  const { route } = routeFixture('app/api/draft-config/route.js');
  assert.equal((await route.GET()).status, 200);
});

for (const file of ['app/api/player-detail/route.js', 'app/api/player-stat-averages/route.js']) {
  test(`a member can still read ${file}`, async () => {
    const { route, counts } = routeFixture(file, 'Sam');
    const response = await route.GET(new Request('http://localhost/api/test?playerId=1'));
    assert.equal(response.status, 200);
    assert.ok(counts().dataCalls > 0);
  });
}

const memberActions = [
  ['app/admin/import/page.jsx', ['importCsv', 'previewCsv']],
  ['app/admin/weeks/page.jsx', ['addWeeks', 'deleteWeek', 'upsertMatchup', 'deleteMatchup', 'seed2026Schedule']],
  ['app/admin/weeks/resultsActions.js', ['setResultOverride', 'confirmResultsWindow']],
  ['app/matchup/page.jsx', ['saveLineup', 'copyProposalToTeam']],
  ['app/admin/notifications/actions.js', ['saveNotificationSettings', 'createMyTopic', 'sendTestNotification']]
];

for (const [file, names] of memberActions) {
  test(`member-only actions in ${file} cannot use the commissioner path allowance`, async () => {
    for (const name of names) {
      let checked = 0;
      let touched = 0;
      const currentMember = async () => { checked++; return null; };
      const boundary = new Proxy({}, { get: () => () => { touched++; throw new Error('Protected storage was reached'); } });
      const stubs = {
        'next/cache': { revalidatePath: () => {} },
        'next/navigation': { redirect: rejectedRedirect },
        'jszip': {},
        '../../components/CsvTemplateDownloads': {},
        '../components/RosterGroup': {},
        '../components/LineupSelector': {},
        '../components/CopyProposalButton': {},
        '../../../lib/notifyMember': { notifyTest: async () => { touched++; throw new Error('Protected storage was reached'); } },
        './ResultsSection': {},
        '../../../lib/fantasyCsv': { FANTASY_CSV_TABLES: [] },
        '../../../lib/auth': { currentMember },
        '../../lib/auth': { currentMember },
        '../../../lib/queries': boundary,
        '../../lib/queries': boundary,
        '../../lib/draftState': boundary,
        '../../../lib/supabase': { hasSupabase: true, supabase: boundary },
        '../../lib/supabase': { hasSupabase: true, supabase: boundary }
      };
      const actions = loadModule(file, stubs, {}, names);
      const form = new FormData();
      for (const [key, value] of Object.entries({
        season: '2026', season_type: 'christmas', week: '1', fantasy_team_id: '1', opponent_fantasy_team_id: '2',
        lineup_mode: 'team', center_id: '1', forward1_id: '2', forward2_id: '3', guard1_id: '4', guard2_id: '5', t1_id: '6', t2_id: '7'
      })) form.set(key, value);
      // Matchup/Admin server actions can be dispatched from an allowed page;
      // valid input and a member check here are what keep that POST harmless.
      assert.equal(requiresMember('/commissioner', 'POST', true), false);
      try { await actions[name](form); } catch (error) { assert.equal(error.message, 'redirect:/login'); }
      assert.ok(checked > 0, `${name} did not check currentMember`);
      assert.equal(touched, 0, `${name} reached protected storage`);
    }
  });
}
