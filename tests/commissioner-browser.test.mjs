import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import JSZip from 'jszip';
import { SLOTS } from '../lib/lineupRules.mjs';

const require = createRequire(import.meta.url);
const { webpack } = require('next/dist/compiled/webpack/webpack');
const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = (name) => path.join(root, 'tests/helpers', name);

function dataFixture() {
  const window = { season_type: 'christmas', week: 1, label: 'Test round', start_date: '2026-11-30', end_date: '2026-12-06' };
  const teams = ['AS', 'BJ', 'SL', 'MB', 'John B', 'DD', 'Len', 'Brandon'].map((code, index) => ({
    teamId: index + 1, code, name: code, saved: true, version: '2026-12-05T12:00:00.123456+00:00',
    roster: Array.from({ length: 18 }, (_, i) => ({ playerId: index * 100 + i + 1, name: `${code} Player ${String(i + 1).padStart(2, '0')}`, college: 'TEST', letters: ['C', 'F', 'G'] })),
    slots: SLOTS.map((s, i) => ({ slot: s.slot, playerId: index * 100 + i + 1, gm: null, staleGame: false, savedGameId: null }))
  }));
  return { window, teams, pairs: teams.map((t) => ({ teamId: t.teamId, opponentId: null })), locked: false, lock: { locked: false, reason: null }, cutoff: null,
    matchups: { source: 'none', pairs: [], version: [] } };
}

async function bundle(output) {
  const compiler = webpack({
    mode: 'development', devtool: false, cache: false, context: root,
    entry: fixture('commissioner-browser-entry.jsx'),
    output: { path: output, filename: 'fixture.js' },
    resolve: { extensions: ['.js', '.jsx', '.mjs'], alias: {
      'next/navigation$': fixture('commissioner-browser-boundaries.js'),
      './actions$': fixture('commissioner-browser-boundaries.js')
    } },
    module: { rules: [{ test: /\.(jsx|css)$/, use: fixture('commissioner-browser-loader.cjs') }] }
  });
  try {
    await new Promise((resolve, reject) => compiler.run((error, stats) => {
      if (error) reject(error);
      else if (stats.hasErrors()) reject(new Error(stats.toString({ all: false, errors: true })));
      else resolve();
    }));
  } finally { await new Promise((resolve, reject) => compiler.close((error) => error ? reject(error) : resolve())); }
}

test('commissioner component in a real isolated browser', { timeout: 90000 }, async (t) => {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    if (!/Executable doesn't exist/.test(error.message)) throw error;
    // Use an installed isolated Chromium channel; never download a browser or use a personal profile.
    for (const channel of ['msedge', 'chrome']) {
      try { browser = await chromium.launch({ channel, headless: true }); break; } catch {}
    }
    if (!browser) { t.skip('No Chromium, Edge or Chrome executable installed. Install Playwright Chromium to run component tests.'); return; }
  }
  const output = await mkdtemp(path.join(tmpdir(), 'commissioner-browser-'));
  let server;
  try {
    await bundle(output);
    const script = await readFile(path.join(output, 'fixture.js'));
    server = createServer((request, response) => {
      response.setHeader('Content-Type', request.url === '/fixture.js' ? 'application/javascript' : 'text/html');
      response.end(request.url === '/fixture.js' ? script : '<!doctype html><html><head><title>Commissioner test</title></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;
    async function open(data = dataFixture()) {
      const page = await browser.newPage();
      page.setDefaultTimeout(3000);
      await page.route('**/*', (route) => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
      await page.goto(url);
      await page.waitForFunction(() => Boolean(window.commissionerTest));
      await page.evaluate((data) => window.commissionerTest.render(data), data);
      await expect(page.getByRole('heading', { name: 'Lineup entry', exact: true })).toBeVisible();
      return page;
    }
    const card = (page, code = 'AS') => page.getByRole('region', { name: `${code} lineup`, exact: true });
    const copy = async (page) => {
      const previousCount = await page.evaluate(() => window.commissionerTest.clipboard.length);
      await page.getByRole('button', { name: 'Copy as text', exact: true }).click();
      await page.waitForFunction((count) => window.commissionerTest.clipboard.length > count, previousCount);
      return page.evaluate(() => window.commissionerTest.clipboard.at(-1));
    };

    await t.test('all eight teams stay visible when every team is unpaired', async () => {
      const page = await open();
      try { await expect(page.getByRole('region', { name: / lineup$/ })).toHaveCount(8); await expect(page.getByRole('heading', { name: 'Not paired yet' })).toBeVisible(); }
      finally { await page.close(); }
    });

    await t.test('the matchup panel shows four slots, names unpaired teams and sends only the slots and loaded version', async () => {
      const data = dataFixture();
      data.matchups = { source: 'saved', pairs: [[1, 4]], version: [[1, 4], [4, 1]] };
      const page = await open(data);
      try {
        const panel = page.getByRole('region', { name: 'Matchups', exact: true });
        await expect(panel.getByRole('combobox')).toHaveCount(8);
        await expect(panel.getByLabel('Matchup 1 first team')).toHaveValue('1');
        await expect(panel.getByText('Not playing: BJ (2), SL (3), John B (5), DD (6), Len (7), Brandon (8)')).toBeVisible();
        await panel.getByLabel('Matchup 2 first team').selectOption('2');
        await expect(panel.getByText('Matchup 2: pick both teams or clear it.')).toBeVisible();
        await expect(panel.getByRole('button', { name: 'Save matchups' })).toBeDisabled();
        await panel.getByLabel('Matchup 2 second team').selectOption('4');
        await expect(panel.getByText('Matchup 2: MB is already in matchup 1.')).toBeVisible();
        await panel.getByLabel('Matchup 2 second team').selectOption('3');
        await panel.getByRole('button', { name: 'Save matchups' }).click();
        await expect(page.getByText('Matchups saved.', { exact: true })).toBeVisible();
        const sent = await page.evaluate(() => window.commissionerTest.matchupSaves[0]);
        assert.deepEqual(sent, { seasonType: 'christmas', week: 1, version: [[1, 4], [4, 1]],
          slots: [{ a: 1, b: 4 }, { a: 2, b: 3 }, { a: null, b: null }, { a: null, b: null }] });
      } finally { await page.close(); }
    });

    await t.test('a locked week shows the matchups read-only with no save', async () => {
      const data = dataFixture();
      Object.assign(data, { locked: true, lock: { locked: true, reason: 'manual' }, matchups: { source: 'saved', pairs: [[1, 4]], version: [[1, 4], [4, 1]] } });
      const page = await open(data);
      try {
        const panel = page.getByRole('region', { name: 'Matchups', exact: true });
        await expect(panel.getByLabel('Matchup 1 first team')).toBeDisabled();
        await expect(panel.getByRole('button', { name: 'Save matchups' })).toHaveCount(0);
      } finally { await page.close(); }
    });

    await t.test('locking discards unsaved matchup edits and shows the saved pairings', async () => {
      const data = dataFixture();
      data.matchups = { source: 'saved', pairs: [[1, 4]], version: [[1, 4], [4, 1]] };
      const page = await open(data);
      try {
        const panel = page.getByRole('region', { name: 'Matchups', exact: true });
        await panel.getByLabel('Matchup 1 second team').selectOption('2');
        const locked = { ...data, locked: true, lock: { locked: true, reason: 'manual' } };
        await page.evaluate((next) => window.commissionerTest.render(next), locked);
        await expect(panel.getByLabel('Matchup 1 second team')).toBeDisabled();
        await expect(panel.getByLabel('Matchup 1 second team')).toHaveValue('4');
      } finally { await page.close(); }
    });

    await t.test('pairing or unpairing a team keeps its unsaved lineup edits', async () => {
      const page = await open();
      try {
        const input = card(page).getByRole('combobox').first();
        await input.fill('AS Player 18'); await input.press('Enter');
        const paired = dataFixture();
        paired.pairs = paired.pairs.map((p) => ({ ...p, opponentId: p.teamId === 1 ? 4 : p.teamId === 4 ? 1 : null }));
        paired.matchups = { source: 'saved', pairs: [[1, 4]], version: [[1, 4], [4, 1]] };
        await page.evaluate((next) => window.commissionerTest.render(next), paired);
        await expect(card(page).getByRole('combobox').first()).toHaveValue('AS Player 18');
        await page.evaluate((next) => window.commissionerTest.render(next), dataFixture());
        await expect(card(page).getByRole('combobox').first()).toHaveValue('AS Player 18');
      } finally { await page.close(); }
    });

    await t.test('typing, Tab, Enter and mouse selection commit players and advance focus', async () => {
      const data = dataFixture(); data.teams[0].slots.forEach((s) => { s.playerId = null; });
      const page = await open(data);
      try {
        const boxes = card(page).getByRole('combobox');
        await boxes.nth(0).fill('AS Player 01'); await boxes.nth(0).press('Tab');
        await expect(boxes.nth(0)).toHaveValue('AS Player 01');
        await expect(card(page).getByLabel('F1 game number')).toBeFocused();
        await boxes.nth(1).fill('AS Player 02'); await boxes.nth(1).press('Enter');
        await expect(boxes.nth(1)).toHaveValue('AS Player 02'); await expect(boxes.nth(2)).toBeFocused();
        await boxes.nth(2).fill('AS Player 03'); await card(page).getByRole('option').click();
        await expect(boxes.nth(2)).toHaveValue('AS Player 03'); await expect(boxes.nth(3)).toBeFocused();
        await card(page).getByRole('button', { name: 'Save lineup' }).click();
        const saved = await page.evaluate(() => window.commissionerTest.saves[0]);
        assert.deepEqual(saved.entries.slice(0, 3).map((e) => e.playerId), [1, 2, 3]);
      } finally { await page.close(); }
    });

    await t.test('arrows never select an option outside the visible list', async () => {
      const data = dataFixture(); data.teams[0].slots.forEach((s) => { s.playerId = null; });
      const page = await open(data);
      try {
        const input = card(page).getByRole('combobox').first();
        await input.fill('AS Player');
        const shown = await card(page).getByRole('option').allTextContents();
        for (let i = 0; i < 12; i++) await input.press('ArrowDown');
        const highlighted = card(page).getByRole('option', { selected: true });
        await expect(highlighted).toHaveCount(1);
        const selected = await highlighted.textContent();
        assert.ok(shown.some((name) => name === selected));
        await input.press('Enter');
        assert.ok(selected.startsWith(await input.inputValue()));
      } finally { await page.close(); }
    });

    await t.test('Copy all sends HTML and TSV from saved rows, excluding unsaved and rejected edits', async () => {
      const page = await open();
      try {
        await card(page).getByRole('combobox').first().fill('AS Player 18');
        await card(page).getByRole('combobox').first().press('Enter');
        const contents = await copy(page);
        assert.ok(contents['text/html'].includes('colspan="6"'));
        const rows = contents['text/plain'].split('\n').map((r) => r.split('\t'));
        assert.equal(rows.length, 21); assert.ok(rows.every((r) => r.length === 26));
        assert.equal(rows[2][2], 'AS Player 01'); assert.ok(!contents['text/plain'].includes('AS Player 18'));
        await page.evaluate(() => { window.commissionerTest.saveResult = { error: 'Someone saved this lineup.', conflict: true }; });
        await card(page).getByRole('button', { name: 'Save lineup' }).click();
        await expect(card(page)).toContainText('Someone saved this lineup.');
        const afterFailure = await copy(page);
        assert.equal(afterFailure['text/plain'], contents['text/plain']);
      } finally { await page.close(); }
    });

    await t.test('clipboard denial exposes selectable saved TSV', async () => {
      const page = await open();
      try {
        await page.evaluate(() => { window.commissionerTest.clipboardFails = true; });
        await page.getByRole('button', { name: 'Copy as text', exact: true }).click();
        const fallback = page.locator('textarea'); await expect(fallback).toBeVisible();
        await fallback.focus();
        const selected = await fallback.evaluate((el) => [el.selectionStart, el.selectionEnd, el.value.length]);
        assert.deepEqual(selected, [0, selected[2], selected[2]]);
        assert.ok((await fallback.inputValue()).includes('AS Player 01'));
      } finally { await page.close(); }
    });

    await t.test('Download for Excel gives an .xlsx of the saved rows with the workbook merges', async () => {
      const page = await open();
      try {
        await card(page).getByRole('combobox').first().fill('AS Player 18');
        await card(page).getByRole('combobox').first().press('Enter');
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.getByRole('button', { name: 'Download for Excel', exact: true }).click()
        ]);
        assert.match(download.suggestedFilename(), /\.xlsx$/);
        const { default: JSZip } = await import('jszip');
        const fs = await import('node:fs');
        const zip = await JSZip.loadAsync(fs.readFileSync(await download.path()));
        const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string');
        assert.ok(sheet.includes('<mergeCell ref="B31:G31"/>') && sheet.includes('<mergeCell ref="D33:E33"/>') && sheet.includes('<mergeCell ref="P41:AA41"/>'));
        assert.ok(sheet.includes('AS Player 01'));
        assert.ok(!sheet.includes('AS Player 18'), 'unsaved typing must not be exported');
      } finally { await page.close(); }
    });

    await t.test('refreshed props replace the saved export after another tab changes a lineup', async () => {
      const page = await open();
      const otherTab = await open();
      try {
        const input = card(otherTab, 'BJ').getByRole('combobox').first();
        await input.fill('BJ Player 18'); await input.press('Enter');
        await card(otherTab, 'BJ').getByRole('button', { name: 'Save lineup' }).click();
        await expect(card(otherTab, 'BJ')).toContainText('Saved');
        const request = await otherTab.evaluate(() => window.commissionerTest.saves[0]);
        const refreshed = dataFixture();
        refreshed.teams[1].slots = request.entries.map((entry) => ({ ...entry, gm: entry.gm || null, staleGame: false }));
        refreshed.teams[1].version = '2026-12-05T12:01:00.123456+00:00';
        // Feed the server's refreshed snapshot into the existing component, preserving its React state.
        await page.evaluate((data) => window.commissionerTest.render(data), refreshed);
        assert.equal((await copy(page))['text/plain'].split('\n')[2].split('\t')[8], 'BJ Player 18');
      } finally { await page.close(); await otherTab.close(); }
    });

    await t.test('an unresolved saved game blocks silent saving and export until an explicit decision', async () => {
      const data = dataFixture();
      Object.assign(data.teams[0].slots[0], { gm: null, staleGame: true, savedGameId: 999 });
      const page = await open(data);
      try {
        await expect(card(page).getByRole('button', { name: 'Save lineup' })).toBeDisabled();
        await page.getByRole('button', { name: 'Copy as text', exact: true }).click();
        await expect(page.getByRole('status')).toContainText('Fix these saved game picks first');
        assert.equal(await page.evaluate(() => window.commissionerTest.clipboard.length), 0);
        await card(page).getByRole('button', { name: 'Use first game' }).click();
        await expect(card(page).getByRole('button', { name: 'Save lineup' })).toBeEnabled();
        await card(page).getByRole('button', { name: 'Save lineup' }).click();
        const request = await page.evaluate(() => window.commissionerTest.saves[0]);
        assert.equal(request.entries[0].gm, '');
        assert.equal(request.entries[0].confirmStale, true);
      } finally { await page.close(); }
    });

    await t.test('a pristine form displays refreshed player names as well as updated selections', async () => {
      const page = await open();
      try {
        const refreshed = dataFixture();
        refreshed.teams[1].slots[0].playerId = 118;
        refreshed.teams[1].version = '2026-12-05T12:01:00.123456+00:00';
        await page.evaluate((data) => window.commissionerTest.render(data), refreshed);
        await expect(card(page, 'BJ').getByRole('combobox').first()).toHaveValue('BJ Player 18');
        await card(page, 'BJ').getByRole('button', { name: 'Save lineup' }).click();
        assert.equal(await page.evaluate(() => window.commissionerTest.saves[0].entries[0].playerId), 118);
      } finally { await page.close(); }
    });

    await t.test('a newer saved version warns without clearing unsaved player edits', async () => {
      const page = await open();
      try {
        const input = card(page, 'BJ').getByRole('combobox').first();
        await input.fill('BJ Player 17'); await input.press('Enter');
        const refreshed = dataFixture();
        refreshed.teams[1].slots[0].playerId = 118;
        refreshed.teams[1].version = '2026-12-05T12:01:00.123456+00:00';
        await page.evaluate((data) => window.commissionerTest.render(data), refreshed);
        await expect(card(page, 'BJ').getByRole('alert')).toContainText('changed elsewhere');
        await expect(input).toHaveValue('BJ Player 17');
      } finally { await page.close(); }
    });

    await t.test('a failed locked save refreshes to persisted read-only entries', async () => {
      const page = await open();
      try {
        const locked = dataFixture(); locked.locked = true; locked.lock = { locked: true, reason: 'tip-off' };
        await page.evaluate((data) => {
          window.commissionerTest.nextData = data;
          window.commissionerTest.saveResult = { error: 'This week is locked.', locked: true };
        }, locked);
        const input = card(page).getByRole('combobox').first(); await input.fill('AS Player 18'); await input.press('Enter');
        await card(page).getByRole('button', { name: 'Save lineup' }).click();
        await expect(card(page).getByRole('combobox')).toHaveCount(0);
        await expect(card(page)).toContainText('AS Player 01');
        await expect(card(page)).not.toContainText('AS Player 18');
        await expect(card(page).getByLabel('C game number')).toBeDisabled();
        assert.ok((await copy(page))['text/plain'].includes('AS Player 01'));
      } finally { await page.close(); }
    });

    // Independent checks added after re-review. Use real single-position rosters,
    // computed theme colors and the downloaded archive, rather than trusting UI messages.
    await t.test('starter searches require the drafted letter while tiebreakers accept unknown positions', async () => {
      const data = dataFixture();
      data.teams[0].slots.forEach((s) => { s.playerId = null; });
      data.teams[0].roster.forEach((p, i) => { p.letters = i === 17 ? [] : [['C', 'F', 'G'][i % 3]]; });
      const page = await open(data);
      try {
        const boxes = card(page).getByRole('combobox');
        for (const [slotIndex, letter] of [[0, 'C'], [1, 'F'], [3, 'G'], [5, null], [6, null]]) {
          await boxes.nth(slotIndex).fill('AS Player');
          const expected = data.teams[0].roster.filter((p) => !letter || p.letters.includes(letter));
          assert.deepEqual(await card(page).getByRole('option').allTextContents(), expected.map((p) => `${p.name} ${p.college}`));
          await boxes.nth(slotIndex).press('Escape');
        }
        await boxes.nth(0).fill('AS Player 18');
        await expect(card(page)).toContainText('No C-eligible player matches');
        await expect(card(page).getByRole('option')).toHaveCount(0);
        await boxes.nth(0).press('Escape');
        await boxes.nth(5).fill('AS Player 18');
        await boxes.nth(5).press('Enter');
        await card(page).getByRole('button', { name: 'Save lineup' }).click();
        assert.equal(await page.evaluate(() => window.commissionerTest.saves[0].entries[5].playerId), 18);
      } finally { await page.close(); }
    });

    await t.test('a traded roster longer than 20 keeps the highlighted option inside the scroll viewport', async () => {
      const data = dataFixture();
      data.teams[0].slots.forEach((s) => { s.playerId = null; });
      data.teams[0].roster = Array.from({ length: 30 }, (_, i) => ({
        playerId: i + 1, name: `Candidate ${String(i + 1).padStart(2, '0')}`, college: 'TEST', letters: ['C']
      }));
      const page = await open(data);
      try {
        const input = card(page).getByRole('combobox').first();
        await input.fill('Candidate');
        await expect(card(page).getByRole('option')).toHaveCount(30);
        for (let i = 0; i < 25; i++) await input.press('ArrowDown');
        const selected = card(page).getByRole('option', { selected: true });
        const geometry = await selected.evaluate((el) => {
          const row = el.getBoundingClientRect();
          const list = el.parentElement.getBoundingClientRect();
          return { top: row.top, bottom: row.bottom, listTop: list.top, listBottom: list.bottom, scroll: el.parentElement.scrollTop };
        });
        assert.ok(geometry.scroll > 0, 'the list must actually scroll');
        assert.ok(geometry.top >= geometry.listTop && geometry.bottom <= geometry.listBottom, JSON.stringify(geometry));
        const expectedName = (await selected.textContent()).replace(' TEST', '');
        await input.press('Enter');
        await expect(input).toHaveValue(expectedName);
        await card(page).getByRole('button', { name: 'Save lineup' }).click();
        assert.equal(await page.evaluate(() => window.commissionerTest.saves[0].entries[0].playerId), 26);
      } finally { await page.close(); }
    });

    await t.test('locked saved starters warn for missing and wrong drafted positions without warning on T1/T2', async () => {
      const data = dataFixture();
      data.locked = true; data.lock = { locked: true, reason: 'manual' };
      data.teams[0].roster.forEach((p, i) => { p.letters = i === 0 || i >= 5 ? [] : [i === 1 ? 'G' : SLOTS[i]?.letter || 'F']; });
      data.ignoredMoves = [{ id: 901, player_id: 999 }, { id: 902, player_id: 998 }];
      const page = await open(data);
      try {
        await expect(card(page).getByTitle('No drafted position on file')).toHaveCount(1);
        await expect(card(page).getByTitle('Drafted at G, not F')).toHaveCount(1);
        await expect(card(page).locator('[title]')).toHaveCount(2);
        await expect(page.getByRole('alert')).toContainText('move ids 901, 902');
        await expect(card(page).getByRole('combobox')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Download for Excel' })).toBeEnabled();
      } finally { await page.close(); }
    });

    await t.test('highlighted player and college labels both meet text contrast with the actual global theme', async () => {
      const data = dataFixture(); data.teams[0].slots.forEach((s) => { s.playerId = null; });
      const page = await open(data);
      try {
        await page.addStyleTag({ content: await readFile(path.join(root, 'app/globals.css'), 'utf8') });
        await card(page).getByRole('combobox').first().fill('AS Player');
        const colors = await card(page).getByRole('option', { selected: true }).evaluate((el) => ({
          name: getComputedStyle(el).color, college: getComputedStyle(el.querySelector('span')).color,
          background: getComputedStyle(el).backgroundColor
        }));
        const luminance = (color) => color.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => {
          v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const background = luminance(colors.background);
        for (const label of ['name', 'college']) {
          const foreground = luminance(colors[label]);
          const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
          assert.ok(contrast >= 4.5, `${label}: ${contrast.toFixed(2)}:1 (${JSON.stringify(colors)})`);
        }
      } finally { await page.close(); }
    });

    await t.test('Excel download contains all saved slots at B31 with the expected 66 merges and centered headers', async () => {
      const data = dataFixture();
      data.teams.forEach((team, index) => {
        team.roster.forEach((p, i) => { p.lastName = `Family${index + 1}-${i + 1}`; });
        team.slots[0].gm = 2;
      });
      const page = await open(data);
      try {
        const input = card(page).getByRole('combobox').first();
        await input.fill('AS Player 18'); await input.press('Enter'); // unsaved edit must stay out of the file
        const pendingDownload = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Download for Excel' }).click();
        const download = await pendingDownload;
        assert.equal(download.suggestedFilename(), 'Lineups christmas 1.xlsx');
        const stream = await download.createReadStream();
        const chunks = []; for await (const chunk of stream) chunks.push(chunk);
        const archive = await JSZip.loadAsync(Buffer.concat(chunks));
        const worksheet = await archive.file('xl/worksheets/sheet1.xml').async('string');
        const parsed = await page.evaluate((source) => {
          const doc = new DOMParser().parseFromString(source, 'application/xml');
          if (doc.querySelector('parsererror')) throw new Error('Malformed worksheet XML');
          return {
            all: [...doc.querySelectorAll('c')].map((c) => c.getAttribute('s')),
            cells: Object.fromEntries([...doc.querySelectorAll('c')]
              .filter((c) => c.querySelector('v, t'))
              .map((c) => [c.getAttribute('r'), {
                text: c.querySelector('v, t').textContent, style: c.getAttribute('s'), type: c.getAttribute('t'),
                formula: c.querySelector('f')?.textContent
              }])),
            merges: [...doc.querySelectorAll('mergeCell')].map((m) => m.getAttribute('ref'))
          };
        }, worksheet);
        const expectedMerges = ['B41:M41', 'P41:AA41'];
        data.teams.forEach((team, index) => {
          const start = index < 4 ? 31 : 42;
          const [first, last, player, playerEnd, gm, college, total] = [
            ['B', 'G', 'D', 'E', 'C', 'F', 'G'], ['H', 'M', 'J', 'K', 'I', 'L', 'M'],
            ['P', 'U', 'R', 'S', 'Q', 'T', 'U'], ['V', 'AA', 'X', 'Y', 'W', 'Z', 'AA']
          ][index % 4];
          expectedMerges.push(`${first}${start}:${last}${start}`);
          assert.equal(parsed.cells[`${first}${start}`].text, `${index + 1} ${team.code}`);
          assert.ok(parsed.cells[`${first}${start}`].style !== null, 'team header carries the workbook formatting');
          [2, 3, 4, 5, 6, 8, 9].forEach((offset, slot) => {
            const row = start + offset;
            expectedMerges.push(`${player}${row}:${playerEnd}${row}`);
            assert.equal(parsed.cells[`${player}${row}`].text, `Family${index + 1}-${slot + 1}`);
            assert.equal(parsed.cells[`${college}${row}`].text, 'TEST');
            if (slot === 0) assert.equal(parsed.cells[`${gm}${row}`].text, '2');
            else assert.equal(parsed.cells[`${gm}${row}`], undefined, 'blank gm must remain blank');
          });
          assert.equal(parsed.cells[`${college}${start + 7}`].text, 'a');
          assert.equal(parsed.cells[`${total}${start + 7}`].text, '0');
          assert.equal(parsed.cells[`${total}${start + 7}`].type, null, 'total must be numeric');
          assert.equal(parsed.cells[`${total}${start + 7}`].formula, `SUM(${total}${start + 2}:${total}${start + 6})`, 'total sums the five starters, as the workbook does');
        });
        assert.equal(parsed.merges.length, 66);
        assert.deepEqual(parsed.merges.sort(), expectedMerges.sort());
        assert.ok(!worksheet.includes('Family1-18'), 'unsaved replacement must not be exported');
        for (const address of Object.keys(parsed.cells)) {
          assert.ok(!/^(A|N|O)\d+$/.test(address), `unexpected data in ${address}`);
          assert.ok(Number(address.match(/\d+$/)[0]) >= 31 && Number(address.match(/\d+$/)[0]) <= 51);
        }
        assert.equal(parsed.all.length, 21 * 26, 'every cell of B31:AA51 is written so its formatting replaces the old one');
        assert.ok(parsed.all.every((style) => style !== null), 'every cell has a style');
        const styles = await archive.file('xl/styles.xml').async('string');
        assert.match(styles, /<alignment horizontal="center" vertical="bottom"\/>/);
        assert.match(styles, /<border><left style="medium">/);
        assert.match(styles, /<name val="Arial"\/>/);
      } finally { await page.close(); }
    });

    await t.test('an unresolved saved game blocks the Excel download as well as text export', async () => {
      const data = dataFixture();
      Object.assign(data.teams[0].slots[0], { staleGame: true, savedGameId: 999 });
      const page = await open(data);
      try {
        const downloads = []; page.on('download', (download) => downloads.push(download));
        await page.getByRole('button', { name: 'Download for Excel' }).click();
        await expect(page.getByRole('status')).toContainText('Fix these saved game picks first: AS C');
        assert.equal(downloads.length, 0);
      } finally { await page.close(); }
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await browser.close();
    assert.equal(path.dirname(output), path.resolve(tmpdir()));
    assert.ok(path.basename(output).startsWith('commissioner-browser-'));
    await rm(output, { recursive: true, force: true });
  }
});
