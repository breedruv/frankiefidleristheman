import test from 'node:test';
import assert from 'node:assert/strict';
import { commissionerConfig, issueToken, pinMatches, verifyToken } from '../lib/commissionerToken.mjs';
import { effectiveOwners, offPoolMoves } from '../lib/effectiveRoster.mjs';
import { easternDay, gmForGame, gamesInWindow, draftedLetters, parseGm, resolveGame, sheetLastName, validateLineup } from '../lib/lineupRules.mjs';
import { firstTipOff, lockState } from '../lib/windowLock.mjs';
import { buildGrid, toHtml, toTsv } from '../lib/lineupGrid.mjs';

const config = { pin: '1234', secret: 'a-long-signing-secret' };

test('commissioner config needs a 4-digit PIN and a long secret', () => {
  assert.deepEqual(commissionerConfig({ COMMISSIONER_PIN: '1234', COMMISSIONER_SECRET: 'a-long-signing-secret' }), config);
  assert.equal(commissionerConfig({ COMMISSIONER_PIN: '12345', COMMISSIONER_SECRET: 'a-long-signing-secret' }), null);
  assert.equal(commissionerConfig({ COMMISSIONER_PIN: '1234', COMMISSIONER_SECRET: 'short' }), null);
  assert.equal(commissionerConfig({}), null);
});

test('PIN comparison', () => {
  assert.equal(pinMatches(' 1234 ', '1234'), true);
  assert.equal(pinMatches('1235', '1234'), false);
  assert.equal(pinMatches(undefined, '1234'), false);
});

test('tokens verify, expire, and reject tampering and rotation', () => {
  const now = 1_000_000;
  const token = issueToken(config, now);
  assert.equal(verifyToken(token, config, now + 1000), true);
  assert.equal(verifyToken(token, config, now + 13 * 3600 * 1000), false);
  assert.equal(verifyToken(token + 'x', config, now), false);
  assert.equal(verifyToken(token.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')), config, now), false);
  assert.equal(verifyToken(token, { ...config, pin: '9999' }, now), false);
  assert.equal(verifyToken(token, { ...config, secret: 'another-long-secret!' }, now), false);
  assert.equal(verifyToken(token, null, now), false);
  assert.equal(verifyToken('', config, now), false);
  assert.equal(verifyToken('a.b.c', config, now), false);
});

test('effective roster layers trades over draft picks', () => {
  const teams = [{ fantasy_team_id: 1, short_code: 'AS' }, { fantasy_team_id: 2, short_code: 'BJ' }];
  const picks = [{ player_id: 10, team_code: 'A/S' }, { player_id: 11, team_code: 'BJ' }, { player_id: 12, team_code: 'BJ' }];
  const moves = [
    { id: 2, player_id: 10, to_team_id: 2, move_date: '2026-12-01' },
    { id: 1, player_id: 10, to_team_id: 1, move_date: '2026-12-01' },
    { id: 3, player_id: 11, to_team_id: 1, move_date: '2027-01-05' },
    { id: 4, player_id: 99, to_team_id: 1, move_date: '2026-12-01' },
    { id: 5, player_id: 12, to_team_id: null, move_date: null }
  ];
  const owners = effectiveOwners(picks, moves, teams, '2026-12-06');
  assert.equal(owners.get(10), 2); // same-day moves apply in id order
  assert.equal(owners.get(11), 2); // future trade ignored
  assert.equal(owners.has(99), false); // never drafted
  assert.equal(owners.has(12), false); // undated release applies
  assert.equal(effectiveOwners(picks, moves, teams, '2027-01-10').get(11), 1);
});

test('gm parsing', () => {
  assert.deepEqual(parseGm(''), { number: null });
  assert.deepEqual(parseGm(' 2 '), { number: 2 });
  assert.deepEqual(parseGm('2 (Bay)'), { number: 2 });
  for (const bad of ['0', '-1', '1.5', 'abc']) assert.ok(parseGm(bad).error);
});

const games = [
  { game_id: 3, game_date: '2026-12-02', game_datetime: '2026-12-03T00:00:00Z', home_team_id: 1, away_team_id: 9, status: 'scheduled' },
  { game_id: 1, game_date: '2026-12-01', game_datetime: '2026-12-01T23:00:00Z', home_team_id: 1, away_team_id: 8, status: 'scheduled' },
  { game_id: 2, game_date: '2026-12-02', game_datetime: '2026-12-02T23:00:00Z', home_team_id: 7, away_team_id: 2, status: 'scheduled' }
];

test('Eastern day beats a UTC date and windows filter on it', () => {
  assert.equal(easternDay(games[0]), '2026-12-02'); // 7 PM ET on Dec 2
  const inWindow = gamesInWindow(games, '2026-12-02', '2026-12-02');
  assert.deepEqual(inWindow.map((g) => g.game_id).sort(), [2, 3]);
});

test('game numbers resolve to the Nth scheduled game and back', () => {
  assert.deepEqual(resolveGame(games, null, 1), { gameId: null });
  assert.deepEqual(resolveGame(games, 1, 1), { gameId: 1 });
  assert.deepEqual(resolveGame(games, 2, 1), { gameId: 3 });
  assert.ok(resolveGame(games, 3, 1).error);
  assert.deepEqual(gmForGame(games, 3, 1), { number: 2, stale: false });
  assert.deepEqual(gmForGame(games, 2, 1), { number: null, stale: true });
  assert.deepEqual(gmForGame(games, null, 1), { number: null, stale: false });
});

test('eligibility is the drafted position only', () => {
  assert.deepEqual([...draftedLetters('G')], ['G']);
  assert.deepEqual([...draftedLetters(' c ')], ['C']);
  for (const bad of ['', null, undefined, 'G-F', 'X']) assert.equal(draftedLetters(bad).size, 0);
});

test('lineup validation', () => {
  const players = new Map([
    [1, { collegeTeamId: 1, letters: new Set(['C']) }],
    [2, { collegeTeamId: 1, letters: new Set(['F']) }],
    [3, { collegeTeamId: 1, letters: new Set(['F']) }],
    [4, { collegeTeamId: 1, letters: new Set(['G']) }],
    [5, { collegeTeamId: 1, letters: new Set(['G']) }],
    [6, { collegeTeamId: 1, letters: new Set(['C']) }],
    [7, { collegeTeamId: 1, letters: new Set() }]
  ]);
  const rosterIds = new Set([1, 2, 3, 4, 5, 6, 7]);
  const entries = ['C', 'F1', 'F2', 'G1', 'G2', 'T1', 'T2'].map((slot, i) => ({ slot, playerId: i + 1, gm: '' }));
  const ok = validateLineup(entries, { rosterIds, players, games });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.lineup.center_id, 1);
  assert.equal(ok.lineup.t2_game_id, null);
  const bad = entries.map((e) => ({ ...e }));
  bad[1].playerId = 4; // guard at forward
  bad[2].playerId = 99; // off roster
  bad[3].playerId = 1; // duplicate of C
  bad[4].gm = '9';
  bad[5].gm = 'x';
  bad[6].playerId = '';
  const result = validateLineup(bad, { rosterIds, players, games });
  assert.equal(result.errors.length, 6);
  assert.equal(validateLineup(entries, { rosterIds: new Set([1]), players, games }).errors.length, 6);
});

test('first tip-off covers blank and specified games and ignores postponed or untimed ones', () => {
  const lineup = { center_id: 1, center_game_id: null, forward1_id: 2, forward1_game_id: 3 };
  const college = new Map([[1, 1], [2, 1]]);
  assert.equal(firstTipOff([lineup], college, games), '2026-12-01T23:00:00.000Z');
  assert.equal(firstTipOff([{ forward1_id: 2, forward1_game_id: 3 }], college, games), '2026-12-03T00:00:00.000Z');
  const postponed = games.map((g) => (g.game_id === 1 ? { ...g, status: 'Postponed' } : g));
  assert.equal(firstTipOff([lineup], college, postponed), '2026-12-03T00:00:00.000Z');
  assert.equal(firstTipOff([lineup], college, games.map((g) => ({ ...g, game_datetime: null }))), null);
  assert.equal(firstTipOff([], college, games), null);
});

test('lock state: stored lock, passed cutoff, or open', () => {
  const cutoff = '2026-12-01T23:00:00.000Z';
  assert.deepEqual(lockState({ reason: 'manual' }, null), { locked: true, reason: 'manual' });
  assert.equal(lockState(null, cutoff, Date.parse(cutoff)).locked, true);
  assert.equal(lockState(null, cutoff, Date.parse(cutoff) - 1).locked, false);
  assert.equal(lockState(null, null).locked, false);
});

const team = (number, code) => ({
  number, code,
  slots: ['C', 'F', 'F', 'G', 'G', 'T1', 'T2'].map((slot, i) => ({ gm: i === 1 ? 2 : '', player: `${code}${i}`, college: 'Tex' }))
});
const eight = [[1, 'AS'], [2, 'BJ'], [3, 'SL'], [4, 'MB'], [5, 'John B'], [6, 'DD'], [7, 'Len'], [8, 'Brandon']].map(([n, c]) => team(n, c));

test('grid matches the workbook layout (B31:AA51)', () => {
  const grid = buildGrid(eight);
  assert.equal(grid.length, 21);
  assert.ok(grid.every((row) => row.length === 26));
  const at = (row, col) => grid[row][col].text;
  assert.equal(at(0, 0), '1 AS'); assert.equal(grid[0][0].colspan, 6);
  assert.equal(at(0, 6), '2 BJ'); assert.equal(at(0, 14), '3 SL'); assert.equal(at(0, 20), '4 MB');
  assert.equal(at(1, 1), 'gm'); assert.equal(at(1, 2), 'player'); assert.equal(at(1, 4), 'team');
  assert.equal(at(2, 0), 'C'); assert.equal(at(2, 2), 'AS0'); assert.equal(grid[2][2].colspan, 2); assert.equal(at(2, 4), 'Tex');
  assert.equal(at(3, 1), '2'); assert.equal(at(3, 0), 'F');
  assert.equal(at(7, 0), 'Total'); assert.equal(at(7, 4), 'a'); assert.equal(at(7, 5), '0');
  assert.equal(at(8, 0), 'T1'); assert.equal(at(9, 0), 'T2'); assert.equal(at(9, 2), 'AS6');
  assert.equal(grid[10][0].colspan, 12); assert.equal(grid[10][14].colspan, 12);
  assert.equal(at(11, 0), '5 John B'); assert.equal(at(11, 20), '8 Brandon'); assert.equal(at(20, 20 + 2), 'Brandon6');
  assert.ok(grid[2].slice(12, 14).every((c) => c.text === '' && c.colspan === 1)); // N:O gap
});

test('TSV has 21 rows of 26 columns and HTML spans match the merges', () => {
  const grid = buildGrid(eight);
  const rows = toTsv(grid).split('\n');
  assert.equal(rows.length, 21);
  assert.ok(rows.every((r) => r.split('\t').length === 26));
  assert.ok(rows[0].startsWith('1 AS\t\t\t\t\t\t2 BJ'));
  const html = toHtml(grid);
  assert.equal((html.match(/<tr>/g) || []).length, 21);
  assert.ok(html.includes('<td colspan="6">1 AS</td>'));
  assert.ok(html.includes('<td colspan="2">AS0</td>'));
  assert.equal(toHtml(buildGrid([{ number: 1, code: 'A<S', slots: [] }, ...eight.slice(1)])).includes('A&lt;S'), true);
  // every HTML row accounts for 26 columns once colspans are counted
  for (const row of html.split('<tr>').slice(1)) {
    const spans = [...row.matchAll(/<td(?: colspan="(\d+)")?>/g)].reduce((n, m) => n + Number(m[1] || 1), 0);
    assert.equal(spans, 26);
  }
});

test('a drafted player can come back after being released (pool is the draft, not current owners)', () => {
  const teams = [{ fantasy_team_id: 1, short_code: 'AS' }, { fantasy_team_id: 2, short_code: 'BJ' }];
  const picks = [{ player_id: 10, team_code: 'AS' }];
  const moves = [
    { id: 1, player_id: 10, to_team_id: null, move_date: '2026-12-01' },
    { id: 2, player_id: 10, to_team_id: 2, move_date: '2026-12-02' },
    { id: 3, player_id: 77, to_team_id: 2, move_date: '2026-12-02' }
  ];
  const owners = effectiveOwners(picks, moves, teams, '2026-12-06');
  assert.equal(owners.get(10), 2);
  assert.equal(owners.has(77), false);
});

test('C/F/G slots need a drafted position on file; T1/T2 do not', () => {
  const players = new Map([[1, { collegeTeamId: 1, letters: new Set() }]]);
  const only = (slot) => validateLineup([{ slot, playerId: 1, gm: '' }], { rosterIds: new Set([1]), players, games }).errors.filter((e) => e.startsWith(`${slot}:`));
  assert.equal(only('C').length, 1);
  assert.match(only('G1')[0], /no drafted position on file/);
  assert.equal(only('T1').length, 0);
});

test('an untimed first game does not hide a later known tip; suspended games still count', () => {
  const g = (id, tip, status = 'scheduled') => ({ game_id: id, game_datetime: tip, home_team_id: 1, away_team_id: 50 + id, status });
  const college = new Map([[1, 1]]);
  const lineup = { center_id: 1, center_game_id: null };
  assert.equal(firstTipOff([lineup], college, [g(1, null), g(2, '2026-12-02T00:00:00Z')]), '2026-12-02T00:00:00.000Z');
  assert.equal(firstTipOff([lineup], college, [g(1, '2026-12-01T00:00:00Z', 'Suspended'), g(2, '2026-12-02T00:00:00Z')]), '2026-12-01T00:00:00.000Z');
  assert.equal(firstTipOff([{ center_id: 1, center_game_id: 1 }], college, [g(1, '2026-12-01T00:00:00Z', 'Suspended')]), '2026-12-01T00:00:00.000Z');
  assert.equal(firstTipOff([{ center_id: 1, center_game_id: 1 }], college, [g(1, '2026-12-01T00:00:00Z', 'Canceled')]), null);
});

test('off-pool moves are reported, never applied', () => {
  const picks = [{ player_id: 10, team_code: 'AS' }];
  const moves = [{ id: 1, player_id: 10, to_team_id: 2, move_date: null }, { id: 2, player_id: 77, to_team_id: 2, move_date: null }];
  assert.deepEqual(offPoolMoves(picks, moves).map((m) => m.id), [2]);
});

import { buildXlsx, columnName, sheetXml, stylesXml } from '../lib/lineupXlsx.mjs';
import { LINEUP_STYLES } from '../lib/lineupStyles.mjs';

test('column names', () => {
  assert.deepEqual([0, 1, 7, 15, 21, 26, 27].map(columnName), ['A', 'B', 'H', 'P', 'V', 'AA', 'AB']);
});

test('xlsx merges and cells sit where the workbook has them (B31:AA51)', async () => {
  const grid = buildGrid(eight);
  const { merges, xml } = sheetXml(grid);
  // Same merges as Andrew's Scoreboard sheet: headers B:G H:M P:U V:AA, spacers B41:M41 P41:AA41, players D:E ...
  for (const m of ['B31:G31', 'H31:M31', 'P31:U31', 'V31:AA31', 'D33:E33', 'J33:K33', 'R33:S33', 'X33:Y33', 'D39:E39', 'D40:E40', 'B41:M41', 'P41:AA41', 'B42:G42', 'V42:AA42', 'D51:E51', 'X51:Y51']) {
    assert.ok(merges.includes(m), `missing merge ${m}`);
  }
  assert.equal(merges.length, 8 + 7 * 8 + 2);
  const style = (address) => xml.match(new RegExp(`<c r="${address}" s="(\\d+)"`))?.[1];
  assert.ok(xml.includes('t="inlineStr"><is><t>1 AS</t></is></c>') && xml.includes('<c r="B31" s="'));
  assert.ok(xml.includes('<is><t>8 Brandon</t></is></c>') && xml.includes('<c r="V42" s="'));
  assert.match(xml, /<c r="D33" s="\d+" t="inlineStr"><is><t>AS0<\/t><\/is><\/c>/);
  assert.match(xml, /<c r="C34" s="\d+"><v>2<\/v><\/c>/); // gm 2 is a number, like the workbook
  assert.match(xml, /<c r="F38" s="\d+" t="inlineStr"><is><t>a<\/t><\/is><\/c>/);
  assert.match(xml, /<c r="G38" s="\d+"><f>SUM\(G33:G37\)<\/f><v>0<\/v><\/c>/); // the workbook's Total formula
  assert.match(xml, /<c r="G49" s="\d+"><f>SUM\(G44:G48\)<\/f>/);
  assert.match(xml, /<c r="AA49" s="\d+"><f>SUM\(AA44:AA48\)<\/f>/);
  assert.match(xml, /<c r="N35" s="\d+"\/>/); // the gap columns are written blank with their formatting
  assert.notEqual(style('B31'), style('B33'), 'header and slot rows are formatted differently');
  assert.equal(xml.match(/<c r=/g).length, 21 * 26, 'every cell of B31:AA51 is written');
  assert.ok(xml.includes('<c r="B42" s="') && xml.includes('<is><t>5 John B</t></is>'));
  assert.ok(xml.includes('<row r="51"'));
  const styles = stylesXml();
  const xfCount = Number(styles.match(/<cellXfs count="(\d+)"/)[1]);
  assert.equal(xfCount, LINEUP_STYLES.xfs.length * 2); // plus struck-through twins (used by the Rosters sheet)
  assert.ok(LINEUP_STYLES.grid.length === 21 && LINEUP_STYLES.grid.every((row) => row.length === 26 && row.every((i) => i >= 0 && i < LINEUP_STYLES.xfs.length)));
  assert.match(styles, /<border><left style="medium"><color rgb="FF000000"\/><\/left>/);
  assert.match(styles, /<name val="Marlett"\/><charset val="2"\/>/); // the "a" in the Total row
  const bytes = await buildXlsx(grid, 'uint8array');
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b); // zip signature
});

test('the sheet shows last names only, without suffixes', () => {
  const cases = [
    ['Thomas Jr.', 'Dedan Thomas Jr.', 'Thomas'], ['Branch III', 'Bruce Branch III', 'Branch'], ['West Jr', '', 'West'],
    ['Riley IV', '', 'Riley'], ['Ngongba II', '', 'Ngongba'], ['De Ridder', 'Thijs De Ridder', 'De Ridder'],
    ['Kaufman-Renn', '', 'Kaufman-Renn'], ['Vokietaitis', '', 'Vokietaitis'], ['Boumtje Boumtje', '', 'Boumtje Boumtje'],
    [null, 'Tre Singleton', 'Singleton'], ['', 'Thijs De Ridder', 'De Ridder'], [null, 'Madonna', 'Madonna'], ['V', '', 'V']
  ];
  for (const [last, full, want] of cases) {
    // With only a full name, everything after the first word is the last name ("De Ridder"); the players table has it split.
    assert.equal(sheetLastName(last, full), want, `${last} / ${full}`);
  }
});

test('a saved game that does not involve the player college never sets the lock cutoff', () => {
  const foreign = { game_id: 9, game_datetime: '2026-12-01T00:00:00Z', home_team_id: 20, away_team_id: 30, status: 'scheduled' };
  const mine = { game_id: 8, game_datetime: '2026-12-02T00:00:00Z', home_team_id: 10, away_team_id: 31, status: 'scheduled' };
  const college = new Map([[1, 10]]);
  assert.equal(firstTipOff([{ center_id: 1, center_game_id: 9 }], college, [foreign, mine]), null);
  assert.equal(firstTipOff([{ center_id: 1, center_game_id: 8 }], college, [foreign, mine]), '2026-12-02T00:00:00.000Z');
  assert.equal(firstTipOff([{ center_id: 1, center_game_id: null }], college, [foreign, mine]), '2026-12-02T00:00:00.000Z');
});

import { buildRosterGrid } from '../lib/rosterGrid.mjs';
import { ROSTER_LAYOUT } from '../lib/lineupXlsx.mjs';
import { ROSTER_STYLES } from '../lib/rosterStyles.mjs';

function rosterTeam(number, code, over = {}) {
  const drafted = [
    { round: 0, position: 'C', last: 'Vokietaitis', college: 'TEX' }, { round: 9, position: 'C', last: 'Condon', college: 'UF' }, { round: 12, position: 'C', last: 'Ratliff', college: 'USC' },
    ...[2, 4, 5, 8, 10].map((round) => ({ round, position: 'F', last: `F${round}`, college: 'X' })),
    ...[1, 3, 6, 7, 11].map((round) => ({ round, position: 'G', last: `G${round}`, college: 'X' })),
    ...[13, 14, 15, 16, 17].map((round, i) => ({ round, position: 'FGCGF'[i], last: `S${round}`, college: 'X' }))
  ].map((p) => ({ ...p, traded: false }));
  return { number, code, drafted: over.drafted ?? drafted, tradedIn: over.tradedIn ?? [] };
}

test('rosters grid: rounds, franchise, supplemental positions, blanks and labels', () => {
  const teams = Array.from({ length: 8 }, (_, i) => rosterTeam(i + 1, `T${i + 1}`));
  const grid = buildRosterGrid(teams);
  assert.equal(grid.length, 27); assert.ok(grid.every((row) => row.length === 9));
  assert.deepEqual(grid.map((row) => row[0].text).filter(Boolean), ['Owner', 'C', 'C', 'C', 'F', 'F', 'F', 'F', 'F', 'G', 'G', 'G', 'G', 'G', 'SUPP', 'SUPP', 'SUPP', 'SUPP', 'SUPP', 'Trades', 'Trades', 'Trades', 'Trades']);
  assert.equal(grid[0][1].text, 'T1'); assert.equal(grid[0][8].text, 'T8');
  assert.equal(grid[1][1].text, 'F - Vokietaitis - TEX'); // franchise pick first
  assert.equal(grid[2][1].text, '9 - Condon - UF');
  assert.equal(grid[5][1].text, '2 - F2 - X'); assert.equal(grid[9][1].text, '10 - F10 - X'); // ordered by round
  assert.equal(grid[11][1].text, '1 - G1 - X');
  assert.equal(grid[17][1].text, 'F - S13 - X'); assert.equal(grid[18][1].text, 'G - S14 - X'); // supplemental: position, not round
  assert.equal(grid[4][1].text, ''); assert.equal(grid[16][1].text, '');
  assert.ok(grid.slice(23).every((row) => row.slice(1).every((cell) => cell.text === ''))); // Trades stay blank without trades
  assert.ok(grid.flat().every((cell) => !cell.strike));
});

test('rosters grid: a traded player is struck through at home and listed under Trades for the new team', () => {
  const home = rosterTeam(1, 'AS'); home.drafted[1].traded = true;
  const gets = rosterTeam(2, 'BJ', { tradedIn: [{ position: 'C', last: 'Condon', college: 'UF' }] });
  const grid = buildRosterGrid([home, gets, ...Array.from({ length: 6 }, (_, i) => rosterTeam(i + 3, `T${i + 3}`))]);
  assert.equal(grid[2][1].text, '9 - Condon - UF'); assert.equal(grid[2][1].strike, true);
  assert.equal(grid[23][2].text, 'C - Condon - UF'); assert.ok(!grid[23][2].strike);
  const xml = sheetXml(grid, ROSTER_LAYOUT).xml;
  const struck = Number(xml.match(/<c r="C5" s="(\d+)"/)[1]);
  assert.ok(struck >= ROSTER_STYLES.xfs.length, 'struck cell uses the struck-through twin format');
  assert.ok(stylesXml(ROSTER_STYLES).includes('<strike/>'));
  assert.match(xml, /<c r="B3" s="\d+" t="inlineStr"><is><t>Owner<\/t>/);
  assert.equal(xml.match(/<c r=/g).length, 27 * 9);
});

test('rosters grid refuses to drop players when a group overflows', () => {
  const team = rosterTeam(1, 'AS'); team.drafted.push({ round: 3, position: 'C', last: 'Extra', college: 'X', traded: false });
  assert.throws(() => buildRosterGrid([team]), /AS has 4 players for the C rows/);
  const many = rosterTeam(1, 'AS', { tradedIn: Array.from({ length: 5 }, () => ({ position: 'G', last: 'Z', college: 'X' })) });
  assert.throws(() => buildRosterGrid([many]), /Trades rows/);
});
