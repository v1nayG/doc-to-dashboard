const { sanitizeName, makeUniqueName, toNumericValue } = require('./tmdlBuilderHelpers');

const NULL_TOKENS = new Set(['', 'n/a', 'na', 'null', 'none', 'nil', '--', '-']);

const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Attempts to parse common date/period strings into ISO YYYY-MM-DD.
 * Returns null if not a confident date/period value.
 */
function parseDateLike(raw) {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const str = String(raw ?? '').trim();
  if (!str || str.length > 32) return null;

  // ISO timestamp "2025-12-31T..." or date "2025-12-31" or "2025/12/31"
  let m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    const [, y, mo, d] = m;
    const yi = Number(y), mi = Number(mo), di = Number(d);
    if (yi >= 1970 && yi <= 2100 && mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
      return `${y}-${String(mi).padStart(2, '0')}-${String(di).padStart(2, '0')}`;
    }
  }

  // DD-MMM-YYYY or DD MMM YYYY (e.g. "14-Mar-2025", "5 Jan 2025")
  m = str.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2}|\d{4})$/);
  if (m) {
    const di = Number(m[1]);
    const mo = MONTH_MAP[m[2].toLowerCase()];
    let yi = Number(m[3]);
    if (yi < 100) yi += 2000;
    if (mo && di >= 1 && di <= 31 && yi >= 1970 && yi <= 2100) {
      return `${yi}-${String(mo).padStart(2, '0')}-${String(di).padStart(2, '0')}`;
    }
  }

  // MM/DD/YYYY or DD-MM-YYYY (assume MM/DD if <= 12 else DD/MM)
  m = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]), y = Number(m[3]);
    if (y >= 1970 && y <= 2100) {
      const mo = a <= 12 ? a : b;
      const d = a <= 12 ? b : a;
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
  }

  // "Jan 2025", "January 2025", "Jan-25"
  m = str.match(/^([A-Za-z]{3,9})[\s,-]+(\d{2}|\d{4})$/);
  if (m) {
    const mo = MONTH_MAP[m[1].toLowerCase()];
    if (mo) {
      let y = Number(m[2]);
      if (y < 100) y += 2000;
      if (y >= 1970 && y <= 2100) {
        return `${y}-${String(mo).padStart(2, '0')}-01`;
      }
    }
  }

  // "Q1 2025" or "2025-Q1"
  m = str.match(/^Q([1-4])[\s,-]*(\d{4})$/i) || str.match(/^(\d{4})[\s,-]*Q([1-4])$/i);
  if (m) {
    const isQFirst = /^Q/i.test(str);
    const q = Number(isQFirst ? m[1] : m[2]);
    const y = Number(isQFirst ? m[2] : m[1]);
    if (y >= 1970 && y <= 2100) {
      const mo = (q - 1) * 3 + 1;
      return `${y}-${String(mo).padStart(2, '0')}-01`;
    }
  }

  return null;
}

function toPowerQueryMType(daxType) {
  if (daxType === 'INTEGER') return 'Int64.Type';
  if (daxType === 'DOUBLE') return 'type number';
  if (daxType === 'DATETIME') return 'type date';
  if (daxType === 'BOOLEAN') return 'type logical';
  return 'type text';
}

function buildPowerQueryM(tableName, columns, options) {
  const colTypeList = columns
    .map((c) => `{"${c.colName}", ${toPowerQueryMType(c.daxType)}}`)
    .join(', ');
  const textCols = columns.filter((c) => c.daxType === 'STRING').map((c) => `"${c.colName}"`);

  const steps = ['    Source = #"Extracted Data"'];
  let prev = 'Source';

  if (options.trimWhitespace && textCols.length > 0) {
    const trimOps = textCols.map((c) => `{${c}, Text.Trim}`).join(', ');
    steps.push(`    Trimmed = Table.TransformColumns(${prev}, {${trimOps}})`);
    prev = 'Trimmed';
  }
  if (options.deduplicateRows) {
    steps.push(`    Deduplicated = Table.Distinct(${prev})`);
    prev = 'Deduplicated';
  }
  steps.push(`    Typed = Table.TransformColumnTypes(${prev}, {${colTypeList}})`);
  return `// Power Query M Transformation Pipeline for ${tableName}\nlet\n${steps.join(',\n')}\nin\n    Typed`;
}

/**
 * Profiles, cleans, and types a single tabular dataset.
 */
function profileAndCleanTable({ rawTitle, headers, rows, tablePrefix, usedTableNames, options = {} }) {
  const opts = {
    stripCurrency: options.stripCurrency !== false,
    trimWhitespace: options.trimWhitespace !== false,
    deduplicateRows: options.deduplicateRows !== false,
    normalizeNullTokens: options.normalizeNullTokens !== false,
    detectDates: options.detectDates !== false,
  };

  const cleaningLog = [];
  const tableName = makeUniqueName(sanitizeName(rawTitle, tablePrefix, 36), usedTableNames);
  const safeHeaders = Array.isArray(headers) && headers.length ? headers : ['Column_1'];

  // 1. Clean raw cells & deduplicate
  let trimmedCount = 0;
  let nullNormalizedCount = 0;
  const cleanedRows = [];
  const seenRowHashes = new Set();
  let duplicateRowsRemoved = 0;

  for (const rawRow of Array.isArray(rows) ? rows : []) {
    const row = safeHeaders.map((_, cIdx) => {
      let val = rawRow?.[cIdx];
      if (val === null || val === undefined) {
        val = '';
      } else if (typeof val === 'object' && !(val instanceof Date)) {
        val = Array.isArray(val) ? val.join(', ') : JSON.stringify(val);
      } else if (typeof val === 'string') {
        const t = opts.trimWhitespace ? val.trim() : val;
        if (t !== val) trimmedCount += 1;
        val = t;
        if (opts.normalizeNullTokens && NULL_TOKENS.has(val.toLowerCase())) {
          if (val !== '') nullNormalizedCount += 1;
          val = '';
        }
      }
      return val;
    });

    const hash = JSON.stringify(row);
    if (opts.deduplicateRows) {
      if (seenRowHashes.has(hash)) {
        duplicateRowsRemoved += 1;
        continue;
      }
      seenRowHashes.add(hash);
    }
    cleanedRows.push(row);
  }

  if (trimmedCount > 0) cleaningLog.push(`Trimmed whitespace in ${trimmedCount} cell(s)`);
  if (nullNormalizedCount > 0) cleaningLog.push(`Standardized ${nullNormalizedCount} placeholder null token(s)`);
  if (duplicateRowsRemoved > 0) cleaningLog.push(`Removed ${duplicateRowsRemoved} duplicate row(s)`);

  // 2. Profile each column and infer target type
  const usedCols = new Set();
  let currencyCoercedCols = 0;
  let dateDetectedCols = 0;

  const columns = safeHeaders.map((h, colIdx) => {
    const colName = makeUniqueName(sanitizeName(h, `Col_${colIdx + 1}`, 32), usedCols);
    const displayLabel = String(h || `Column ${colIdx + 1}`).trim() || `Column ${colIdx + 1}`;
    const rawValues = cleanedRows.map((r) => r[colIdx]);
    const nonEmpty = rawValues.filter((v) => v !== '' && v !== null && v !== undefined);
    const nullCount = rawValues.length - nonEmpty.length;
    const uniqueValues = new Set(nonEmpty.map((v) => String(v).trim()));

    const rawHeader = String(h || '');
    const idLikeHeader = /(id|code|zip|postal|sku|phone|account|invoice)$/i.test(rawHeader.trim());

    let allBool = nonEmpty.length > 0;
    let allDate = opts.detectDates && nonEmpty.length > 0;
    let allInt = nonEmpty.length > 0;
    let allNum = nonEmpty.length > 0;
    let sawCurrencyOrPercent = false;

    for (const v of nonEmpty) {
      const s = String(v).trim();
      if (s.toLowerCase() !== 'true' && s.toLowerCase() !== 'false') {
        allBool = false;
      }
      if (allDate && !parseDateLike(s)) {
        allDate = false;
      }
      // Preserve zero-padded IDs/ZIPs (e.g. "00412") as strings
      if (/^0\d+$/.test(s) && (!allNum || idLikeHeader || s.length >= 3)) {
        allInt = false;
        allNum = false;
      }
      const n = typeof v === 'number' ? v : (opts.stripCurrency ? toNumericValue(s) : (Number.isFinite(Number(s)) && s !== '' ? Number(s) : null));
      if (n === null || !Number.isFinite(n)) {
        allInt = false;
        allNum = false;
      } else {
        if (/[$₹€£%,KMB]/i.test(s)) sawCurrencyOrPercent = true;
        if (!Number.isInteger(n)) allInt = false;
      }
    }

    let tmdlType = 'string';
    let daxType = 'STRING';
    let formatString;

    if (allBool) {
      tmdlType = 'boolean';
      daxType = 'BOOLEAN';
    } else if (allDate) {
      tmdlType = 'dateTime';
      daxType = 'DATETIME';
      formatString = 'yyyy-mm-dd';
      dateDetectedCols += 1;
    } else if (allInt) {
      tmdlType = 'int64';
      daxType = 'INTEGER';
      formatString = '#,0';
      if (sawCurrencyOrPercent) currencyCoercedCols += 1;
    } else if (allNum) {
      tmdlType = 'double';
      daxType = 'DOUBLE';
      formatString = '#,0.##';
      if (sawCurrencyOrPercent) currencyCoercedCols += 1;
    }

    // Normalize date cells to ISO YYYY-MM-DD when typed as DATETIME
    if (daxType === 'DATETIME') {
      cleanedRows.forEach((r) => {
        const parsed = parseDateLike(r[colIdx]);
        if (parsed) r[colIdx] = parsed;
      });
    }

    const isNumeric = daxType === 'INTEGER' || daxType === 'DOUBLE';
    const isKeyCandidate =
      !isNumeric &&
      nonEmpty.length > 0 &&
      uniqueValues.size >= 2 &&
      uniqueValues.size === nonEmpty.length;

    return {
      colName,
      displayLabel,
      colIdx,
      tmdlType,
      daxType,
      formatString,
      summarizeBy: isNumeric ? 'sum' : 'none',
      nullCount,
      uniqueCount: uniqueValues.size,
      isDate: daxType === 'DATETIME',
      isNumeric,
      isKeyCandidate,
      sampleValues: [...uniqueValues].slice(0, 5),
    };
  });

  if (currencyCoercedCols > 0) cleaningLog.push(`Coerced ${currencyCoercedCols} formatted numeric/currency column(s)`);
  if (dateDetectedCols > 0) cleaningLog.push(`Detected ${dateDetectedCols} date/period column(s)`);

  return {
    tableName,
    displayTitle: String(rawTitle || tableName),
    rowCount: cleanedRows.length,
    duplicateRowsRemoved,
    columns,
    rows: cleanedRows,
    cleaningLog,
    powerQueryM: buildPowerQueryM(tableName, columns, opts),
  };
}

/**
 * Profiles and cleans all extracted tables in a dashboard payload.
 */
function profileDashboardTables(dashboard, options = {}) {
  const tables = Array.isArray(dashboard?.tables) ? dashboard.tables : [];
  const usedTableNames = new Set();

  // Reserve system model table names so uploaded tables cannot collide
  usedTableNames.add('dim_calendar');
  usedTableNames.add('docdash_summary');
  if (Array.isArray(dashboard?.kpis) && dashboard.kpis.length > 0) {
    usedTableNames.add('kpi_metrics');
  }
  const charts = Array.isArray(dashboard?.charts) ? dashboard.charts : [];
  charts.forEach((c, idx) => {
    makeUniqueName(sanitizeName(`Chart_${idx + 1}_${c?.title || ''}`, `Chart_${idx + 1}`, 36), usedTableNames);
  });

  const profiledTables = tables.map((tbl, idx) =>
    profileAndCleanTable({
      rawTitle: tbl?.title || `Table_${idx + 1}`,
      headers: tbl?.headers,
      rows: tbl?.rows,
      tablePrefix: `Data_${idx + 1}`,
      usedTableNames,
      options,
    })
  );

  return {
    profiledTables,
    summary: {
      tableCount: profiledTables.length,
      totalRows: profiledTables.reduce((s, t) => s + t.rowCount, 0),
      totalDuplicatesRemoved: profiledTables.reduce((s, t) => s + t.duplicateRowsRemoved, 0),
      dateColumnsFound: profiledTables.reduce((s, t) => s + t.columns.filter((c) => c.isDate).length, 0),
    },
  };
}

module.exports = {
  parseDateLike,
  profileAndCleanTable,
  profileDashboardTables,
  buildPowerQueryM,
};
