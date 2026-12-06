# Commissioner regression tests

Run the normal suites from the repository root:

```powershell
npm test
npm run test:py
```

The commissioner tests are included automatically. They assert intended behavior;
do not skip a failing regression merely to make the suite green.

| File | What it proves |
| --- | --- |
| `commissioner-regressions.test.mjs` | Eligibility, historical roster moves, block recipients, untimed/suspended tips and Eastern DST boundaries |
| `commissioner-server.test.mjs` | Real access/session functions, cookie flags, loader authorization, 2027 source filtering, Eastern queries, stale game preservation, save validation and version strings |
| `commissioner-authorization.test.mjs` | Direct private-handler denial for anonymous/commissioner-only requests; existing member actions authorize themselves without proxy protection; public configuration stays public |
| `commissioner-browser.test.mjs` | Real component keyboard flow, refreshed saved state, lock responses, saved-only clipboard content, both MIME types, fallback and unpaired teams |
| `commissioner-storage.test.mjs` | Actual migration/RPC behavior in PostgreSQL, concurrent saves/locks, crossing tip-off while waiting, exact microsecond versions and irreversible locks |
| `test_commissioner_export.py` | Actual JavaScript TSV pasted at the B31 offsets and parsed by the real Python importer; all eight teams' player/game IDs match |

The server tests compile the actual source with Next's installed compiler. They
replace authentication, cookie, cache and storage boundaries rather than starting
Next or contacting Supabase/ESPN. The query fixture applies filters to fixture rows,
so an incorrect season or Eastern-day query changes the test result. The direct
handler tests cover the older proxy-only authorization gaps identified in review;
failures there do not demonstrate an HTTP bypass through `/commissioner`.

The browser tests bundle the actual component using installed Next tooling into
an OS temporary directory and serve it on loopback. Actions, router and clipboard
are controlled test boundaries. They use Playwright Chromium or an isolated
installed Edge/Chrome browser. If none is installed, the suite explicitly skips;
it does not download one. No application routes, production cookies or database
credentials are used. These are component tests, not full Next Server Action
transport tests: cross-origin POST rejection still needs an HTTP-level check.

## Recorded run (2026-12-05)

The final JavaScript run used the working folder after the concurrent application
fix commits `deca9ab4` and `a11d16a2`: **169 tests, 152 passed, 16 failed, 1 skipped**.
Fourteen failures reproduce the seven older proxy-only route guards, once with
no session and once with a commissioner cookie. One browser scenario fails
because a refreshed selection updates its player ID but leaves the old name in
the untouched input (`PlayerBox` initializes text once). Node counts the failed
containing browser suite as the sixteenth failure. These assertions remain active.
The other nine browser scenarios pass in isolated Edge Chromium.

The PostgreSQL suite skips because no dedicated local test database is configured.
All **37 Python tests pass**, including the JavaScript-export/Python-importer
contract check. `npm run build` also passed during this test-writing session.
Application fixes occurred concurrently; this work changed tests and this guide.

## Local PostgreSQL transactions

Use an explicitly selected disposable local database:

```powershell
$env:COMMISSIONER_TEST_DATABASE_URL = 'postgresql://test_user:test_password@127.0.0.1:5432/commissioner_tests'
node --test tests/commissioner-storage.test.mjs
Remove-Item Env:COMMISSIONER_TEST_DATABASE_URL
```

Use your local test credentials. The tests refuse non-loopback URLs and URL query
overrides. They never load `.env.local`, use the league's Supabase connection or
create global roles. Each run creates a unique `commissioner_test_*` schema with
minimal relational fixtures, loads the actual migration into that schema and
drops it afterward. The database user needs permission to create/drop schemas.
Supabase role grants are omitted from this isolated migration copy, so deployment
permissions require a separate check. Without the environment variable the suite
explicitly skips; a skip is not evidence that the transaction races pass.

## Real workbook round trip

The automated export/import test does not exercise Excel's merged-cell handling.
Use a copy of the actual `.xls` workbook for the remaining check:

1. Select a saved window containing blank gm and explicit game numbers, including
   game 2. Record the saved players/game IDs before copying.
2. Make an unsaved edit, choose Copy all and paste at `Scoreboard!B31`. Confirm
   that the export contains the saved lineup rather than that edit.
3. Check both bands, B/H/P/V blocks, N:O gap, header/player merges, spacer merges
   and Total values. Confirm cells outside B31:AA51 remain intact.
4. Save the workbook copy as `.xls`. Run the normal importer in preview mode,
   with the matching season, season type and week and **without `--apply`**.
5. Compare all 56 player selections and every resolved game ID with the recorded
   saved lineups. Test clipboard-denied TSV fallback separately; successful plain
   text copying does not establish paste compatibility over merged cells.
