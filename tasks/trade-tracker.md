# Trade tracker page

Status: slice A (Rankings) built on branch `trade-tracker`, waiting on review. Plan check by Codex was not run. Builder: Claude. Reviewer: Codex.

## Goal
A private page at `/trade-tracker` that replaces `AS Fantasy Trade Tracker.xlsx`: rank all 144 drafted players and see how each is doing against the rest, for trade decisions. Visible to Andrew and Sam only (members are the AS team; the proxy already blocks every other visitor from new paths).

## What the workbook does (read 2026-12-12)
| Tab | Content |
|---|---|
| Full Summary | Every drafted player: position, name, college, fantasy team, last three scores and their average, season PPG, max, min, adjusted PPG, three ranks and their average. Color scales on averages and rank; fantasy team colored. |
| C / F / G Summary | The same, ranked within position, plus pick order minus average rank (value against draft slot). |
| Team Summary | For each fantasy team, how many of the top 10 at each position it owns, under each of four rankings (average rank, adjusted PPG, PPG, last 3). |
| Proposal | Selected players from two teams side by side, to judge a trade. |
| Tracker | Points in each game (1-30) and the rolling 3-game average, colored at 20+, 15+ and 10 or less. |
| Data, Roster | Source rows. The app already has these; nothing to build. |

## Calculations
- **Last 3:** average points of the player's three most recent games.
- **PPG:** season average. **Max / Min:** best and worst game.
- **Adjusted PPG:** PPG after dropping one best and one worst game. With fewer than three games, use PPG (the workbook errors).
- **Ranks:** Last 3, PPG and Adjusted, highest first, ties share a rank (Excel `RANK`). **Average rank:** mean of the three; lower is better.
- **Value vs pick:** pick order minus average rank; positive means outperforming the draft slot. By position, pick order is the order drafted among that position; overall it is `pick_number`. Inferred from the position tabs: the Full Summary column is broken (`#N/A`), and the position tabs hold typed numbers.
- A player with no games shows blank and ranks last.
- Exhibitions excluded. Fantasy season 2026 reads ESPN season 2027.

## Data (read only, no database changes)
- Games: `player_games` (`pts`, `minutes`, `game_date`), paged past Supabase's 1000-row limit.
- Owner: `draft_selections` plus `fantasy_roster_moves` through today, via `effectiveOwners` (`lib/effectiveRoster.mjs`).
- Position and pick: `draft_selections.drafted_position` and `pick_number`.

## Steps
1. `lib/tradeTracker.mjs`: pure calculations above, with tests in `tests/`.
2. Loader: members-only server read of the data above.
3. **Slice A, Rankings:** `app/trade-tracker/page.jsx` with All / C / F / G tabs, sortable columns, fantasy-team filter, AS rows highlighted, color scales, DNP toggle. Nav link for members.
4. **Slice B, Team Summary:** top 10 counts by team and position.
5. **Slice C, Proposal:** pick players from AS and another team; side by side by position with totals. Nothing is saved.
6. **Slice D, Game by game:** the Tracker grid and rolling 3-game average.

Each slice is usable on its own.

## How we know it works
- Unit tests cover the calculations. A one-off run of the workbook's `Data` rows matched its saved last 3, max, min, adjusted PPG, last-3 rank and adjusted rank for all 144 players. Season PPG and its rank did not: the saved YTD column is whole numbers that disagree with the `Data` rows (Murauskas 24 against a 26.4 average). The app follows the rows and the column's formula.
- A traded player shows the new team.
- A signed-out visitor is redirected from `/trade-tracker` (test on `requiresMember`).
- `npm test` and `npm run build` pass; the page is checked at desktop and phone widths.

## Andrew's decisions (2026-12-12)
- 0-minute games count as zeros, with a switch to leave them out and see how rankings move.
- The trade comparison (slice C) totals each side.
- Rankings are what Andrew mostly uses: build slice A first. B, C and D are not started.
- Name it "Trade Tracker", with its own nav link.

## Checked (2026-12-12)
`npm test` (214 pass, 2 database suites skipped) and `npm run build` pass. Checked in the browser with live data at desktop and 390px widths.
