// "Copy all" grid for the league workbook (sheet Scoreboard, pasted at B31).
// 21 rows x 26 columns: two bands of four team blocks starting at columns
// B, H, P, V (offsets 0, 6, 14, 20) with a merged spacer row between bands.
export const BLOCK_STARTS = [0, 6, 14, 20];
export const GRID_COLUMNS = 26;
const SLOT_LABELS = ['C', 'F', 'F', 'G', 'G'];

const blank = () => ({ text: '', colspan: 1, covered: false });

function band(teams, firstRow) {
  // 10 rows: header, sub-header, C F F G G, Total, T1, T2.
  const rows = Array.from({ length: 10 }, () => Array.from({ length: GRID_COLUMNS }, blank));
  teams.forEach((team, index) => {
    const c = BLOCK_STARTS[index];
    const put = (row, col, text, colspan = 1) => {
      rows[row][c + col] = { text: String(text ?? ''), colspan, covered: false };
      for (let i = 1; i < colspan; i += 1) rows[row][c + col + i] = { text: '', colspan: 1, covered: true };
    };
    put(0, 0, `${team.number} ${team.code}`, 6);
    put(1, 1, 'gm');
    put(1, 2, 'player');
    put(1, 4, 'team');
    const slots = team.slots || [];
    const slotRow = (row, label, data) => {
      put(row, 0, label);
      put(row, 1, data?.gm ?? '');
      put(row, 2, data?.player ?? '', 2);
      put(row, 4, data?.college ?? '');
    };
    SLOT_LABELS.forEach((label, i) => slotRow(2 + i, label, slots[i]));
    put(7, 0, 'Total');
    put(7, 4, 'a');
    put(7, 5, 0);
    rows[7][c + 5].sum = [firstRow + 2, firstRow + 6]; // =SUM of the five starters' score cells (rows C..G), as in the workbook
    slotRow(8, 'T1', slots[5]);
    slotRow(9, 'T2', slots[6]);
  });
  return rows;
}

function spacer() {
  const row = Array.from({ length: GRID_COLUMNS }, blank);
  row[0] = { text: '', colspan: 12, covered: false };
  for (let i = 1; i < 12; i += 1) row[i] = { text: '', colspan: 1, covered: true };
  row[14] = { text: '', colspan: 12, covered: false };
  for (let i = 15; i < 26; i += 1) row[i] = { text: '', colspan: 1, covered: true };
  return row;
}

/** teams: eight entries in team-number order. */
export function buildGrid(teams) {
  return [...band(teams.slice(0, 4), 0), spacer(), ...band(teams.slice(4, 8), 11)];
}

export function toTsv(grid) {
  return grid.map((row) => row.map((cell) => cell.text.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function toHtml(grid) {
  const rows = grid.map((row) => `<tr>${row
    .filter((cell) => !cell.covered)
    .map((cell) => `<td${cell.colspan > 1 ? ` colspan="${cell.colspan}"` : ''}>${escape(cell.text)}</td>`)
    .join('')}</tr>`);
  return `<table>${rows.join('')}</table>`;
}
