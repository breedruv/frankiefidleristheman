# Page review: home dashboard (`/`)

Reviewed 2026-12-19 by the qa-reviewer agent (read-only, code level). Visual and mobile review not done. Nothing fixed yet; fixes wait for Andrew's approval.

Files read: `app/page.jsx`, `app/components/{HomeDashboard,HomeRosterBoard,MatchupDetailTable,ProposedLineupPreview}.jsx`, `lib/{dashboardMatchup,currentMatchup,access,draftState,effectiveRoster}`, `proxy.js`, `app/layout.jsx`, `db/player-stat-averages.sql`, `lib/queries.js`.

## Summary
Member-only dashboard. Signed-out visitors are redirected to `/scoreboard`, so access rules hold. The page never sums T1/T2. The matchup card is a placeholder (scores always "—"). Main defects: roster ignores trades, proposal "first game" label breaks the game rule, hardcoded "BJ".

## Medium
1. **Roster ignores trades** (confirmed). `app/page.jsx:89` filters `draftState.picks` by `team_code === "AS"`; `AGENTS.md` says roster reads layer trades over selections. `lib/effectiveRoster.mjs` `effectiveOwners` exists and `/commissioner` uses it. Also `app/layout.jsx:24` (Players nav). After a trade, a traded-away player stays on the board and a received player is missing. Fix: build the roster from `effectiveOwners(...)` or a shared helper.
2. **Proposal label shows the first scheduled game when none is selected** (confirmed, the known "Still to build" item). `app/page.jsx:44` `teamGames.find(...) || teamGames[0]`. Rule: first game actually played counts, a DNP rolls on, game 1 = unspecified, game N = the college team's Nth scheduled game. The code treats `*_game_id` as an exact id. Fix: reuse the game-selection resolver the Matchup page uses (check `lib/`); with no selection show the first game with minutes > 0, "first scheduled" only before the window starts, "TBD" when ambiguous.
3. **Hardcoded opponent "BJ"** (confirmed). `HomeDashboard.jsx:23` (three times) and `MatchupDetailTable.jsx:11`. With no resolved opponent the page says "A/S vs BJ". `dashboardMatchup.mjs:9` uses `tournamentLosses = 0` (never passed from `page.jsx`), so the current window never reflects real Christmas eliminations (matchup-results slice B). Fix: "Opponent TBD"; pass the real opponent code to the table header.
4. **Matchup card is a placeholder** (confirmed). Scores "—", standing "#—, W-L —, OW —", empty detail table, no live/final score, no injuries, no staleness. Wire real data or label the card "see Scoreboard".
5. **Season stats sources/labels** (plausible). `app/page.jsx:93-94` reads `player_stat_averages` 2027 as current and 2026 as "25-26". The view counts only games with minutes > 0 (`db/player-stat-averages.sql:47`), so the MIN = 0 toggle from Key metrics is not offered here. No freshness timestamp shown (`updated_at` unused).

## Low
6. "B Town Sparties" appears on this member-only page (`HomeDashboard.jsx:22`, `HomeRosterBoard.jsx:35`, `page.jsx:146`). Allowed (signed-out never renders it; layout uses "Fantasy College Basketball"), but the `teamName` prop is unused and the fallback is hardcoded.
7. **Errors are hidden** (confirmed). `page.jsx:85-87` and `128-130` catch everything and show an empty dashboard that looks like real "no data". Query helpers return `[]` on error. `page.jsx:27` `const { data: players = [] }` does not guard `data: null`. Fix: a visible "Data could not load" notice and `data ?? []`.
8. **Over-fetching** (confirmed, minor). About 25 round trips per view; player summaries fetched twice (layout and page); `getPlayerStatAverages` called twice with the same ids. No N+1 loop.
9. **Window boundaries** (gap). Keyed by date only: before the 6 AM ET freeze the page already moves on or stays on a finished window; after the last window it shows the last one indefinitely (`.at(-1)`). Proposal games are queried by `game_date` (Eastern, not re-verified here).
10. Dev-only sample route (`NODE_ENV !== "production"`, `page.jsx:60`) is dead in production; its `getPlayerSummaries` call is outside try/catch (dev only).
11. **Accessibility/markup** (plausible, not visually checked): `HomeRosterBoard` uses div/span grids with no table semantics and Link-wrapped rows; with 14 columns on a phone `minmax(130px,1fr)` plus 3.3rem columns likely overflows horizontally; "Columns" `details` not closed on outside click; `ProposedLineupPreview` has dead "Dashboard study" copy and real player names as default data; localStorage `home-roster-columns` read without validating keys (all-invalid shows only Player).
12. No exhibition switches rendered on this page.

## Checked and fine
- Signed-out redirect to `/scoreboard`; `PRE_DRAFT_PRIVATE=true` requires a member; the layout hides member nav and brand for public view.
- No secrets in client components; no Server Action on this page, so no write path.
- Weekly score never includes T1/T2; sample scores use `slice(0, 5)`; tiebreaker copy is correct.
- Proposals read per member, fantasy season 2026 vs ESPN source season 2027 kept separate.
- `force-dynamic` plus the proxy's `no-store` is right for per-member pages.
- Links go to `/matchup`, `/scoreboard`, `/players/{id}` as intended.

## Could not check
Visual and responsive layout; real data in Supabase (matchups for the current window, proposals, fresh 2027 averages); whether a shared "first game played" helper already exists; tests and build.

## Suggested fix order
Roster trades (1), game label (2), "BJ"/opponent TBD (3), error banner (7), then the card content (4).
