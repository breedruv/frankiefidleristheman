// Rosters sheet of the league workbook (pasted at B3): one column per team in team-number order.
// Rows from B3: Owner, 3 C, blank, 5 F, blank, 5 G, blank, 5 SUPP, blank, 4 Trades (27 rows x 9 columns).
// Cells read "<round> - <Last> - <College>" ("F" for the franchise pick); supplemental picks (rounds 13+)
// read "<position> - <Last> - <College>". A player traded away stays in his original cell, struck through;
// he is listed in the Trades rows of the team that has him now.
export const ROSTER_ROWS = 27;
export const ROSTER_COLUMNS = 9;
export const SUPPLEMENTAL_FROM_ROUND = 13;
const GROUPS = [
  { label: 'C', first: 1, size: 3 },
  { label: 'F', first: 5, size: 5 },
  { label: 'G', first: 11, size: 5 },
  { label: 'SUPP', first: 17, size: 5 },
  { label: 'Trades', first: 23, size: 4 }
];

const blank = () => ({ text: '', colspan: 1, covered: false });

/**
 * teams: eight entries in team-number order.
 * { number, code, drafted: [{ round, position, last, college, traded }], tradedIn: [{ position, last, college }] }
 * Throws when a team has more players than the sheet has rows for (the sheet is never silently truncated).
 */
export function buildRosterGrid(teams) {
  const grid = Array.from({ length: ROSTER_ROWS }, () => Array.from({ length: ROSTER_COLUMNS }, blank));
  const put = (row, col, text, strike = false) => { grid[row][col] = { text, colspan: 1, covered: false, ...(strike ? { strike: true } : {}) }; };
  grid[0][0].text = 'Owner';
  for (const group of GROUPS) for (let i = 0; i < group.size; i += 1) grid[group.first + i][0].text = group.label;

  teams.forEach((team, index) => {
    const col = index + 1;
    put(0, col, team.code);
    const fill = (group, entries) => {
      if (entries.length > group.size) throw new Error(`${team.code} has ${entries.length} players for the ${group.label} rows but the sheet has room for ${group.size}.`);
      entries.forEach((entry, i) => put(group.first + i, col, entry.text, entry.strike));
    };
    const byRound = [...team.drafted].sort((a, b) => a.round - b.round);
    for (const group of GROUPS.slice(0, 3)) {
      fill(group, byRound.filter((p) => p.round < SUPPLEMENTAL_FROM_ROUND && p.position === group.label).map((p) => ({
        text: `${p.round === 0 ? 'F' : p.round} - ${p.last} - ${p.college}`, strike: p.traded
      })));
    }
    fill(GROUPS[3], byRound.filter((p) => p.round >= SUPPLEMENTAL_FROM_ROUND).map((p) => ({
      text: `${p.position} - ${p.last} - ${p.college}`, strike: p.traded
    })));
    fill(GROUPS[4], team.tradedIn.map((p) => ({ text: `${p.position} - ${p.last} - ${p.college}`, strike: false })));
  });
  return grid;
}
