const fs = require('fs');
const path = require('path');
const { once } = require('events');
const {
  NULL_TOKENS,
  parseDateLike,
  profileAndCleanTable,
  applyCustomCleaningRules,
  buildFileBackedPowerQueryM,
  matchesRowFilter,
} = require('./dataProfiler');
const { toNumericValue } = require('./tmdlBuilderHelpers');
const { DATA_FOLDER_PARAMETER } = require('./tmdlBuilder');

const DEFAULTS = {
  sampleRows: Number.parseInt(process.env.POWERBI_PROFILE_SAMPLE_ROWS, 10) || 5000,
  inlineRowLimit: Number.parseInt(process.env.POWERBI_INLINE_ROW_LIMIT, 10) || 1000,
  dedupMaxRows: Number.parseInt(process.env.POWERBI_DEDUP_MAX_ROWS, 10) || 200000,
  maxRows: Number.parseInt(process.env.POWERBI_MAX_ROWS_PER_TABLE, 10) || 0,
  downstreamSampleRows: 200,
};

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'number' ? String(value) : String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function cleanRawCell(val, opts) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && !(val instanceof Date)) {
    return Array.isArray(val) ? val.join(', ') : JSON.stringify(val);
  }
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? '' : val.toISOString().slice(0, 10);
  if (typeof val === 'string') {
    const t = opts.trimWhitespace ? val.trim() : val;
    if (opts.normalizeNullTokens && NULL_TOKENS.has(t.toLowerCase())) return '';
    return t;
  }
  return val;
}

/**
 * Coerces one cleaned cell to the column's inferred DAX type. Values that do not
 * fit (e.g. text in a numeric column past the sample) become blanks and are counted.
 */
function coerceCell(val, daxType, stats) {
  if (val === '' || val === null || val === undefined) return '';
  if (daxType === 'INTEGER' || daxType === 'DOUBLE') {
    const n = typeof val === 'number' ? val : toNumericValue(val);
    if (n === null || !Number.isFinite(n)) {
      stats.coercionFailures += 1;
      return '';
    }
    return daxType === 'INTEGER' ? Math.round(n) : n;
  }
  if (daxType === 'DATETIME') {
    const iso = parseDateLike(val);
    if (!iso) {
      stats.coercionFailures += 1;
      return '';
    }
    return iso;
  }
  if (daxType === 'BOOLEAN') {
    const s = String(val).trim().toLowerCase();
    if (s === 'true' || s === 'false') return s;
    stats.coercionFailures += 1;
    return '';
  }
  return typeof val === 'string' ? val : String(val);
}

/**
 * Compiles the custom cleaning rules that must run per row during streaming.
 * Renames only touch column metadata and are already applied by the sample profile.
 */
function compileRowRules(columns, customRules, tableName) {
  const findIdx = (nameOrLabel) => {
    const target = String(nameOrLabel || '').trim().toLowerCase();
    return columns.findIndex(
      (c) => c.colName.toLowerCase() === target || c.displayLabel.toLowerCase() === target || String(c.originalColName || '').toLowerCase() === target
    );
  };
  const forTable = (list) =>
    (Array.isArray(list) ? list : []).filter((r) => !r?.tableName || String(r.tableName).toLowerCase() === tableName.toLowerCase());

  const fills = forTable(customRules?.fillNulls)
    .map((r) => ({ idx: findIdx(r.column), value: r.value }))
    .filter((r) => r.idx >= 0 && r.value !== undefined && r.value !== null);
  const rounds = forTable(customRules?.roundDecimals)
    .map((r) => ({ idx: findIdx(r.column), decimals: Math.min(6, Math.max(0, Number.parseInt(r.decimals, 10) || 0)) }))
    .filter((r) => r.idx >= 0 && columns[r.idx].isNumeric);
  const filters = forTable(customRules?.filterRows)
    .map((r) => ({ idx: findIdx(r.column), operator: r.operator, value: r.value }))
    .filter((r) => r.idx >= 0);

  return { fills, rounds, filters, hasAny: fills.length + rounds.length + filters.length > 0 };
}

async function writeChunk(stream, text) {
  if (!stream.write(text)) await once(stream, 'drain');
}

/**
 * Streams one dataset source into a staged Power BI table.
 *
 * Pass 1 buffers up to `sampleRows` rows to infer column names/types with the existing
 * profiler (plus custom cleaning rules). The remaining rows are then streamed through the
 * same cleaning + typed coercion. Sources that end within `inlineRowLimit` rows stay inline
 * (DATATABLE partition); larger ones are written to a CSV data file for an M partition.
 */
async function stageDatasetTable({
  source,
  tablePrefix,
  usedTableNames,
  options = {},
  customRules = null,
  workDir,
  dryRun = false,
  limits = {},
  onProgress = () => {},
}) {
  const cfg = { ...DEFAULTS, ...limits };
  const opts = {
    trimWhitespace: options.trimWhitespace !== false,
    normalizeNullTokens: options.normalizeNullTokens !== false,
    deduplicateRows: options.deduplicateRows !== false,
  };

  const { headers, rows } = await source.open();
  const iterator = rows[Symbol.asyncIterator]();
  const safeHeaders = headers.length ? headers : ['Column_1'];

  const sample = [];
  let exhausted = false;
  while (sample.length < cfg.sampleRows) {
    const { value, done } = await iterator.next();
    if (done) {
      exhausted = true;
      break;
    }
    sample.push(value);
  }

  let profiled = profileAndCleanTable({
    rawTitle: source.name,
    headers: safeHeaders,
    rows: sample,
    tablePrefix,
    usedTableNames,
    options,
  });
  profiled.columns.forEach((c, idx) => {
    c.originalColName = c.colName;
    c.colIdx = idx;
  });
  if (customRules) {
    profiled = applyCustomCleaningRules([profiled], customRules, options)[0];
  }

  const columns = profiled.columns;
  const rules = compileRowRules(columns, customRules, profiled.tableName);
  const stats = { coercionFailures: 0, duplicateRowsRemoved: profiled.duplicateRowsRemoved || 0, filteredOut: 0, filled: 0 };
  const dateRanges = {};
  const dedupSet = opts.deduplicateRows ? new Set() : null;
  let dedupDisabled = false;

  // Full-stream distinctness per candidate key column (text/int, non-date). A column is only
  // reported unique when every row was checked; exceeding the bound marks it "not proven".
  const uniqueTrackers = columns.map((c) => (!c.isDate && c.daxType !== 'DOUBLE' && c.daxType !== 'BOOLEAN' ? new Set() : null));
  const uniqueBroken = columns.map(() => false);

  const transformRow = (rawRow) => {
    const row = new Array(columns.length);
    for (let i = 0; i < columns.length; i += 1) {
      const col = columns[i];
      row[i] = coerceCell(cleanRawCell(rawRow?.[col.colIdx], opts), col.daxType, stats);
    }
    for (const f of rules.fills) {
      if (row[f.idx] === '') {
        row[f.idx] = coerceCell(f.value, columns[f.idx].daxType, stats);
        stats.filled += 1;
      }
    }
    for (const r of rules.rounds) {
      if (typeof row[r.idx] === 'number') row[r.idx] = Number(row[r.idx].toFixed(r.decimals));
    }
    for (const f of rules.filters) {
      if (!matchesRowFilter(row[f.idx], f.operator, f.value, columns[f.idx].isNumeric)) {
        stats.filteredOut += 1;
        return null;
      }
    }
    for (let i = 0; i < columns.length; i += 1) {
      if (columns[i].isDate && row[i]) {
        const range = dateRanges[columns[i].colName] || (dateRanges[columns[i].colName] = { min: row[i], max: row[i] });
        if (row[i] < range.min) range.min = row[i];
        if (row[i] > range.max) range.max = row[i];
      }
    }
    if (dedupSet && !dedupDisabled) {
      if (dedupSet.size >= cfg.dedupMaxRows) {
        dedupDisabled = true;
        dedupSet.clear();
      } else {
        const key = JSON.stringify(row);
        if (dedupSet.has(key)) {
          stats.duplicateRowsRemoved += 1;
          return null;
        }
        dedupSet.add(key);
      }
    }
    for (let i = 0; i < columns.length; i += 1) {
      const tracker = uniqueTrackers[i];
      if (!tracker || uniqueBroken[i]) continue;
      const v = row[i];
      if (v === '' || v === null || v === undefined) continue;
      const key = String(v).trim();
      if (tracker.has(key) || tracker.size >= cfg.dedupMaxRows) {
        uniqueBroken[i] = true;
        tracker.clear();
      } else {
        tracker.add(key);
      }
    }
    return row;
  };

  // The sample was already cleaned/deduplicated by the profiler; re-run typed coercion only.
  const inlineRows = [];
  for (const r of profiled.rows) {
    const row = transformRow(r);
    if (row) inlineRows.push(row);
  }

  let rowCount = inlineRows.length;
  let dataFile = null;
  let dataFileName = null;
  let writer = null;
  let bytesWritten = 0;
  const downstreamSample = inlineRows.slice(0, cfg.downstreamSampleRows);

  const openWriter = async () => {
    await fs.promises.mkdir(workDir, { recursive: true });
    dataFileName = `${profiled.tableName}.csv`;
    dataFile = path.join(workDir, dataFileName);
    writer = fs.createWriteStream(dataFile, { encoding: 'utf8' });
    const header = `\ufeff${columns.map((c) => csvCell(c.colName)).join(',')}\r\n`;
    bytesWritten += Buffer.byteLength(header);
    await writeChunk(writer, header);
    let pending = '';
    for (const row of inlineRows) {
      pending += `${row.map(csvCell).join(',')}\r\n`;
      if (pending.length > 65536) {
        bytesWritten += Buffer.byteLength(pending);
        await writeChunk(writer, pending);
        pending = '';
      }
    }
    if (pending) {
      bytesWritten += Buffer.byteLength(pending);
      await writeChunk(writer, pending);
    }
    inlineRows.length = 0;
  };

  let truncated = false;
  let completed = false;
  try {
    if (!exhausted && !dryRun) {
      let pending = '';
      for (;;) {
        const { value, done } = await iterator.next();
        if (done) break;
        const row = transformRow(value);
        if (!row) continue;
        if (cfg.maxRows > 0 && rowCount >= cfg.maxRows) {
          truncated = true;
          break;
        }
        rowCount += 1;
        if (!writer && rowCount > cfg.inlineRowLimit) await openWriter();
        if (writer) {
          pending += `${row.map(csvCell).join(',')}\r\n`;
          if (pending.length > 65536) {
            bytesWritten += Buffer.byteLength(pending);
            await writeChunk(writer, pending);
            pending = '';
            onProgress({ table: profiled.tableName, rows: rowCount });
          }
        } else {
          inlineRows.push(row);
        }
      }
      if (writer && pending) {
        bytesWritten += Buffer.byteLength(pending);
        await writeChunk(writer, pending);
      }
    }

    if (!writer && !dryRun && rowCount > cfg.inlineRowLimit) await openWriter();
    if (writer) {
      writer.end();
      await once(writer, 'finish');
    }
    completed = true;
  } finally {
    // Always release the source (file descriptor / MCP pagination) and never leave a
    // half-written data file behind when stopping early or failing.
    if (!exhausted && typeof iterator.return === 'function') await iterator.return().catch(() => {});
    if (!completed && writer) {
      writer.destroy();
      if (dataFile) await fs.promises.rm(dataFile, { force: true }).catch(() => {});
    }
  }

  const fullyScanned = !truncated && (exhausted || !dryRun);
  columns.forEach((col, i) => {
    const tracker = uniqueTrackers[i];
    const provenUnique = Boolean(fullyScanned && tracker && !uniqueBroken[i] && tracker.size >= 2);
    col.isUniqueFull = provenUnique;
    if (dataFile || fullyScanned) col.isKeyCandidate = provenUnique && !col.isNumeric;
  });

  const cleaningLog = [...profiled.cleaningLog];
  if (stats.coercionFailures > 0) cleaningLog.push(`Blanked ${stats.coercionFailures} cell(s) that did not match the inferred column type`);
  if (stats.filled > 0) cleaningLog.push(`Custom rule: filled ${stats.filled} blank cell(s) while streaming`);
  if (stats.filteredOut > 0) cleaningLog.push(`Custom rule: filtered out ${stats.filteredOut} row(s) while streaming`);
  if (dedupDisabled) cleaningLog.push(`Duplicate detection stopped after ${cfg.dedupMaxRows.toLocaleString()} distinct rows to bound memory`);
  if (truncated) cleaningLog.push(`Stopped after ${cfg.maxRows.toLocaleString()} rows (POWERBI_MAX_ROWS_PER_TABLE)`);
  if (dataFile) cleaningLog.push(`Staged ${rowCount.toLocaleString()} rows to ${dataFileName} (${(bytesWritten / (1024 * 1024)).toFixed(1)} MB)`);
  if (dryRun && !exhausted) cleaningLog.push(`Preview profiled the first ${sample.length.toLocaleString()} rows; the export streams the full source`);

  return {
    ...profiled,
    rows: dataFile ? downstreamSample : inlineRows,
    sampleRows: downstreamSample,
    rowCount,
    rowCountIsEstimate: dryRun && !exhausted,
    duplicateRowsRemoved: stats.duplicateRowsRemoved,
    cleaningLog,
    dateRanges,
    isFileBacked: Boolean(dataFile),
    dataFile,
    dataFileName,
    dataBytes: bytesWritten,
    sourceName: source.name,
    sourceKind: source.kind,
    powerQueryM: dataFile ? buildFileBackedPowerQueryM(profiled.tableName, columns, dataFileName, DATA_FOLDER_PARAMETER) : profiled.powerQueryM,
  };
}

/**
 * Stages every attached dataset source. Failures on one source are recorded and
 * do not abort the remaining tables.
 */
async function stageDatasetSources({ sources, usedTableNames, options, customRules, workDir, dryRun, limits, onProgress }) {
  const staged = [];
  const failures = [];
  let index = 0;
  for (const entry of sources) {
    index += 1;
    try {
      const table = await stageDatasetTable({
        source: entry.source,
        tablePrefix: `Dataset_${index}`,
        usedTableNames,
        options,
        customRules,
        workDir,
        dryRun,
        limits,
        onProgress,
      });
      staged.push(table);
    } catch (err) {
      failures.push({ source: entry.source.name, reason: err.message });
    }
  }
  return { staged, failures };
}

module.exports = {
  DATA_FOLDER_PARAMETER,
  DEFAULTS,
  coerceCell,
  csvCell,
  stageDatasetSources,
  stageDatasetTable,
};
