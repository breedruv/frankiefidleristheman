# AGENTS.md

## Project summary
Next.js web app for Andrew and Sam's shared fantasy college basketball team in an eight-team league. It replaces Google Sheets with draft research, lineups, scoreboards, player stats and history. The 2026 draft (Nov. 22) is done; the current focus is in-season tracking. Hosted on Vercel (`fantasy-college-basketball`), repo on GitHub (`breedruv/frankiefidleristheman`). Data lives in Supabase.

## Read before working on an area
| Area | File |
|---|---|
| Dashboard, matchup and lineup screens | `docs/season.md` |
| ESPN ingest, live scoring, injuries, KenPom, roster sources | `docs/data.md` |
| Collector PC setup and operations | `docs/collector.md` |
| Draft rules (franchise, blocking, snake) and draft screens | `docs/draft.md` |
| Accounts, sign-in and draft implementation | `docs/draft-workspace.md` |
| Exhibition games (finished for 2026) | `docs/exhibitions.md` |
| Codex agents and workflow | `docs/codex.md` |
| Claude agents and brief templates | `docs/claude-agents.md` |

## Commands
- `npm test`: JavaScript tests (database suites skip). `npm run test:db`: the same plus the database suites, against the local disposable PostgreSQL (`docs/season.md`, Database tests). `npm run test:py`: Python tests.
- `npm run build`: production build.
- Run the relevant tests, and the build for app changes, before calling a change done.

## Working rules
- Commit locally whenever useful. Push only when Andrew approves.
- Record confirmed product decisions and league rules here or in the matching `docs/` file. Keep confirmed requirements separate from suggestions and open questions. Requirements describe intended behavior, not proof that it is built.
- Replace superseded rules instead of adding a second version.
- `College Basketball` / `College-Basketball` is a separate repository for projection work. Do not edit or commit it unless the task requires it.
- GitHub Actions is not configured; do not describe checks as CI-enforced.
- Never read `.next/`, `node_modules/` or `out/`.
- Prefer native Next.js features (`next/image`, `next/link`, App Router) before external packages.

## Planning and building with Claude and Codex
Use the full process for scoring, lineups, access control, database changes and new pages. For small fixes, just build and review.

1. **Plan** (Claude, plan mode by default): write `tasks/<feature>.md` with the goal, how we will know it works, steps, open questions, builder and reviewer.
2. **Plan check** (the other tool): add gaps and risks to that file. No code changes.
3. **Approve:** Andrew approves the plan and settles open questions before building.
4. **Build** (one tool): work on a feature branch, run the tests and commit.
5. **Review** (the tool that did not write the code): add findings to the task file. No code changes.
6. **Fix and ship:** the builder fixes the findings. Andrew approves the merge into `main` and any push.

The task file is the handoff; do not rely on the other tool's chat history. Only one tool changes the working folder at a time, so commit before switching.

## Access and identity
- Public product name: **Fantasy College Basketball**. Never show "B Town Sparties" to signed-out visitors.
- Members are Andrew and Sam (Supabase magic link, `app_metadata.member_name`). No public registration. Both are full league administrators and may enter any team's official lineup and the full scoreboard.
- All writes require a member, enforced on the server. One exception: the unlisted `/commissioner` page. A signed-in member, or someone who enters the 4-digit `COMMISSIONER_PIN` (signed cookie, key `COMMISSIONER_SECRET`, 12 hours), may read lineup-entry data, save lineups, set the window's matchups and lock a scoring window there, and nothing else. Lineups and matchups are read-only there once the window is locked. The PIN has no brute-force protection by Andrew's choice. Every Server Action must check access itself: the proxy only allows the exact `/commissioner` path.
- After the draft (`PRE_DRAFT_PRIVATE=false`): the public home is the scoreboard; the draft board is also public and read-only. Player pages, player research, comparison and top 10 lists are member-only. Setup and import tools stay in Admin.
- Draft mode (`PRE_DRAFT_PRIVATE=true`): signed-out visitors see only `/draft/board` (Draft View and Roster View), read-only, with no sign-in link in its header.
- Player Focus and Compare sit under a private Draft menu.

## League rules
- Fantasy teams: AS, BJ, SL, MB, John B, DD, Len, Brandon. That is also the 2026 snake order and team numbers 1-8; generate matchup schedules from this configured order.
- Team numbers are drawn randomly each year. For 2026, `fantasy_team_id` equals the team number. Identify teams by code in imports.
- Andrew and Sam's team is `AS` (shown as `A/S` in the historical draft CSV). Identify it by team code, not draft-board column.
- No free agents after draft night. The season's player pool is the 144 drafted players (8 x 18); players move only by trade.
- Saved `draft_selections` are the initial roster source of truth: the receiving `team_code` owns the player, including block recipients. Roster reads layer trades over selections; `fantasy_rosters` is only for explicit overrides.
- The league scores the college regular season only.

### Lineups
- Slots: 1 C, 2 F, 2 G, plus Tiebreaker 1 (T1) and Tiebreaker 2 (T2).
- T1 and T2 are players the team selects, of any position. All seven players are unique.
- C, F and G starters must be players drafted at that position (`draft_selections.drafted_position`: C, F or G). A player's profile or listed positions and height do not widen it. The `/commissioner` page enforces this; the importer and Matchup page only warn.
- Matchup-page lineups lock at 1:00 PM Eastern on the scoring window's start date, `fantasy_weeks.start_date` (Christmas Round 1: Nov. 30, 2026 at 1:00 PM). A save for a window that does not exist is refused.
- After the lock, nobody can save lineups on the Matchup page (Andrew and Sam included); the editor stays visible, read-only. Lineups saved before the rule changed are untouched. Corrections go through Admin, SQL or the importer. `/commissioner` has its own lock (below) and is not affected by the 1:00 PM rule.
- The `/commissioner` page has its own permanent lock per scoring window (`fantasy_window_locks`): the "Lock week" button, or automatically at the first tip-off of any player in a saved lineup that window. A locked window is read-only there, and the Matchup page's official team-lineup save and "Copy proposal to Team Lineup" are refused for it too (personal proposals follow only the 1:00 PM rule); corrections go through the back end, and before any manual SQL correction to lineups or games run `SELECT commissioner_sync_all_locks();` so a due lock is recorded first (the importer does this itself). "Download for Excel" exports the saved lineups as an .xlsx in the workbook layout (copy B31:AA51 from it and paste at B31 of the `Scoreboard` sheet); "Copy as text" is secondary.
- When no game is specified, the player's first game actually played in the window counts. A specified game 2 (or later) means the college team's Nth scheduled game. A specified game 1 counts as no game specified, so a DNP there rolls to the next game. This applies to all seven slots, T1 and T2 included.
- Andrew imports the league's `.xls` lineup workbook with `python/import_lineups.py` (see `python/README.md`). Its layout stays the same; team blocks move with the yearly numbers.

### Scoring
- Each fantasy team plays one opponent per scoring window.
- The weekly score is **only** the starting-five points total. Never add T1 or T2 to it for display, standings, saved results or tiebreakers.
- Compare T1 to T1 only when starter totals tie; compare T2 to T2 only when starter and T1 totals both tie.
- A matchup advances automatically once both starting fives are final and one leads. Early decision (starters only): if one team has no starter left to play and the other is ahead on starting-five points, the leader has won even with players still to play; equal points keep waiting. T1 and T2 comparisons still wait for both sides. On a starter tie, wait for both T1s; on a T1 tie, wait for both T2s. A tie through T2 requires review.
- Only Andrew or Sam (members, not PIN holders) can override or reopen a decided matchup. Christmas advancement uses the final or overridden result.
- A window's results freeze at 6:00 AM ET the day after its end date (after the 4 AM final-stats pass). Games that tip on the last day count in full. The cutoff is the moment the 6:00 AM run reads the data (normally seconds after 6:00, at most 2 minutes): corrections before it count, nothing after. A missing lineup or box score at the freeze means "needs review" with no automatic winner. If the 6 AM run is missed, the window waits for Andrew or Sam to confirm its scores instead of freezing later data. Only a member override changes a frozen result.
- OW (Overall Win) goes to the team with the highest starting-five score among all eight teams that window; teams tied for the top score go to the tiebreakers like a normal game: compare T1, then T2, narrowing the tied group each time (Andrew, 2026-12-19); teams still tied after T2 share the OW. A tie waits for the tied teams' T1 (then T2) to finish. OW applies to the regular season only: never the Christmas Tournament or playoffs. The scoreboard shows OW only once all eight teams have no starter left to play.
- Standings rank by `(OW + W) - L`, then OW, then season starting-five points, then head-to-head, then season T1 totals, then season T2 totals, then the starting-five score of a randomly drawn week. Head-to-head among three or more tied teams uses winning percentage in games among only the tied teams; teams still tied move on to the next criterion. The random week is drawn from the regular weeks counted for that seeding, redrawn only if it also ties, and kept once drawn.
- Christmas Tournament wins and losses count only in the tournament: no effect on regular-season W-L, OW, standings, seeding or playoffs.

### 2026 calendar
Scoring windows come from `fantasy_weeks` (import rows: `data/fantasy-import-2026/fantasy_weeks.csv`); their length varies.
- Jeff Crose Memorial Christmas Tournament (double elimination): Nov. 30-Dec. 6, Dec. 7-13, Dec. 14-20, Dec. 21-31, Jan. 1-3, Jan. 4-10, and Jan. 11-14 only if a seventh round is needed. Bracket: R1 games G1-G4 = 1v2, 3v4, 5v6, 7v8 by team number. R2: W(G1)vW(G2), W(G3)vW(G4); L(G1)vL(G2), L(G3)vL(G4). R3: winners final; each R2 losers-bracket winner plays an R2 winners-bracket loser, crossed to avoid a rematch. R4: the two R3 losers-bracket winners. R5: losers final (winners-final loser v R4 winner). R6: final. R7: rematch only if the R5 winner wins R6. Teams not in a game that round are unpaired.- Regular season: Dec. 21 through Week 15 (Feb. 19-21). There are 14 pairing weeks; the pairings by team number repeat every year (`lib/regularSeasonSchedule.mjs`). Week 15 is seeded 1v8, 2v7, 3v6, 4v5.
- Playoffs (single elimination), called Weeks 16 and 17 by the league: Feb. 22-28 (1v4, 2v3) and Mar. 1-7 (championship W1vW2, third place L1vL2).

## Data rules
- Page visits never contact ESPN. Scheduled jobs on the 24/7 PC (not Andrew's dev PC) collect data; Vercel is a live-score failover only.
- The app reads through Supabase REST; Python ingest writes the same way (`SUPABASE_SERVICE_ROLE_KEY`, server only).
- Game dates are the Eastern calendar day of the tip, not UTC.
- Keep ESPN's source season (2027) separate from the fantasy season (2026).
- Player pool: teams in `AVAILABLE_TEAMS` (AAC, ACC, Big East, Big Ten, Big 12, SEC). A player listed by ESPN, CBS, Yahoo or Lindy's on a pool team is eligible; positions are the union of all sources and height is the tallest listing (6'10" or taller adds C).
- Never get past a KenPom block or check.
- Support multiple seasons.

## Key metrics
PPG (with a toggle to include or exclude `MIN = 0` games), MPG, FGM, FGA, 3PM, 3PA, as season and last-5 averages.

## Guardrails
- Keep features focused on in-season tracking and the draft.
- No heavy projection models inside the app; suggest simple formulas only if asked. ML projections come from the separate model on the 24/7 PC and are only displayed (`docs/ml-handoff.md`).
- Ask before introducing paid services.

## Still to build
- Make the schedule setup more robust across seasons: regular-season pairings are fixed by team number; the tournament and Week 15 pairings are not.
- The home dashboard still shows a proposal's first scheduled game when none is selected.
- **Matchup results (`tasks/matchup-results.md`):** slice A (results, freezing, member overrides in Admin → Weeks) is built. Still to build: slice B (Christmas bracket suggestions on `/commissioner`, current matchup from real tournament losses) and slice C (standings, draws, Week 15 and playoff suggestions).
- **Next project:** Jeff Crose Memorial Christmas Tournament page and Regular Season page with results and standings.
- Remove the unused exhibition switches.
- Confirm Supabase Auth URLs match the production address (`docs/draft-workspace.md` still lists the old one).

### Off-season
- Before the next draft, decide how yearly team numbers work without changing past results (`tasks/team-ids.md`).
- Rebuild the draft experience to be more robust and let other teams sign in and submit picks, including an automatic draft-start snapshot (`docs/draft.md`). Until then only Andrew and Sam enter picks.
