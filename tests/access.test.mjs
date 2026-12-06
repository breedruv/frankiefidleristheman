import test from 'node:test';
import assert from 'node:assert/strict';
import { localMemberBypass, memberName, requiresMember, sessionTokens, shouldVerifyUserInProxy } from '../lib/access.mjs';

test('local bypass works only on localhost in development for approved members', () => {
  assert.equal(localMemberBypass('development', 'localhost', 'Andrew'), 'Andrew');
  assert.equal(localMemberBypass('production', 'localhost', 'Andrew'), null);
  assert.equal(localMemberBypass('development', 'example.com', 'Andrew'), null);
  assert.equal(localMemberBypass('development', 'localhost', 'Other'), null);
});

test('removed password reset page remains private', () => {
  assert.equal(requiresMember('/api/auth/session', 'POST', false), false);
  assert.equal(requiresMember('/reset-password', 'GET', true), true);
});

test('only verified Supabase accounts with admin-assigned member names can own lists', () => {
  assert.equal(memberName({ email: 'andrew@example.com', email_confirmed_at: 'today', app_metadata: { member_name: 'Andrew' } }), 'Andrew');
  assert.equal(memberName({ email: 'sam@example.com', email_confirmed_at: 'today', app_metadata: { member_name: 'Sam' } }), 'Sam');
  assert.equal(memberName({ email: 'andrew@example.com', app_metadata: { member_name: 'Andrew' } }), null);
  assert.equal(memberName({ email: 'other@example.com', email_confirmed_at: 'today', user_metadata: { member_name: 'Andrew' } }), null);
  assert.equal(memberName({ email: 'other@example.com', email_confirmed_at: 'today', app_metadata: { member_name: 'Other' } }), null);
});
test('only the public scoreboard and draft board can be read without membership', () => {
  for (const path of ['/draft/players', '/compare', '/matchup', '/admin/draft', '/players/5239838', '/api/player-detail']) {
    assert.equal(requiresMember(path, 'GET', false), true);
  }
  for (const path of ['/', '/scoreboard', '/draft/board', '/api/live-stats', '/api/draft-picks', '/api/draft-config']) {
    assert.equal(requiresMember(path, 'GET', false), false);
  }
  assert.equal(requiresMember('/scoreboard', 'GET', true), true);
  assert.equal(requiresMember('/api/shortlists', 'GET', false), true);
  assert.equal(requiresMember('/api/draft-picks', 'POST', false), true);
  assert.equal(requiresMember('/admin/import', 'POST', false), true);
});
test('sign-in and sign-out endpoints can establish or clear a session', () => {
  assert.equal(requiresMember('/api/auth', 'POST', false), false);
  assert.equal(requiresMember('/api/auth', 'POST', true), false);
  assert.equal(requiresMember('/api/auth', 'DELETE', true), false);
  assert.equal(requiresMember('/auth/confirm', 'GET', true), false);
  assert.equal(requiresMember('/api/auth-other', 'POST', true), true);
  assert.equal(requiresMember('/api/auth/session', 'POST', true), false);
});
test('implicit sign-in accepts only bounded token pairs', () => {
  assert.deepEqual(sessionTokens({ access_token: 'access', refresh_token: 'refresh' }), { access_token: 'access', refresh_token: 'refresh' });
  for (const value of [null, {}, { access_token: 'access' }, { access_token: '', refresh_token: 'refresh' }, { access_token: 'x'.repeat(8193), refresh_token: 'refresh' }]) {
    assert.equal(sessionTokens(value), null);
  }
});
test('pre-draft mode allows only board and its read endpoints', () => {
  for (const path of ['/draft/players', '/api/player-detail', '/admin/draft', '/']) assert.equal(requiresMember(path, 'GET', true), true);
  for (const path of ['/draft/board', '/api/draft-picks', '/api/draft-config', '/login']) assert.equal(requiresMember(path, 'GET', true), false);
});
test('proxy skips session verification only for public API reads', () => {
  assert.equal(shouldVerifyUserInProxy('/api/draft-picks', 'GET', requiresMember('/api/draft-picks', 'GET', true)), false);
  assert.equal(shouldVerifyUserInProxy('/api/shortlists', 'GET', requiresMember('/api/shortlists', 'GET', true)), true);
  assert.equal(shouldVerifyUserInProxy('/api/draft-picks', 'POST', requiresMember('/api/draft-picks', 'POST', true)), true);
  assert.equal(shouldVerifyUserInProxy('/draft/board', 'GET', requiresMember('/draft/board', 'GET', true)), true);
  assert.equal(shouldVerifyUserInProxy('/api/player-detail', 'GET', requiresMember('/api/player-detail', 'GET', true)), true);
});

test('only the exact commissioner path skips the member gate, for every method and privacy mode', () => {
  for (const restricted of [false, true]) {
    for (const method of ['GET', 'POST']) assert.equal(requiresMember('/commissioner', method, restricted), false);
    for (const path of ['/commissioner/', '/commissioner/x', '/commissionerx', '/api/commissioner', '/matchup', '/admin/weeks']) {
      assert.equal(requiresMember(path, 'POST', restricted), true);
    }
  }
});
