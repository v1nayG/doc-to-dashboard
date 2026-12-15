const xlsx = require('xlsx');

/**
 * Converts an Excel date serial to ISO yyyy-mm-dd without going through a local-time
 * Date object (which shifts by a day on servers east of UTC).
 */
function serialToIsoDate(serial) {
  const parsed = xlsx.SSF.parse_date_code(serial);
  if (!parsed || !parsed.y) return null;
  return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
}

function cellValue(cell) {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'n' && cell.z && xlsx.SSF.is_date(cell.z)) {
    return serialToIsoDate(cell.v) ?? cell.v;
  }
  if (cell.t === 'd' && cell.v instanceof Date) {
    // Only reached when a caller enabled cellDates; render in UTC to stay timezone-neutral.
    return cell.v.toISOString().slice(0, 10);
  }
  if (cell.t === 'e') return '';
  return cell.v;
}

/**
 * Reads a worksheet into a row matrix cell-by-cell so date cells can be detected by
 * number format and converted deterministically.
 */
function sheetToMatrix(sheet) {
  const ref = sheet && sheet['!ref'];
  if (!ref) return [];
  const range = xlsx.utils.decode_range(ref);
  const matrix = [];
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row = [];
    let hasValue = false;
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const value = cellValue(sheet[xlsx.utils.encode_cell({ r, c })]);
      if (value !== '' && value !== null && value !== undefined) hasValue = true;
      row.push(value);
    }
    if (hasValue) matrix.push(row);
  }
  return matrix;
}

/**
 * Reads one worksheet as a row stream. `xlsx` parses the workbook into memory
 * (bounded by the upload size cap), but rows are yielded lazily so the staging
 * layer never materializes a second copy.
 */
function createXlsxSource({ filePath, name, sheetName }) {
  return {
    kind: 'file',
    format: 'xlsx',
    name: name || filePath,
    sheetName,
    async open() {
      const workbook = xlsx.readFile(filePath, { cellNF: true });
      const targetSheet = sheetName && workbook.SheetNames.includes(sheetName) ? sheetName : workbook.SheetNames[0];
      if (!targetSheet) return { headers: [], rows: (async function* empty() {})() };

      const matrix = sheetToMatrix(workbook.Sheets[targetSheet]);
      if (matrix.length === 0) return { headers: [], rows: (async function* empty() {})() };

      const headers = matrix[0].map((h) => String(h ?? '').trim());
      async function* rows() {
        for (let i = 1; i < matrix.length; i += 1) yield matrix[i];
      }
      return { headers, rows: rows() };
    },
  };
}

/**
 * Lists worksheets so one workbook can be exposed as several Power BI tables.
 */
function listXlsxSheets(filePath) {
  const workbook = xlsx.readFile(filePath, { bookSheets: true });
  return workbook.SheetNames || [];
}

module.exports = { createXlsxSource, listXlsxSheets, serialToIsoDate, sheetToMatrix };
