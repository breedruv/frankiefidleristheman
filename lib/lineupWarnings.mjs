// Warnings for the Matchup page. The page only warns (the /commissioner page enforces).
// Starters C, F, G must be players drafted at that position; T1 and T2 may be anyone.
const NEEDED = { C: 'C', F1: 'F', F2: 'F', G1: 'G', G2: 'G' };

/**
 * slots: [{ label: 'C'|'F1'|'F2'|'G1'|'G2'|'T1'|'T2', playerId }]
 * positionById: Map or object of player id -> drafted position letter (C, F or G).
 * Returns [{ slot, needed, found, playerId }] for each starter slot holding the wrong position.
 */
export function positionWarnings(slots, positionById) {
  const lookup = (id) => (positionById instanceof Map ? positionById.get(String(id)) : positionById?.[String(id)]);
  const warnings = [];
  for (const { label, playerId } of slots) {
    const needed = NEEDED[label];
    if (!needed || !playerId) continue;
    const found = String(lookup(playerId) ?? '').trim().toUpperCase().charAt(0);
    if (found && found !== needed) warnings.push({ slot: label, needed, found, playerId: String(playerId) });
  }
  return warnings;
}
