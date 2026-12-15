const crypto = require('crypto');

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function normalizeKeyName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/(_id|id|_code|code|_name|name|_key|key)$/i, '')
    .replace(/[^a-z0-9]/g, '');
}

const FULL_DAY_RANGE_LIMIT_DAYS = 7400;

/**
 * Generates a Dim_Calendar date table covering all detected date values across profiled tables.
 * File-backed tables contribute their streamed min/max `dateRanges` instead of in-memory rows.
 */
function buildDimCalendar(profiledTables) {
  const dateStrings = new Set();
  for (const tbl of profiledTables) {
    tbl.columns.forEach((col, cIdx) => {
      if (!col.isDate) return;
      for (const row of tbl.rows || []) {
        const val = String(row[cIdx] || '').trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          dateStrings.add(val);
        }
      }
    });
    for (const range of Object.values(tbl.dateRanges || {})) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(range?.min || '')) dateStrings.add(range.min);
      if (/^\d{4}-\d{2}-\d{2}$/.test(range?.max || '')) dateStrings.add(range.max);
    }
  }

  if (dateStrings.size === 0) return null;

  const sorted = [...dateStrings].sort();
  const minIso = sorted[0];
  const maxIso = sorted[sorted.length - 1];
  const start = new Date(`${minIso}T00:00:00Z`);
  const end = new Date(`${maxIso}T00:00:00Z`);
  const diffDays = Math.round((end - start) / 86400000);

  // Emit every calendar day for spans up to ~20 years so every fact date has a dimension row;
  // beyond that fall back to observed dates + month starts.
  const finalDates = new Set(sorted);
  if (diffDays >= 0 && diffDays <= FULL_DAY_RANGE_LIMIT_DAYS) {
    for (let d = 0; d <= diffDays; d++) {
      const cur = new Date(start.getTime() + d * 86400000);
      finalDates.add(cur.toISOString().slice(0, 10));
    }
  } else {
    // Ensure month starts across span up to 60 months
    let y = start.getUTCFullYear();
    let m = start.getUTCMonth();
    const endY = end.getUTCFullYear();
    const endM = end.getUTCMonth();
    while (y < endY || (y === endY && m <= endM)) {
      finalDates.add(`${y}-${String(m + 1).padStart(2, '0')}-01`);
      m += 1;
      if (m >= 12) { m = 0; y += 1; }
    }
  }

  const ordered = [...finalDates].sort();
  const rows = ordered.map((iso) => {
    const [ys, ms] = iso.split('-');
    const year = Number(ys);
    const monthNum = Number(ms);
    const quarter = `Q${Math.ceil(monthNum / 3)}`;
    const monthName = MONTH_NAMES[monthNum - 1] || 'Jan';
    return [iso, year, quarter, monthNum, monthName, `${ys}-${ms}`];
  });

  return {
    tableName: 'Dim_Calendar',
    displayTitle: 'Calendar Dimension',
    rowCount: rows.length,
    columns: [
      { colName: 'Date', tmdlType: 'dateTime', daxType: 'DATETIME', formatString: 'yyyy-mm-dd', summarizeBy: 'none', isKey: true, isDate: true },
      { colName: 'Year', tmdlType: 'int64', daxType: 'INTEGER', formatString: '0', summarizeBy: 'none' },
      { colName: 'Quarter', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none' },
      { colName: 'MonthNum', tmdlType: 'int64', daxType: 'INTEGER', formatString: '0', summarizeBy: 'none' },
      { colName: 'MonthName', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none', sortByColumn: 'MonthNum' },
      { colName: 'YearMonth', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none' },
    ],
    rows,
  };
}

function isReachable(adj, start, target) {
  if (start === target) return true;
  const visited = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const nxt of adj.get(cur) || []) {
      if (nxt === target) return true;
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }
  return false;
}

function addActiveEdge(adj, a, b) {
  if (!adj.has(a)) adj.set(a, new Set());
  if (!adj.has(b)) adj.set(b, new Set());
  adj.get(a).add(b);
  adj.get(b).add(a);
}

/**
 * A column may sit on the "one" side only if it is unique across the whole table.
 * Streamed tables expose only a sample in `rows`, so they must carry proof from the
 * full pass (`isUniqueFull`); inline tables are checked against their complete rows.
 */
function isProvenUnique(table, column, valueSet, values) {
  if (table.isFileBacked || table.sourceKind === 'file' || table.sourceKind === 'mcp') {
    return column.isUniqueFull === true;
  }
  return valueSet.size === values.length && valueSet.size >= 2;
}

/**
 * Detects valid * : 1 / 1 : 1 relationships across profiled tables and Dim_Calendar,
 * marking edges that would introduce filter cycles/ambiguity as isActive: false.
 */
function detectRelationships(profiledTables, dimCalendar = null, aiSuggestedLinks = []) {
  const relationships = [];
  const connectedPairs = new Set();
  const activeAdj = new Map();

  const pairKey = (a, b) => [a, b].sort().join('::');

  // 1. Link every date column to Dim_Calendar[Date]
  if (dimCalendar) {
    for (const tbl of profiledTables) {
      const dateCol = tbl.columns.find((c) => c.isDate);
      if (dateCol) {
        relationships.push({
          id: crypto.randomUUID(),
          fromTable: tbl.tableName,
          fromColumn: dateCol.colName,
          toTable: dimCalendar.tableName,
          toColumn: 'Date',
          cardinality: 'manyToOne',
          isActive: true,
          source: 'calendar',
          confidence: 1,
          enabled: true,
        });
        connectedPairs.add(pairKey(tbl.tableName, dimCalendar.tableName));
        addActiveEdge(activeAdj, tbl.tableName, dimCalendar.tableName);
      }
    }
  }

  // Build AI link hint lookup for fuzzy semantic matching
  const aiHintSet = new Set(
    (Array.isArray(aiSuggestedLinks) ? aiSuggestedLinks : []).map(
      (l) => `${String(l.fromTable).toLowerCase()}.${String(l.fromColumn).toLowerCase()}->${String(l.toTable).toLowerCase()}.${String(l.toColumn).toLowerCase()}`
    )
  );

  // 2. Detect cross-table dimension links (* : 1)
  for (let i = 0; i < profiledTables.length; i++) {
    for (let j = i + 1; j < profiledTables.length; j++) {
      const tA = profiledTables[i];
      const tB = profiledTables[j];
      if (connectedPairs.has(pairKey(tA.tableName, tB.tableName))) continue;

      let bestCandidate = null;

      for (const cA of tA.columns) {
        if (cA.isDate || cA.daxType === 'DOUBLE' || cA.daxType === 'BOOLEAN') continue;
        const valsA = (tA.rows || []).map((r) => String(r[cA.colIdx] ?? '').trim()).filter(Boolean);
        if (valsA.length === 0) continue;
        const setA = new Set(valsA);
        const uniqueA = isProvenUnique(tA, cA, setA, valsA);

        for (const cB of tB.columns) {
          if (cB.isDate || cB.daxType === 'DOUBLE' || cB.daxType === 'BOOLEAN') continue;
          const exactOrNormMatch =
            cA.colName.toLowerCase() === cB.colName.toLowerCase() ||
            (normalizeKeyName(cA.colName) && normalizeKeyName(cA.colName) === normalizeKeyName(cB.colName));
          const aiHinted =
            aiHintSet.has(`${tA.tableName.toLowerCase()}.${cA.colName.toLowerCase()}->${tB.tableName.toLowerCase()}.${cB.colName.toLowerCase()}`) ||
            aiHintSet.has(`${tB.tableName.toLowerCase()}.${cB.colName.toLowerCase()}->${tA.tableName.toLowerCase()}.${cA.colName.toLowerCase()}`);

          if (!exactOrNormMatch && !aiHinted) continue;

          const valsB = (tB.rows || []).map((r) => String(r[cB.colIdx] ?? '').trim()).filter(Boolean);
          if (valsB.length === 0) continue;
          const setB = new Set(valsB);
          const uniqueB = isProvenUnique(tB, cB, setB, valsB);

          // At least one side must be a unique 1-side key for a valid * : 1 / 1 : 1 Power BI relationship
          if (!uniqueA && !uniqueB) continue;

          let overlap = 0;
          for (const v of setA) {
            if (setB.has(v)) overlap += 1;
          }
          const minCard = Math.min(setA.size, setB.size);
          const overlapRatio = minCard > 0 ? overlap / minCard : 0;
          if (overlap < 2 && overlapRatio < 0.5) continue;

          const fromIsA = uniqueB && (!uniqueA || valsA.length >= valsB.length);
          const candidate = {
            id: crypto.randomUUID(),
            fromTable: fromIsA ? tA.tableName : tB.tableName,
            fromColumn: fromIsA ? cA.colName : cB.colName,
            toTable: fromIsA ? tB.tableName : tA.tableName,
            toColumn: fromIsA ? cB.colName : cA.colName,
            cardinality: uniqueA && uniqueB ? 'oneToOne' : 'manyToOne',
            source: aiHinted && !exactOrNormMatch ? 'ai' : 'deterministic',
            confidence: Number(overlapRatio.toFixed(2)),
            enabled: true,
          };

          if (!bestCandidate || candidate.confidence > bestCandidate.confidence) {
            bestCandidate = candidate;
          }
        }
      }

      if (bestCandidate) {
        const createsCycle = isReachable(activeAdj, bestCandidate.fromTable, bestCandidate.toTable);
        bestCandidate.isActive = !createsCycle;
        if (!createsCycle) {
          addActiveEdge(activeAdj, bestCandidate.fromTable, bestCandidate.toTable);
        }
        relationships.push(bestCandidate);
        connectedPairs.add(pairKey(tA.tableName, tB.tableName));
      }
    }
  }

  return relationships;
}

/**
 * Serializes enabled relationships into Power BI TMDL definition/relationships.tmdl format.
 */
function buildRelationshipsTmdl(relationships) {
  const active = (Array.isArray(relationships) ? relationships : []).filter((r) => r && r.enabled !== false);
  if (active.length === 0) return null;

  return active
    .map((rel) => {
      const lines = [
        `relationship ${rel.id || crypto.randomUUID()}`,
        `\tfromColumn: ${rel.fromTable}.${rel.fromColumn}`,
        `\ttoColumn: ${rel.toTable}.${rel.toColumn}`,
      ];
      if (rel.isActive === false) {
        lines.push('\tisActive: false');
      }
      if (rel.cardinality === 'oneToOne') {
        lines.push('\tcrossFilteringBehavior: bothDirections');
        lines.push('\tfromCardinality: one');
        lines.push('\ttoCardinality: one');
      }
      return lines.join('\n');
    })
    .join('\n\n') + '\n';
}

module.exports = {
  buildDimCalendar,
  detectRelationships,
  buildRelationshipsTmdl,
  normalizeKeyName,
};
