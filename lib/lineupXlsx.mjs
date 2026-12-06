import JSZip from 'jszip';

// A one-sheet .xlsx whose cells and merges sit exactly where the league workbook's
// Scoreboard sheet has them (grid origin B31). Copying B31:AA51 from this file and pasting at
// B31 of the league workbook is Excel-to-Excel with identical merges, which Excel accepts
// (pasting plain text or browser HTML over merged cells is refused).
export const ORIGIN = { row: 31, col: 1 }; // B31, column index 1 = B

export function columnName(index) {
  let n = index + 1;
  let name = '';
  while (n > 0) { const r = (n - 1) % 26; name = String.fromCharCode(65 + r) + name; n = Math.floor((n - 1) / 26); }
  return name;
}

const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ref = (row, col) => `${columnName(ORIGIN.col + col)}${ORIGIN.row + row}`;
const isNumber = (text) => /^\d+$/.test(text);

/** Worksheet XML plus the list of merged ranges, from a lineupGrid grid. */
export function sheetXml(grid) {
  const merges = [];
  const rows = grid.map((cells, r) => {
    const out = [];
    cells.forEach((cell, c) => {
      if (cell.covered) return;
      if (cell.colspan > 1) merges.push(`${ref(r, c)}:${ref(r, c + cell.colspan - 1)}`);
      if (cell.text === '') return;
      out.push(isNumber(cell.text)
        ? `<c r="${ref(r, c)}"><v>${cell.text}</v></c>`
        : `<c r="${ref(r, c)}" t="inlineStr"><is><t>${xml(cell.text)}</t></is></c>`);
    });
    return `<row r="${ORIGIN.row + r}">${out.join('')}</row>`;
  });
  const mergeXml = merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  return {
    merges,
    xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData>${mergeXml}</worksheet>`
  };
}

export async function buildXlsx(grid, type = 'blob') {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Scoreboard" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', sheetXml(grid).xml);
  return zip.generateAsync({ type, compression: 'DEFLATE' });
}
