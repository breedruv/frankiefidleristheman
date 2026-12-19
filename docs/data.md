# Data pipeline

Reference for data collection. Rules that apply to all work are in `AGENTS.md`.

## ESPN sources
- ESPN endpoints (direct, no CSV in scope)
  - Game stats: `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event={game_id}`
  - Schedule: `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams/{team_id}/schedule`
  - Roster: `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams/{team_id}/roster`
- Data scope: only teams in `AVAILABLE_TEAMS`
- Update cadence
  - Rosters: once per year; not an automated job
  - Schedule: refreshed daily at 5am ET by the collector. `npm run sync:schedule` loads the full schedule by hand, including upcoming games; re-run it when postseason games are scheduled
  - Game stats: daily at 4am ET (finals only)
  - Live stats: every 5 minutes during relevant games
- Store MIN=0 games and allow toggle in UI queries
- The separate plays endpoint is not used; shot data comes from the plays in each game summary
- Ingestion supports Supabase REST using `SUPABASE_SERVICE_ROLE_KEY` when Postgres is unavailable
- Default path (Option B): Supabase REST for app reads + Python ingest (Supabase REST)

## Seasons, player pool and rosters
- Draftable player pool is limited to teams in the AAC, ACC, Big East, Big Ten, Big 12, and SEC for the active season. Conference membership should come from the current ESPN team metadata so realignment changes eligibility without manually rewriting the pool.
- Pool membership (implemented 2026-11-11): players on the latest season's `team_rosters` (the roster sync loads only `AVAILABLE_TEAMS`). `getPoolPlayerIds` in `lib/queries.js` filters Player Focus, pick search/validation, shortlists, and the franchise reference, so players added by exhibition imports (non-pool opponents) or who left a pool team are excluded even though they remain in `players`.
- ESPN's source season can be one year ahead of the fantasy draft label (for example, ESPN season 2027 represents the 2026 fantasy draft pool). Preserve the ESPN season value and keep the fantasy draft season as a separate application concept.
- Season-specific player attributes such as class/year, position, height, weight, and team should be preserved by player and source season rather than overwriting the current player profile.
- ESPN's roster feed omits some active players who appear in its box scores (e.g., Jakub Szumert, SMU, F, added manually 2026-11-11; Lucas Morillo, Illinois, added and Malique Ewin, Oregon, and Zak Smrekar, Boston College, restored to the 2027 rosters the same day; duplicate Onyeka Joe Agu ID 5458353 removed from the USC roster in favor of 5388939; Robbie Avila, TCU, C, 4917097, added 2026-11-22). Box-score imports drop players missing from `players`, so such players must be added to `players` and the latest `team_rosters` season; the yearly roster sync upserts and does not remove them.
- Reviewed school roster photos can fill missing ESPN headshots. Import them with `python/import_player_photos.py`; a future ESPN roster sync should preserve the school photo when ESPN has no headshot and replace it when ESPN supplies one.
- Draft pool lists (home top performers, Roster) show pool players only; box-score imports also add non-pool opponents such as Oakland's Chris Fields Jr.

## Scheduled jobs
- Live updates come from a scheduled job only, every 5 minutes during relevant games. Page visits must not contact ESPN.
- League scores the regular season only; no conference-tournament or NCAA-tournament tracking.
- League rules: no free agents after draft night. The player universe for the season is the 144 players drafted on draft night (8 teams x 18); players move only by trade within that pool.
- Automated jobs: live stats (lineup players), nightly final-stats backstop (games involving teams of the 144 drafted players), schedule refresh (tip-time changes, postponements), and injury/availability.
- Availability should be current daily and again leading into games, including players ruled out after lineups are set.
- Hosting (confirmed): the 24/7 PC (not Andrew's dev PC) is primary for all jobs. Supabase pg_cron calling Vercel is a failover for live scores only, used when the PC stops reporting.
- Collector implementation: `scripts/collector.mjs` (started by `scripts/run-collector.cmd` via the "FFI Collector" scheduled task) runs live stats, the 4am ET final-stats backstop, the 5am ET schedule refresh, and Rotowire injury checks (10am ET daily, plus hourly on roster game days until the last tip), and writes a `sync_log.collector_heartbeat` every 5 minutes. Pure timing and injury-matching helpers: `lib/collectorSchedule.mjs`, `lib/injuries.mjs` (tested). Injuries: `lib/injuryCheck.js` → `player_injuries` (`rotowire` and `manual` sources). Alerts: `lib/notify.js` (`NTFY_TOPIC`). `COLLECTOR_ALL_GAMES=true` follows every scheduled game until lineups exist.
- Failover implementation: `db/collector.sql` defines `collector_failover_tick()` (pg_cron every 5 minutes; secrets in Supabase Vault). With a heartbeat older than 15 minutes, it pushes one ntfy alert and calls `/api/cron/live-stats` (`CRON_SECRET` bearer, exempt from member checks) while a game is in its live window. Setup and operations: `docs/collector.md`.
- `/api/live-stats` is read-only (last refresh result for the scoreboard label); page visits never contact ESPN.
- Fantasy weeks, matchups, draft results, and all teams' lineups are entered in the app by Andrew or Sam.
- Failures and rate limiting alert by phone push via ntfy.
- ESPN team roster refresh is not an automated job (rosters stay yearly).

## Injuries
- Andrew/Sam's starting five matters most. If injury collection fails, track it manually (no failover).
- Injury scope expanded (confirmed 2026-11-11): through the draft, cover the full draft pool so injured players (including season-ending injuries Rotowire never lists) are visible during research. Rotowire listings are stored for every pool player; phone alerts stay limited to Andrew/Sam's roster and both top 10 lists, with starters prioritized.
- Availability implementation: `lib/availability.mjs` (pure, tested) and `lib/availability.js` combine active `player_injuries` rows (manual outranks Rotowire) with games missed from loaded regular-season box scores (flagged when a player has played none of his team's games or missed the last two). Badges appear in Player Focus, both top 10 lists, pick search, and the franchise reference; the expanded player detail shows the summary and lets Andrew or Sam set or clear a manual Out for season / Out / Game Time Decision flag via `/api/injuries`. Table setup: `db/player-injuries.sql`.
- Injury sources (researched 2026-11-02): ESPN's college injury feed and roster injury fields were empty on opening night, and CBS's injury page renders client-side. Rotowire's public table (`/cbasketball/tables/injury-report.php?team=ALL&pos=ALL`) returns JSON with team, position, injury, and status; return dates are subscriber-only, and it listed only 5 players on opening night. Its robots.txt allows generic crawlers, but its terms of use have not been reviewed. Official availability reports exist for ACC, Big East, Big Ten, Big 12, and SEC conference games only (night before plus about 2 hours pre-tip); the AAC policy is unconfirmed and non-conference games have none.
- Injury source (confirmed 2026-11-03): Rotowire's JSON injury table for the daily checks. Official conference reports are reference links only; a manual Out/GTD flag is the fallback.

## Live scoring (confirmed 2026-11-01, updated 2026-11-02)
- One daily scoreboard request (`/scoreboard?dates=YYYYMMDD&groups=50`) gives every game's state; `summary` is fetched only for in-progress games involving players in the current week's fantasy lineups, plus one final fetch when such a game ends.
- Without `groups=50` the scoreboard returns only featured (Top 25) games. With it, a 2026-11-02/03/06 check matched every scheduled `AVAILABLE_TEAMS` game. As a safety net, lineup games that have started per the `games` schedule but are missing from the scoreboard get a direct `summary` check.
- The full 2026-27 regular-season schedule (including upcoming games) is loaded with `npm run sync:schedule`; re-run it when postseason games are scheduled.
- In-progress stats go to the separate `live_player_games` table, only for players on the scoreboard (current-week lineup players). It exists so season averages never include partial games, and to support a future league-wide live scoreboard.
- On final, the full box score for all known players is written to `player_games` and that game's live rows are deleted. The 4am job remains the backstop.
- Unconfirmed: the Sheets-era daily rate limit may have been Apps Script's fetch quota, not ESPN. `sync_log` details record `espn_requests` per run so this can be tested.
- Rate-limit testing (started 2026-11-02): every ESPN request from the live refresh is logged to `espn_request_log` (source `web`/`pc`, endpoint, status, latency). `npm run live:report [YYYY-MM-DD]` summarizes a day.
- If the scoreboard request fails, the refresh continues with direct `summary` calls for every started, non-final scheduled game. A 403/429 on `summary` stops that run's remaining summary calls.
- PC ingest: `npm run live:loop` (lineup games) or `npm run live:loop:all` (every scheduled `AVAILABLE_TEAMS` game; still writes live rows only for lineup players, and writes final box scores for all). It shares the one-run-per-minute lock with the failover refresh. Confirmed 2026-11-02: the loop waits for the first relevant tip of the ET game day (4am–4am ET), sleeps through gaps until the next tip, and exits once every relevant game is final; `--hours` is only a safety cap.
- Open question to answer from the logs: whether summaries keep working when the scoreboard is limited, and whether PC and Vercel IPs are limited independently.
- Planned UI: full league scoreboard with the ability to focus on individual matchups.
- Implementation: `lib/liveScoring.mjs` (pure helpers, tested), `lib/liveStats.js` (refresh; writes `player_games` before marking a game Final so failed writes retry), `app/api/live-stats/route.js` (read-only), `app/api/cron/live-stats/route.js` (failover), `app/components/LiveRefresh.jsx`.

## Shot maps and previous season
- Shot maps (added 2026-11-20): field-goal attempts (no free throws) with court coordinates come from each game summary's plays, keyed by the shooter's ESPN id, into `player_shots`. The 4am stats backstop saves shots from the summaries it fetches; the collector then runs `espn_ingest.py shots` (daily, last 3 days) for final games that have box scores but no shots, since live scoring finalizes most games without plays. Backfill a season with `python python/espn_ingest.py shots --use-supabase --season 2027`.
- Previous season (2025-26, ESPN season 2026; added 2026-11-20): `python/import_prior_season.py --season 2026 --apply` loads regular-season box scores (with ESPN's `starter` flag) and shots for every current pool player, wherever he played, using each player's ESPN game log; responses are cached in `.cache/espn/`. `player_stat_averages` holds season averages, games started, and last five. Player Focus shows optional 25-26 GP/GS/PPG/MPG/Last 5 columns, and the expanded player shows the 2025-26 last five games with Started/Bench. Games stored under the old label `season = 2025` are 2025-26 games; the import relabels the ones it loads.

## Rotowire links
- Rotowire links (added 2026-11-22): `python/rotowire_players.py --apply` writes each pool player's Rotowire page to `player_links` (site `rotowire`; table in `db/player-links.sql`). Rotowire team ids (about 1200-1800) are scanned via `/cbasketball/tables/team-roster.php`, each roster is matched to the pool team sharing the most names, then players match by name, jersey + last name, or first + final surname word. Players missing from Rotowire's roster tables fall back to the player sitemap only when one page has the name and that page links to his current team. First load: 1,396 of 1,403 linked; the 7 without a Rotowire page are in `rotowire-player-links-review.csv`. Player Focus and franchise-list details show the link.

## KenPom
- KenPom ratings (added 2026-11-23): kenpom.com blocks automated requests (Cloudflare challenge, subscriber login, AI crawlers disallowed), so it is not scraped. Andrew or Sam runs `python/kenpom_save.py` (imports automatically; `--dry-run` only previews), which opens kenpom.com in a visible Helium window (Playwright), saves the page to `data/kenpom/` (gitignored) once the ratings table appears, and runs `python/import_kenpom.py <saved .html> [--apply]` (which also accepts a browser Ctrl+S save). It also runs daily at 9:00am ET from the "FFI KenPom" Windows scheduled task on Andrew's dev PC (`scripts/run-kenpom.cmd`, log `logs/kenpom.log`; added 2026-11-30); the PC must be on and signed in. It never tries to get past a KenPom check: the run waits, then fails with an ntfy alert (`NTFY_TOPIC`). stores every team in `team_ratings` (source `kenpom`; `db/team-ratings.sql`) under the page's data-through date, matched to ESPN team ids (`KENPOM_ALIASES` for UConn, Miami, NC State, Ole Miss). Player Focus shows the latest team rank as a "KenPom" column and the full line in the expanded player. Barttorvik's free daily CSV was offered as an automated alternative and not chosen.

## Game dates
- Game dates are Eastern (fixed 2026-11-29): `games.game_date` and `player_games.game_date` are the ET calendar day of the tip (`eastern_date` in `python/espn_ingest.py`, `easternDate` in `lib/liveScoring.mjs`). ESPN timestamps are UTC, so 7pm ET and later tips (most West Coast games) were previously stored a day late; existing 2026 and 2027 rows were corrected. The 46 `player_games` rows still on the UTC day were corrected on 2026-12-18. `db/game-date-sync.sql` makes the schedule the source: `games.game_date` is derived from `game_datetime` (Eastern day), and `player_games` and `live_player_games` copy `game_date` from `games` (and follow it when a game moves), so an old collector copy sending UTC days is overwritten. A game with no tip time keeps its date. Run it in the Supabase SQL editor; `python/check_game_dates.py` is the read-only check; tests: `tests/game-date-sync.test.mjs` (`npm run test:db`).

## Additional roster sources
- Additional roster sources (started 2026-11-11): CBS Sports and Yahoo Sports team rosters, plus a Lindy's magazine CSV supplied by Andrew, are combined with ESPN under the rules below. `python/source_rosters.py` fetches CBS and Yahoo rosters for `AVAILABLE_TEAMS` into review CSVs under `source-rosters/` (no database writes). ESPN IDs are filled only for same-team name matches; other matches stay as review candidates.
- Combined sources rules (confirmed 2026-11-11):
  - Draft eligibility: every player listed by any source (ESPN, CBS, Yahoo, Lindy's) on a pool team is draftable, even without an ESPN ID.
  - Position eligibility: the union of all sources' positions. Example: ESPN, CBS, and Yahoo list G and Lindy's lists F, so he is a G-F who can be drafted at either position. Store which sources list each position, e.g. "G (ESPN, CBS, Yahoo) - F (Lindy's)".
  - Height: use the tallest listing, which counts toward the 6'10" C rule. Store which source supplied it.
  - Lindy's rankings: `2027/2026-2027_lindy_top_150.csv` (rank, name, team, ESPN id) and `2027/2026-2027_lindy_top_100_freshman.csv` (rank, name, ESPN id, team) load into `player_rankings` with the same import script. They appear as optional Player Focus columns ("Lindy's Top 150" shown by default, "Lindy's Top Fr") and in the player detail. Ranked players outside the pool or without an id are stored but not shown.
  - ESPN 100 (added 2026-11-11): the class of 2026 recruiting rankings (this season's freshmen) are collected with the College-Basketball repo's `collect_espn_recruiting_rankings.py --classes 2026` into `2027/espn100-class-2026.csv` and load into `player_rankings` (source `espn`, list `top100`). ESPN recruit ids differ from player ids, so recruits match by college + name; nickname matches are in `REVIEWED_RECRUITS`. Shown as the optional "ESPN 100 ('26)" Player Focus column and in the player detail. Rank columns sort #1 first on the first click.
  - In-season roster refreshes are out of scope: after the draft, only the 144 drafted players matter.
  - Implementation: `db/player-source-listings.sql` stores every CBS, Yahoo, and Lindy's row, and `python/import_source_listings.py --apply` loads it (dry run by default; reviewed spelling-variant links live in `REVIEWED_LINKS`). Players listed by CBS/Yahoo but absent from ESPN get negative stand-in ids in `players` and `team_rosters` (`-CBS id`, or `-(1e9 + Yahoo id)`); they have no stats. `lib/sourceProfiles.mjs` (pure, tested) builds eligible positions, tallest height, and per-source detail; `lib/sourceProfiles.js` applies it to pick search/validation, Player Focus, and the franchise reference (ESPN-only until the table exists).
  - Lindy's file fixes (2026-11-11, backup `2026-2027_lindys.before-fixes-20261111.csv`): line 1204 -> Trent Burns 5169569, 912 -> Malachi Palmer 5239554, 180 Smrekar -> 5351298, 77 -> Tristan Vukotic 5458687. Lindy's rows without ESPN ids are players not playing this season; they are stored unlinked and not draftable. A duplicated ESPN id keeps the row whose jersey matches ESPN.
