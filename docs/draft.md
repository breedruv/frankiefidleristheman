# Draft

The 2026 draft was held on 2026-11-22. These rules and screen decisions are the reference for the next one. Account and implementation details are in `draft-workspace.md`.

## Workflow (confirmed 2026-10-20)
- Andrew and Sam use the app together for research and manually record picks for every league team. Other owners do not submit their own picks through the app.
- Primary goal: quickly access player stats, identify available players, and decide whom their shared team wants to draft.
- The franchise round consists of the first eight franchise slots, one per fantasy team. Blocks can complete slots out of order, so do not infer the active owner solely from the number of saved picks.
- After the franchise round, snake-draft selections strictly follow the configured pick order.
- The draft board is one live page. Do not show the 2026 Setup, Pick 40 Simulation, or 2025 History board views.
- The pick carousel does not need a "Current pick" jump button for now.
- Clicking the current pick in the carousel or draft board should expand player search directly beneath that pick. Future slots are display only.
- The carousel and board should share draft state refreshes instead of polling the same endpoints independently.
- Keep the draft board page focused on the board, a compact read-only view of both personal top 10 lists, and a private franchise reference; player-pool filters and the full research table belong in Player Focus.
- The active pick opens a compact search anchored to its carousel card or board cell. After a blockable franchise player is selected, show Allowed and Blocked choices beneath that player; a block awards the player to the previous owner and leaves the initiating team on the clock.
- The franchise reference is one player list with a previous fantasy-team filter. Show each player's photo, prior owner, college, position, current stats, and a clear franchiseable, unrestricted, or drafted status. Only players in the current draftable pool are labeled franchiseable.

## Board filters
- Filters by conference, position, team
- Points per game range filter
- PPG toggle to include/exclude `MIN = 0`
- Drafted tag per player and ability to hide drafted players

## Franchise selection and blocking
- Every player in the current season's pool is available for franchise selection. Previous-season ownership creates a possible blocking right, not a restriction on who can be selected.
- An owner can select an unrestricted player, select an available player from another owner's previous-season roster, or directly retain an available player from their own previous-season roster.
- A block is allowed only during the franchise round and only by the owner whose previous-season roster contains the selected, still-available player.
- Only owners with an unfilled franchise slot can block. A block serves as that owner's franchise pick; after completing their slot by any method, they cannot block any later selection.
- A successful block awards the player to the blocker for the new season and completes the blocker's franchise slot. The original picker keeps their turn and selects again.
- Overall selection order and scheduled franchise turn order are distinct. A blocked selection counts as an actual selection awarded to the blocker, including first overall if it is the first award; it does not consume the original picker's franchise turn. Preserve both the initiating team and receiving team when recording a block.
- In the pick carousel, label a blocked selection with the initiating team, e.g. "Blocked Len" on D/D's P.J. Haggerty selection. Keep the original picker shown as choosing again until their franchise slot is complete.
- The blocker gets no further franchise selection and is skipped if their scheduled franchise turn has not yet occurred. They participate normally in the snake draft.
- Completing a franchise slot by an unblocked selection, direct retention, or block releases that owner's remaining previous-season roster into the unrestricted pool for the new season. Players already awarded are not released.
- Example: Andrew selects Player A from Sam's 2025 roster for 2026. Sam blocks and receives Player A. Sam's franchise slot is complete, his remaining available 2025 players become unrestricted, and Andrew chooses again.
- Example: Andrew selects Player B from the unrestricted pool, or retains a player from his own 2025 roster. Andrew's franchise slot is complete and his remaining available 2025 players become unrestricted.
- Actual 2025 example: D/D owned P.J. Haggerty, J.T. Toppin, and Trey Kauffman-Renn and was scheduled third. Len, scheduled first, selected Haggerty; D/D blocked and received Haggerty as its franchise player and the first overall selection. D/D's remaining roster immediately became unrestricted. Len then selected Toppin, and John B selected Kauffman-Renn. D/D had no further franchise pick or blocking right.

## Top 10 lists and player research
- Provide separate Andrew and Sam top 10 lists, managed through their individual sign-ins.
- Both lists must be easily visible at the same time within the private Player Focus board alongside player research. Show a compact read-only view of both lists on the draft board for signed-in Andrew and Sam; list editing remains in Player Focus.
- Each signed-in user can edit only their own list; the other user's list is visible but read-only. Enforce ownership on the server as well as in the UI.
- Users should be able to add players while researching. Drafted players remain greyed out in their existing shortlist slots, count toward the ten-player limit, and must be manually removed. Do not automatically remove them, shift rankings, or backfill their slots when drafted.
- Use Move up / Move down controls to manually reorder players without deleting and re-adding them. Do not automatically sort either list.
- The Player Focus pool lets each browser choose visible columns while keeping Player visible. Shooting percentages use total makes divided by total attempts; show no percentage when a player has no attempts.
- Player Focus PPG, MPG, shooting percentages, and last-five stats use the active draft's ESPN source season (`DRAFT_SEASON + 1`). Before a player has a regular-season game in that season, Regular season stats stay blank rather than falling back to a prior year. The ESPN season differs from the fantasy draft year; keep it available as an optional pool column.
- Exhibitions are finished for 2026 (see `exhibitions.md`). The draft board franchise list retains its separate Regular Season / Exhibitions choice, including the top-10 PPG. Franchise-list player rows expand to show mode-specific recent games and a regular-season shot map; exhibition mode has no shot map. Exhibition games are labeled in the game log.
- Andrew confirmed Draft.csv is the correct end-of-2025 fantasy-roster ownership snapshot for the 2026 franchise round. Use it when 2025 fantasy_rosters has not been loaded; do not infer ownership from NCAA rosters.
- ESPN 100 is a freshman-only ranking with one eligible ranking year per player; display its year with the ranking and do not treat it as a multi-year player history.
- Previous-season PPG rank is the player's rank among all players available in that season's player pool, calculated from that season's PPG.

## Draft-start snapshot (not built; off-season project)
- Save a snapshot automatically when the draft starts, preserving player stats, rankings, Andrew/Sam top 10 lists, projected PPG and availability/injury status. Filters are excluded. The 2026 requirement was 7:00 PM Eastern on November 22.

## Implementation reference
- Shared franchise/snake rules: `lib/draftRules.mjs`. Previous ownership: `lib/draftState.js`. Record both initiating and receiving teams for a block.
- Player Focus lists: `app/draft/players/PlayerFocusWorkspace.jsx`, `/api/shortlists`, and the service-only `draft_shortlists` table.
- Database setup: `db/draft-workspace.sql`, also applied by the schema setup script. Operational details and verification commands: `docs/draft-workspace.md`.
- Corrections must preserve downstream rules; undo proceeds from the latest selection backward. Draft order is locked after picks are recorded.
