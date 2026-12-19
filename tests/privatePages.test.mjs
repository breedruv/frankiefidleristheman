import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Member-only pages must check the member themselves (the proxy is only the first gate).
const PAGES = [
  'app/compare/page.jsx',
  'app/players/[playerId]/page.jsx',
  'app/players/centers/page.jsx',
  'app/players/forwards/page.jsx',
  'app/players/guards/page.jsx',
  'app/roster/page.jsx',
  'app/picks/page.jsx',
  'app/admin/draft/page.jsx',
  'app/design-preview/page.jsx'
];

for (const page of PAGES) {
  test(`${page} checks for a member before anything else`, () => {
    const source = readFileSync(page, 'utf8');
    const start = source.indexOf('export default async function');
    assert.ok(start >= 0, 'page must be an async server component');
    const body = source.slice(source.indexOf('{', source.indexOf(')', start)) + 1);
    assert.match(body.trimStart(), /^await requireMember\(\);/);
  });
}

test('the proxy sends anti-framing headers', () => {
  const source = readFileSync('proxy.js', 'utf8');
  assert.match(source, /X-Frame-Options', 'DENY'/);
  assert.match(source, /frame-ancestors 'none'/);
});

test('the unreachable sync route stays deleted', async () => {
  const { existsSync } = await import('node:fs');
  assert.equal(existsSync('app/api/sync/live-stats/route.js'), false);
});
