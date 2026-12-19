# Audit pass 1: access control and security

Reviewed 2026-12-19 by the qa-reviewer agent (read-only, whole repo on `main`; no tests run). The live-database check for H1 was done afterwards by Claude with read-only SELECTs. Nothing fixed yet; fixes wait for Andrew's approval.

## Summary
No confirmed way for a signed-out visitor or a PIN holder to do something `AGENTS.md` forbids. The application layer is sound. Open items: the Matchup page ignores the `/commissioner` window lock (M2), the git ops channel runs assignment text on the PC with its secrets (M3), several member pages rely on the proxy alone (M1).

| Severity | Count |
|---|---|
| High | 0 (H1 downgraded after the live check, see below) |
| Medium | 3 |
| Low | 13 |

## H1 (downgraded to Low): core tables had no RLS in the repo SQL
The agent found no `ENABLE ROW LEVEL SECURITY` or `REVOKE ... FROM anon, authenticated` for the older tables in `db/schema.sql`.
**Live check (read-only):** every table in `public` has RLS **on**. The only policies that allow anyone other than the service role are four public SELECT policies: `draft_configurations`, `draft_selections`, `live_player_games`, `pairwise_comparisons`. So no signed-out or signed-in Supabase user can write anything through the REST API, and only those four tables are readable.
**Remaining gap (Low):** `anon` and `authenticated` still hold full table grants (INSERT, UPDATE, DELETE, TRUNCATE...) on all older tables; RLS is the only barrier. Fix: one idempotent migration `REVOKE ALL ... FROM anon, authenticated` (keep SELECT on the four public-read tables), and put it in the repo SQL so a rebuilt database matches. Also confirm "Allow new users to sign up" is off in Supabase Auth (not checked). `pairwise_comparisons` public read: confirm it is meant to be public.

## Medium
**M1. Member-only pages rely on the proxy alone** (confirmed; defense in depth). No `currentMember()` check in: `app/compare`, `app/players/[playerId]`, `app/players/{centers,forwards,guards}`, `app/roster`, `app/picks`, `app/admin/draft`, `app/design-preview`. They read through the service-role client. The proxy (`proxy.js:28`) fails closed today (Next 16.1.6, so the 2025 middleware-bypass CVE does not apply), but a matcher change or proxy outage would expose them. Fix: `if (!(await currentMember())) redirect('/login')` in each page or a shared member-only layout for `app/players`, `app/compare`, `app/admin`, `app/picks`; add tests like `tests/commissioner-authorization.test.mjs`.

**M2. Matchup page save ignores the `/commissioner` window lock** (confirmed by trace). `app/matchup/page.jsx:25-111` (`saveLineup`) and `:113-140` (`copyProposalToTeam`) upsert `fantasy_lineups` directly and check only the 1:00 PM ET start-date lock. `AGENTS.md`: the commissioner lock is permanent per window (Lock week, or first tip-off). Scenario 1: "Lock week" pressed on `/commissioner` before 1:00 PM Nov. 30, yet Andrew or Sam can still overwrite from `/matchup`. Scenario 2: a window whose first tip is noon auto-locks on `/commissioner` but `/matchup` accepts saves until 1:00 PM. The upsert also omits `created_at`, the optimistic-concurrency version on `/commissioner`, so a stale commissioner form can silently overwrite a Matchup-page save. Members only, so a rule-integrity gap, not an outside attack. Fix: call `commissioner_sync_lock` in both actions and refuse when locked; better, one DB function or a BEFORE INSERT/UPDATE trigger on `fantasy_lineups` that raises when a lock row exists (bypass for the importer), and set `created_at = clock_timestamp()` on every team save. Note this touches the lineup lock rules, so it needs the full plan process.

**M3. Ops git channel executes assignment text with the PC's secrets** (confirmed by reading). The collector process only runs `git fetch`/`git ls-tree` with fixed arguments and never executes file contents (good). The risk is the human-started `claude --agent collector` (Bash, Edit, Write), which does what each assignment says. Anyone who can push to `main` (compromised GitHub account or token, merged PR, malicious dependency via `npm ci`/`pip install`) gets command execution on the 24/7 PC with the service-role key; nothing verifies commit author or signature. `ops/README.md` says "Never put secrets" and "Andrew approves the push" but does not say assignments are trusted code, nor that `collector-ops` reports are untrusted input on the dev PC. `scripts/setup-collector-clone.ps1:23` tells the operator to copy the whole dev `.env.local` (service-role key, `DATABASE_URL`, `COMMISSIONER_PIN`/`SECRET`, `VERCEL_OIDC_TOKEN`, `LOCAL_MEMBER_BYPASS`...) when the collector needs only the Supabase URL and service-role key, `NTFY_TOPIC` and optionally `LIVE_*`. Fix: document the trust model in `ops/README.md` and `docs/collector.md`; protect `main` (branch protection, 2FA, no force-push); optionally require signed commits and have the collector agent check `git log --format=%G? -1 -- ops/assignments/<file>`; give the PC a minimal `.env.local`; tell the dev-side reader to treat `ops/reports/*` as untrusted text.

## Low
- **L1.** `/api/sync/live-stats` is unreachable (proxy answers 401 to the collector for any non-GET) and weakly authenticated (`===` token compare, returns `error.message`): `app/api/sync/live-stats/route.js:17-20, 42`. Delete it (the cron route and the collector replaced it) or exempt it and use `timingSafeEqual`.
- **L2.** `LOCAL_MEMBER_BYPASS` is not host-limited in `currentMember()` (`lib/auth.js:25` checks only `NODE_ENV !== 'production'`; the proxy version also requires a localhost host, `lib/access.mjs:7-10`). A LAN-reachable `next dev` could run member actions. Apply the same hostname test; never set it on the 24/7 PC.
- **L3.** `lib/supabase.js:4-7` falls back to the publishable key when the service-role key is missing, so writes would run as `anon`. Throw instead.
- **L4.** Public `/api/live-stats` returns raw `sync_log.details` (`app/api/live-stats/route.js:6-9`, `lib/liveStats.js:71-78`), including internal error strings. Return only `checked_at`, `live_games`, `source`.
- **L5.** Raw `error.message` returned to clients: `/api/draft-picks` (line 57), `/api/picks` POST (22), `/api/draft-config` POST (34), `/api/sync` (42-64). Map to fixed strings.
- **L6.** No clickjacking headers (`proxy.js:39-41`). The PIN form and the one-click "Lock week" can be framed. Add `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`.
- **L7.** The PIN has no attempt limit (accepted in `AGENTS.md`; 10,000 guesses is a minutes-long script). Cheap mitigation if ever wanted: per-IP delay or a longer PIN. Rotating the PIN or `COMMISSIONER_SECRET` revokes sessions.
- **L8.** Policy question: the public scoreboard shows saved lineups of future windows before lock (`app/scoreboard/page.jsx:64-69`), so an opponent's lineup is visible to anyone before 1:00 PM or first tip. Decide whether to hide or mask until locked.
- **L9.** Next 16 `searchParams` read synchronously (plausible): `app/admin/weeks/page.jsx:221-223`, `app/admin/import/page.jsx:274-276`; filters and import status/errors may never show. `importCsv` also `throw`s on a failed write. Use `await searchParams`; return errors through the status redirect.
- **L10.** `/api/player-detail` contacts ESPN on a page visit (`app/api/player-detail/route.js:39`, 24-hour revalidate), against the rule "page visits never contact ESPN".
- **L11.** Maintenance scripts disable TLS verification (`rejectUnauthorized:false`): `scripts/apply-supabase-schema.js:7`, `scripts/apply-live-scoring.js:7`, `scripts/import-pairwise-to-supabase.js:21`.
- **L12.** Untracked files not in `.gitignore`: `saved_page.html` (391 KB, content unread; if it is a KenPom page the KenPom rule applies), `backups/schema.sql.truncated-20261129`, `backups/player_games-dates-20261218.json`, `scripts/run-kenpom.cmd`. Ignore or commit deliberately.
- **L13.** (Added) Broad `anon`/`authenticated` grants on older tables (see H1).
- Minor: `app/scoreboard/page.jsx:53` shows `short_code || name`; a fantasy team without a `short_code` would show its full name (for example "B Town Sparties") to the public. `tests/commissioner-authorization.test.mjs` lacks `getRosterSheet`, `enterPin`, `leaveCommissioner`, `/api/auth` POST/DELETE, `/api/auth/session`, per-page checks for M1, and a test that `requiresMember` is true for `/api/sync/live-stats`.

## Server Action and route table
Access: Y = checks itself on the server; PUBLIC = public by design.

| File | Function | Writes / reads | Access | Notes |
|---|---|---|---|---|
| `app/commissioner/actions.js` | `enterPin` | signed cookie | PUBLIC | `timingSafeEqual`, no rate limit (accepted) |
| same | `leaveCommissioner` | deletes cookie | PUBLIC | harmless |
| same | `lockWindow` | RPC `commissioner_lock_window` | Y | window validated first |
| same | `saveTeamLineup` | RPC `commissioner_save_lineup` | Y | lock checked app-side and in SQL; slot rules re-derived |
| same | `saveMatchups` | RPC `commissioner_save_matchups` | Y | locked and version checked in RPC |
| same | `getRosterSheet` | reads rosters, moves | Y | not in tests |
| `app/admin/weeks/resultsActions.js` | `setResultOverride`, `confirmResultsWindow` | results RPCs | Y, member only | PIN holder cannot reach; `p_by` from session |
| `app/admin/notifications/actions.js` | save settings, create topic, test | `notification_preferences` | Y | member from session, never form |
| `app/admin/weeks/page.jsx` | `addWeeks`, `deleteWeek`, `upsertMatchup`, `deleteMatchup`, `seed2026Schedule` | `fantasy_weeks`, `fantasy_matchups` | Y | dates not format-checked; locked or frozen windows editable by members |
| `app/admin/import/page.jsx` | `importCsv`, `previewCsv` | upserts 7 tables | Y | no size limit; bypasses window locks |
| `app/matchup/page.jsx` | `saveLineup`, `copyProposalToTeam` | `fantasy_lineups`, proposals | Y | ignores the commissioner lock (M2) |
| `app/api/auth*`, `app/auth/confirm` | magic link, session, confirm | auth | PUBLIC | `shouldCreateUser:false`, fixed redirects, non-members signed out |
| `app/api/cron/live-stats` | GET | `refreshLiveStats` | Y (`CRON_SECRET`, timing-safe) | |
| `app/api/sync/live-stats` | POST | games, player_games | token only | unreachable (L1) |
| `app/api/live-stats` | GET | `sync_log` | PUBLIC post-draft | over-shares (L4) |
| `app/api/draft-config` | GET / POST | config | PUBLIC / Y | locked once picks exist |
| `app/api/draft-picks` | GET / POST, PATCH, DELETE | `draft_selections` | PUBLIC / Y | rule replay; raw errors (L5) |
| `app/api/draft-players`, `draft-board-research`, `injuries`, `picks`, `player-detail`, `player-shots`, `player-stat-averages`, `shortlists` | various | various | Y | `shortlists` PUT requires `body.owner === member`; `injuries` status whitelisted |

## Checked and fine
- **Proxy**: only the exact `/commissioner` skips the member gate; sibling paths, all non-GET and every `/api/*` write require a member. Pre-draft private mode leaves only `/draft/board`, `/api/draft-config`, `/api/draft-picks` public; after the draft `/`, `/scoreboard`, `/api/live-stats` too.
- **"B Town Sparties"**: layout shows "Fantasy College Basketball" unless a member is present (`app/layout.jsx:39-48`); the string appears only on member pages and the admin CSV template (see the scoreboard `short_code` fallback above).
- **Member identity**: `memberName()` needs `email_confirmed_at` and `app_metadata.member_name`; `currentMember()` uses server-validated `auth.getUser()`; nothing takes the member from a form, query or cookie.
- **Commissioner token**: HMAC-SHA256 (secret + PIN), `timingSafeEqual`, 12-hour `exp` inside the payload, purpose/version fields, httpOnly, SameSite=Lax, secure in production, path `/commissioner`. The cookie never grants membership; override and reopen need `currentMember()`.
- **Lock enforcement**: server-side in SQL (`commissioner_sync_lock` under an advisory lock, real clock).
- **Service-role key**: only in `lib/supabase.js`; none of the 32 `use client` files reference secrets; `NEXT_PUBLIC_*` limited to the Supabase URL, publishable key and the REST flag.
- **SQL functions**: all writing/locking functions revoke from PUBLIC/anon/authenticated and grant `service_role`; SECURITY DEFINER pins `search_path`; newer tables have RLS on with no policy.
- **Secrets in git**: no keys, JWTs, PINs, topics or emails found in tracked files or history; collector zip excludes secrets; logs do not print env values.
- **Injection and redirects**: no `dangerouslySetInnerHTML`/`eval`; the three `.or(...)` filters use server-computed values; xlsx export uses escaped inline strings; redirects start with fixed paths.
- **CSRF/origin**: SameSite=Lax, the proxy rejects mismatched `Origin` on non-GET.
- **Collector process**: fixed-argv git commands only; no CORS headers set.

## Could not check
Supabase Auth settings (public signup, redirect URLs, email templates); Vercel environment variables (`LOCAL_MEMBER_BYPASS`, `PRE_DRAFT_PRIVATE` in production); the 24/7 PC's real `.env.local` and scheduled task; GitHub repository settings (branch protection, 2FA, push access); contents of `saved_page.html` and the backups; `import_lineups.py` line by line; `npm test` / `npm run test:db`.

## Suggested fix order
1. M2 (commissioner lock vs Matchup page): full plan process, since it touches lineup locks.
2. M3 plus L12: document the ops trust model, minimal PC `.env.local`, protect `main`, update `.gitignore`.
3. M1 plus tests: shared member-only layout for private pages.
4. The REVOKE migration (L13), L3, L2, L1, L4-L6.
5. L8 (policy decision), L9, L10, L11.

## Fixed on branch `audit-fixes-1` (local only, not merged)
- Trade-aware roster (`lib/teamRoster.js`, `picksForTeam` in `lib/effectiveRoster.mjs`) used by `/matchup`, home and the Players nav (page reviews, H1/#1).
- Drafted-position warning on `/matchup` (`lib/lineupWarnings.mjs`, matchup review M1). The server still does not warn; only the client does.
- M1: `requireMember()` on compare, player pages, roster, picks, admin/draft, design-preview (`tests/privatePages.test.mjs`).
- L1: unreachable `/api/sync/live-stats` deleted. L4: `/api/live-stats` returns only five fields (`lib/publicLiveStatus.mjs`). L6: `X-Frame-Options` and `frame-ancestors 'none'` in `proxy.js`.
- H1/L13: `db/revoke-public-grants.sql` applied to Supabase on 2026-12-19 with Andrew's approval; verified only SELECT on the four public-read tables remains for anon and authenticated.
- Not fixed: M2 (commissioner lock vs Matchup page; needs a plan), M3, L2, L3, L5, L7-L12, matchup M2-M4 and the home page items 2-5, 7.
