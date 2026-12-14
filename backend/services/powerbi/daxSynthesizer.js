const { sanitizeName, makeUniqueName } = require('./tmdlBuilderHelpers');

const KEY_LIKE_COL = /(^|_)(id|key|code|year|monthnum|roworder|sortorder)$/i;

/**
 * Synthesizes deterministic DAX measures (aggregations, % of total, variance, YTD)
 * for profiled tables with globally unique names across the semantic model.
 */
function synthesizeTableMeasures({ profiledTables, relationships = [], aiMeasures = [], usedMeasureNames = new Set() }) {
  const calendarLinkedTables = new Set(
    relationships
      .filter((r) => r.enabled !== false && r.toTable === 'Dim_Calendar')
      .map((r) => r.fromTable)
  );

  const byTable = new Map();
  const allMeasures = [];

  profiledTables.forEach((tbl, tIdx) => {
    const prefix = `T${tIdx + 1}`;
    const list = [];

    const rowCountName = makeUniqueName(`${prefix}_RowCount`, usedMeasureNames);
    list.push({
      name: rowCountName,
      tableName: tbl.tableName,
      expression: `COUNTROWS('${tbl.tableName}')`,
      formatString: '#,0',
      category: 'Count',
      source: 'deterministic',
    });

    const numericCols = tbl.columns.filter((c) => c.isNumeric && !KEY_LIKE_COL.test(c.colName));
    const hasCalendar = calendarLinkedTables.has(tbl.tableName);

    numericCols.slice(0, 4).forEach((col) => {
      const colSlug = sanitizeName(col.colName, 'Metric', 22);

      const sumName = makeUniqueName(`Total_${prefix}_${colSlug}`, usedMeasureNames);
      list.push({
        name: sumName,
        tableName: tbl.tableName,
        expression: `SUM('${tbl.tableName}'[${col.colName}])`,
        formatString: col.formatString || '#,0.##',
        category: 'Aggregation',
        source: 'deterministic',
      });

      const avgName = makeUniqueName(`Avg_${prefix}_${colSlug}`, usedMeasureNames);
      list.push({
        name: avgName,
        tableName: tbl.tableName,
        expression: `AVERAGE('${tbl.tableName}'[${col.colName}])`,
        formatString: '#,0.##',
        category: 'Aggregation',
        source: 'deterministic',
      });

      const pctName = makeUniqueName(`Share_${prefix}_${colSlug}`, usedMeasureNames);
      list.push({
        name: pctName,
        tableName: tbl.tableName,
        expression: `DIVIDE(SUM('${tbl.tableName}'[${col.colName}]), CALCULATE(SUM('${tbl.tableName}'[${col.colName}]), ALL('${tbl.tableName}')), 0)`,
        formatString: '0.0%',
        category: 'Contribution',
        source: 'deterministic',
      });

      if (hasCalendar) {
        const ytdName = makeUniqueName(`YTD_${prefix}_${colSlug}`, usedMeasureNames);
        list.push({
          name: ytdName,
          tableName: tbl.tableName,
          expression: `TOTALYTD(SUM('${tbl.tableName}'[${col.colName}]), 'Dim_Calendar'[Date])`,
          formatString: col.formatString || '#,0.##',
          category: 'Time Intelligence',
          source: 'deterministic',
        });
      }
    });

    // Variance measure when Actual/Value and Target/Budget columns appear together
    const actualCol = numericCols.find((c) => /actual|revenue|sales|amount|value/i.test(c.colName));
    const targetCol = numericCols.find((c) => /target|budget|goal|plan|forecast/i.test(c.colName) && c.colName !== actualCol?.colName);
    if (actualCol && targetCol) {
      const varName = makeUniqueName(`Variance_${prefix}`, usedMeasureNames);
      list.push({
        name: varName,
        tableName: tbl.tableName,
        expression: `SUM('${tbl.tableName}'[${actualCol.colName}]) - SUM('${tbl.tableName}'[${targetCol.colName}])`,
        formatString: '#,0.##',
        category: 'Variance',
        source: 'deterministic',
      });
      const varPctName = makeUniqueName(`Variance_Pct_${prefix}`, usedMeasureNames);
      list.push({
        name: varPctName,
        tableName: tbl.tableName,
        expression: `DIVIDE([${varName}], SUM('${tbl.tableName}'[${targetCol.colName}]), 0)`,
        formatString: '0.0%',
        category: 'Variance',
        source: 'deterministic',
      });
    }

    byTable.set(tbl.tableName, list);
    allMeasures.push(...list);
  });

  // Attach validated AI-generated measures to their target tables
  for (const m of Array.isArray(aiMeasures) ? aiMeasures : []) {
    if (!m || !byTable.has(m.tableName)) continue;
    const safeName = makeUniqueName(sanitizeName(m.name, 'AI_Metric', 34), usedMeasureNames);
    const entry = {
      name: safeName,
      tableName: m.tableName,
      expression: m.expression,
      formatString: m.formatString || '#,0.##',
      category: 'AI Synthesized',
      description: m.description || '',
      source: 'ai',
    };
    byTable.get(m.tableName).push(entry);
    allMeasures.push(entry);
  }

  return { byTable, allMeasures };
}

module.exports = {
  synthesizeTableMeasures,
};
