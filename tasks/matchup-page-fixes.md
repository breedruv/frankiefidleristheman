# Matchup page fixes

Builder: Claude. Reviewer: qa-reviewer agent, then Codex if needed. Status: building on branch `matchup-fixes` (2026-12-19).

## Decisions (Andrew, 2026-12-19)
1. Show which player and game are selected with a text color change (no chips). The roster table colors the selected player and the chosen game cell and tags the slot (C, F1, G2, T1...); the lineup editor colors the game dropdown once a specific game is chosen. An Auto slot colors the first game and says "auto".
2. Proposal zone, first batch: a visible saved confirmation at the top of the card; a "Copy to Team Lineup" button on the proposal view (replaces the team lineup, respects the 1:00 PM lock); a clear "Editing: ..." line saying whether this is a personal draft or the official lineup. Side-by-side proposals come later.

## Success
- Picking a game (dropdown or the roster table's Select button) visibly marks that player and game, in the roster table and the editor.
- After Save, the confirmation is at the top of the lineup card.
- Copy to Team Lineup writes the member's saved proposal to `fantasy_lineups`, is refused after the lock, and never runs for a signed-out visitor.
- The page says which lineup you are editing.

## Not in this batch
Side-by-side view of Andrew's and Sam's proposals.
