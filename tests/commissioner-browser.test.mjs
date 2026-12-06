import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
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
  return { window, teams, pairs: teams.map((t) => ({ teamId: t.teamId, opponentId: null })), locked: false, lock: { locked: false, reason: null }, cutoff: null };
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
      try { await expect(page.getByRole('region')).toHaveCount(8); await expect(page.getByRole('heading', { name: 'Not paired yet' })).toBeVisible(); }
      finally { await page.close(); }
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
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await browser.close();
    assert.equal(path.dirname(output), path.resolve(tmpdir()));
    assert.ok(path.basename(output).startsWith('commissioner-browser-'));
    await rm(output, { recursive: true, force: true });
  }
});
