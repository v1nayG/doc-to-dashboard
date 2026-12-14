const crypto = require('crypto');

const MAX_INLINE_ROWS = 1500;

function sanitizeName(raw, fallback = 'Item', maxLen = 40) {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9 _-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '_');
  const sliced = (cleaned || fallback).slice(0, maxLen).replace(/^_+|_+$/g, '');
  if (!sliced || /^[0-9]/.test(sliced)) {
    return `${fallback}_${sliced || '1'}`.slice(0, maxLen);
  }
  return sliced;
}

function makeUniqueName(candidate, usedSet) {
  let name = candidate;
  let n = 2;
  while (usedSet.has(name.toLowerCase())) {
    name = `${candidate.slice(0, 34)}_${n}`;
    n += 1;
  }
  usedSet.add(name.toLowerCase());
  return name;
}

function escapeDaxString(val) {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/"/g, '""')
    .slice(0, 500);
}

function toNumericValue(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const str = String(val ?? '').trim();
  if (!str) return null;
  const suffixMatch = str.match(/^[-+$₹€£\s]*([0-9][0-9,]*\.?[0-9]*)\s*([KMBkmb])?%?\s*$/);
  if (suffixMatch) {
    let num = Number(suffixMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) return null;
    if (str.trim().startsWith('-')) num = -Math.abs(num);
    const mult = { k: 1e3, m: 1e6, b: 1e9 }[(suffixMatch[2] || '').toLowerCase()] || 1;
    return num * mult;
  }
  const stripped = Number(str.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(stripped) && /[0-9]/.test(str) ? stripped : null;
}

function inferColumnMeta(headers, rows) {
  const usedCols = new Set();
  return headers.map((h, colIdx) => {
    const colName = makeUniqueName(sanitizeName(h, `Col_${colIdx + 1}`, 32), usedCols);
    const displayLabel = String(h || `Column ${colIdx + 1}`).trim() || `Column ${colIdx + 1}`;
    const samples = rows
      .slice(0, MAX_INLINE_ROWS)
      .map((r) => r?.[colIdx])
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '');

    let allInt = samples.length > 0;
    let allNum = samples.length > 0;

    for (const sample of samples) {
      const n = typeof sample === 'number' ? sample : toNumericValue(sample);
      if (n === null || !Number.isFinite(n)) {
        allInt = false;
        allNum = false;
        break;
      }
      if (!Number.isInteger(n)) {
        allInt = false;
      }
    }

    const tmdlType = allInt ? 'int64' : allNum ? 'double' : 'string';
    const daxType = allInt ? 'INTEGER' : allNum ? 'DOUBLE' : 'STRING';
    return { colName, displayLabel, colIdx, tmdlType, daxType };
  });
}

function formatDaxCell(rawValue, daxType) {
  if (daxType === 'INTEGER') {
    const n = toNumericValue(rawValue);
    return Number.isFinite(n) ? String(Math.round(n)) : '0';
  }
  if (daxType === 'DOUBLE') {
    const n = toNumericValue(rawValue);
    return Number.isFinite(n) ? String(Number(n.toFixed(6))) : '0.0';
  }
  return `"${escapeDaxString(rawValue ?? '')}"`;
}

function buildDataTableExpression(colDefs, rows) {
  const safeRows = rows.length ? rows.slice(0, MAX_INLINE_ROWS) : [colDefs.map((c) => (c.daxType === 'STRING' ? 'No Data' : 0))];
  const schemaArgs = colDefs.map((c) => `"${escapeDaxString(c.colName)}", ${c.daxType}`).join(', ');
  const rowLiterals = safeRows
    .map((r) => `{ ${colDefs.map((c, idx) => formatDaxCell(r[idx], c.daxType)).join(', ')} }`)
    .join(', ');
  return `DATATABLE ( ${schemaArgs}, { ${rowLiterals} } )`;
}

function buildTableTmdl({ tableName, columns, measures = [], rows }) {
  const lines = [`table ${tableName}`, `\tlineageTag: ${crypto.randomUUID()}`, ''];

  for (const col of columns) {
    lines.push(`\tcolumn ${col.colName}`);
    lines.push(`\t\tdataType: ${col.tmdlType}`);
    if (col.formatString) lines.push(`\t\tformatString: ${col.formatString}`);
    if (col.isHidden) lines.push(`\t\tisHidden`);
    lines.push(`\t\tlineageTag: ${crypto.randomUUID()}`);
    lines.push(`\t\tsummarizeBy: ${col.summarizeBy || (col.tmdlType === 'string' ? 'none' : 'sum')}`);
    lines.push(`\t\tsourceColumn: [${col.colName}]`);
    if (col.sortByColumn) lines.push(`\t\tsortByColumn: ${col.sortByColumn}`);
    lines.push('');
    lines.push('\t\tannotation SummarizationSetBy = Automatic');
    lines.push('');
  }

  for (const m of measures) {
    lines.push(`\tmeasure ${m.name} = ${m.expression}`);
    if (m.formatString) lines.push(`\t\tformatString: ${m.formatString}`);
    lines.push(`\t\tlineageTag: ${crypto.randomUUID()}`);
    lines.push('');
  }

  const daxSource = buildDataTableExpression(columns, rows);
  lines.push(`\tpartition ${tableName} = calculated`);
  lines.push(`\t\tmode: import`);
  lines.push(`\t\tsource = ${daxSource}`);
  lines.push('');

  return lines.join('\n');
}

function kpiFormatString(unit) {
  const u = String(unit || '').trim();
  if (u === '%') return '#,0.##"%"';
  if (['$', '€', '£', '₹'].includes(u)) return `${u}#,0.##`;
  if (u) return `#,0.##" ${escapeDaxString(u)}"`;
  return '#,0.##';
}

/**
 * Builds the complete SemanticModel TMDL folder structure in memory.
 * @param {object} dashboard
 * @returns {{ files: Record<string, string>, modelMeta: object }}
 */
function buildSemanticModel(dashboard) {
  const title = String(dashboard?.title || 'DocDash Report').trim() || 'DocDash Report';
  const kpis = Array.isArray(dashboard?.kpis) ? dashboard.kpis : [];
  const charts = Array.isArray(dashboard?.charts) ? dashboard.charts : [];
  const tables = Array.isArray(dashboard?.tables) ? dashboard.tables : [];

  const files = {};
  const tableNames = [];
  const usedTableNames = new Set();

  // 1. KPI_Metrics table + explicit DAX measure per KPI
  const kpiMeta = [];
  if (kpis.length > 0) {
    const tblName = makeUniqueName('KPI_Metrics', usedTableNames);
    tableNames.push(tblName);

    const kpiCols = [
      { colName: 'SortOrder', tmdlType: 'int64', daxType: 'INTEGER', formatString: '0', summarizeBy: 'none' },
      { colName: 'MetricLabel', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none', sortByColumn: 'SortOrder' },
      { colName: 'DisplayValue', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none' },
      { colName: 'NumericValue', tmdlType: 'double', daxType: 'DOUBLE', formatString: '#,0.##', summarizeBy: 'sum' },
      { colName: 'Unit', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none' },
      { colName: 'Trend', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none' },
    ];

    const seenKpiLabels = new Set();
    const kpiRows = [];
    const kpiMeasures = [];

    kpis.forEach((kpi, idx) => {
      const sortOrder = idx + 1;
      const baseLabel = String(kpi?.label || `Metric ${sortOrder}`).trim() || `Metric ${sortOrder}`;
      let uniqueLabel = baseLabel;
      if (seenKpiLabels.has(uniqueLabel.toLowerCase())) {
        uniqueLabel = `${baseLabel} (${sortOrder})`;
      }
      seenKpiLabels.add(uniqueLabel.toLowerCase());

      const rawDisplay = String(kpi?.value ?? '0');
      const numeric = toNumericValue(rawDisplay);
      const isNumeric = numeric !== null;
      const unit = String(kpi?.unit || '').trim();
      const trend = String(kpi?.trend || 'neutral').trim();

      kpiRows.push([sortOrder, uniqueLabel, rawDisplay, isNumeric ? numeric : 0, unit, trend]);

      const measureName = `KPI_${sortOrder}`;
      const expr = isNumeric
        ? `CALCULATE(MAX('${tblName}'[NumericValue]), '${tblName}'[SortOrder] = ${sortOrder})`
        : `CALCULATE(MAX('${tblName}'[DisplayValue]), '${tblName}'[SortOrder] = ${sortOrder})`;

      kpiMeasures.push({
        name: measureName,
        expression: expr,
        formatString: isNumeric ? kpiFormatString(unit) : undefined,
      });

      kpiMeta.push({
        index: idx,
        label: baseLabel,
        displayValue: rawDisplay,
        unit,
        trend,
        tableName: tblName,
        measureName,
      });
    });

    files[`definition/tables/${tblName}.tmdl`] = buildTableTmdl({
      tableName: tblName,
      columns: kpiCols,
      measures: kpiMeasures,
      rows: kpiRows,
    });
  }

  // 2. Chart_* tables (one table per dashboard chart with RowOrder, Category, Value, [TargetValue])
  const chartMeta = [];
  charts.forEach((chart, idx) => {
    const tblName = makeUniqueName(sanitizeName(`Chart_${idx + 1}_${chart?.title || ''}`, `Chart_${idx + 1}`, 36), usedTableNames);
    tableNames.push(tblName);

    const points = Array.isArray(chart?.data) ? chart.data : [];
    const hasTarget = points.some((p) => p?.target !== undefined && p?.target !== null && toNumericValue(p.target) !== null);

    const cols = [
      { colName: 'RowOrder', tmdlType: 'int64', daxType: 'INTEGER', formatString: '0', summarizeBy: 'none' },
      { colName: 'Category', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none', sortByColumn: 'RowOrder' },
      { colName: 'Value', tmdlType: 'double', daxType: 'DOUBLE', formatString: '#,0.##', summarizeBy: 'sum' },
    ];
    if (hasTarget) {
      cols.push({ colName: 'TargetValue', tmdlType: 'double', daxType: 'DOUBLE', formatString: '#,0.##', summarizeBy: 'sum' });
    }

    const seenCats = new Set();
    const rows = points.map((pt, pIdx) => {
      const baseCat = String(pt?.label ?? `Item ${pIdx + 1}`).trim() || `Item ${pIdx + 1}`;
      let cat = baseCat;
      if (seenCats.has(cat.toLowerCase())) {
        cat = `${baseCat} (${pIdx + 1})`;
      }
      seenCats.add(cat.toLowerCase());
      const val = toNumericValue(pt?.value) ?? 0;
      return hasTarget ? [pIdx + 1, cat, val, toNumericValue(pt?.target) ?? 0] : [pIdx + 1, cat, val];
    });

    const mTotal = `Chart_${idx + 1}_Total`;
    const mAvg = `Chart_${idx + 1}_Avg`;
    const mTarget = `Chart_${idx + 1}_Target`;
    const measures = [
      {
        name: mTotal,
        expression: `SUM('${tblName}'[Value])`,
        formatString: '#,0.##',
      },
      {
        name: mAvg,
        expression: `AVERAGE('${tblName}'[Value])`,
        formatString: '#,0.##',
      },
    ];
    if (hasTarget) {
      measures.push({
        name: mTarget,
        expression: `SUM('${tblName}'[TargetValue])`,
        formatString: '#,0.##',
      });
    }

    files[`definition/tables/${tblName}.tmdl`] = buildTableTmdl({
      tableName: tblName,
      columns: cols,
      measures,
      rows,
    });

    chartMeta.push({
      index: idx,
      title: String(chart?.title || `Chart ${idx + 1}`),
      originalType: chart?.type || 'bar',
      tableName: tblName,
      categoryCol: 'Category',
      rowOrderCol: 'RowOrder',
      valueCol: 'Value',
      measureName: mTotal,
      targetCol: hasTarget ? 'TargetValue' : null,
      targetMeasureName: hasTarget ? mTarget : null,
    });
  });

  // 3. Data Tables (one table per extracted table)
  const tableMeta = [];
  tables.forEach((tbl, idx) => {
    const headers = Array.isArray(tbl?.headers) && tbl.headers.length ? tbl.headers : ['Column_1'];
    const rawRows = Array.isArray(tbl?.rows) ? tbl.rows : [];
    const tblName = makeUniqueName(sanitizeName(`Data_${idx + 1}_${tbl?.title || ''}`, `Data_${idx + 1}`, 36), usedTableNames);
    tableNames.push(tblName);

    const cols = inferColumnMeta(headers, rawRows);
    const normalizedRows = rawRows.map((r) => cols.map((_, cIdx) => r?.[cIdx] ?? ''));

    files[`definition/tables/${tblName}.tmdl`] = buildTableTmdl({
      tableName: tblName,
      columns: cols,
      measures: [{ name: `Table_${idx + 1}_RowCount`, expression: `COUNTROWS('${tblName}')`, formatString: '#,0' }],
      rows: normalizedRows,
    });

    tableMeta.push({
      index: idx,
      title: String(tbl?.title || `Table ${idx + 1}`),
      tableName: tblName,
      columns: cols,
    });
  });

  // Ensure non-empty model even for empty dashboards
  if (tableNames.length === 0) {
    const tblName = 'DocDash_Summary';
    tableNames.push(tblName);
    files[`definition/tables/${tblName}.tmdl`] = buildTableTmdl({
      tableName: tblName,
      columns: [{ colName: 'Title', tmdlType: 'string', daxType: 'STRING', summarizeBy: 'none' }],
      measures: [],
      rows: [[title]],
    });
  }

  files['.platform'] = JSON.stringify(
    {
      $schema: 'https://developer.microsoft.com/json-schemas/fabric/gitIntegration/platformProperties/2.0.0/schema.json',
      metadata: {
        type: 'SemanticModel',
        displayName: title,
      },
      config: {
        version: '2.0',
        logicalId: crypto.randomUUID(),
      },
    },
    null,
    2
  );

  files['definition.pbism'] = JSON.stringify(
    {
      $schema: 'https://developer.microsoft.com/json-schemas/fabric/item/semanticModel/definitionProperties/1.0.0/schema.json',
      version: '4.2',
      settings: {},
    },
    null,
    2
  );

  files['definition/database.tmdl'] = 'database\n\tcompatibilityLevel: 1606\n\tcompatibilityMode: powerBI\n';

  const modelLines = [
    'model Model',
    '\tculture: en-US',
    '\tdefaultPowerBIDataSourceVersion: powerBI_V3',
    '\tsourceQueryCulture: en-US',
    '\tdataAccessOptions',
    '\t\tlegacyRedirects',
    '\t\treturnErrorValuesAsNull',
    '',
    'annotation __PBI_TimeIntelligenceEnabled = 0',
    '',
    'annotation PBI_ProTooling = ["DevMode"]',
    '',
    ...tableNames.map((t) => `ref table ${t}`),
    '',
    'ref cultureInfo en-US',
    '',
  ];
  files['definition/model.tmdl'] = modelLines.join('\n');
  files['definition/cultures/en-US.tmdl'] = 'cultureInfo en-US\n';

  return {
    files,
    modelMeta: { title, tableNames, kpiMeta, chartMeta, tableMeta },
  };
}

module.exports = {
  buildSemanticModel,
  sanitizeName,
  escapeDaxString,
  toNumericValue,
  inferColumnMeta,
};
