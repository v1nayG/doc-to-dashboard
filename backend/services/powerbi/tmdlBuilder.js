const crypto = require('crypto');
const {
  sanitizeName,
  makeUniqueName,
  escapeDaxString,
  toNumericValue,
  inferUnitFromDisplay,
  formatDaxCell,
} = require('./tmdlBuilderHelpers');
const { profileDashboardTables, buildFileBackedPowerQueryM } = require('./dataProfiler');
const { buildDimCalendar, detectRelationships, buildRelationshipsTmdl } = require('./relationshipDetector');
const { synthesizeTableMeasures } = require('./daxSynthesizer');

const DATA_FOLDER_PARAMETER = 'DocDash_DataFolder';

function buildDataTableExpression(colDefs, rows) {
  const safeRows = rows.length
    ? rows
    : [colDefs.map((c) => (c.daxType === 'STRING' ? 'No Data' : c.daxType === 'DATETIME' ? '2025-01-01' : 0))];
  const schemaArgs = colDefs.map((c) => `"${escapeDaxString(c.colName)}", ${c.daxType}`).join(', ');
  const rowLiterals = safeRows
    .map((r) => `{ ${colDefs.map((c, idx) => formatDaxCell(r[idx], c.daxType)).join(', ')} }`)
    .join(', ');
  return `DATATABLE ( ${schemaArgs}, { ${rowLiterals} } )`;
}

function buildTableTmdl({ tableName, columns, measures = [], rows, powerQueryM = null }) {
  const lines = [`table ${tableName}`, `\tlineageTag: ${crypto.randomUUID()}`, ''];

  for (const col of columns) {
    lines.push(`\tcolumn ${col.colName}`);
    lines.push(`\t\tdataType: ${col.tmdlType}`);
    if (col.formatString) lines.push(`\t\tformatString: ${col.formatString}`);
    if (col.isKey) lines.push(`\t\tisKey`);
    if (col.isHidden) lines.push(`\t\tisHidden`);
    lines.push(`\t\tlineageTag: ${crypto.randomUUID()}`);
    lines.push(`\t\tsummarizeBy: ${col.summarizeBy || (col.tmdlType === 'string' || col.tmdlType === 'dateTime' ? 'none' : 'sum')}`);
    // Import (M) partitions bind to the query's output column name; calculated tables use the DAX [Col] form.
    lines.push(powerQueryM ? `\t\tsourceColumn: ${col.colName}` : `\t\tsourceColumn: [${col.colName}]`);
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

  if (powerQueryM) {
    // File-backed tables load from the staged CSV through Power Query instead of a DAX literal.
    lines.push(`\tpartition ${tableName} = m`);
    lines.push(`\t\tmode: import`);
    lines.push(`\t\tsource =`);
    for (const mLine of String(powerQueryM).split('\n')) {
      if (mLine.startsWith('//')) continue;
      lines.push(`\t\t\t\t${mLine}`);
    }
    lines.push('');
    return lines.join('\n');
  }

  const daxSource = buildDataTableExpression(columns, rows);
  lines.push(`\tpartition ${tableName} = calculated`);
  lines.push(`\t\tmode: import`);
  lines.push(`\t\tsource = ${daxSource}`);
  lines.push('');

  return lines.join('\n');
}

function buildDataFolderExpressionTmdl(parameterName, defaultFolder) {
  const escaped = String(defaultFolder).replace(/"/g, '""');
  return [
    `expression ${parameterName} = "${escaped}" meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]`,
    `\tlineageTag: ${crypto.randomUUID()}`,
    '',
    '\tannotation PBI_ResultType = Text',
    '',
  ].join('\n');
}

function kpiFormatString(unit) {
  const u = String(unit || '').trim();
  if (u === '%') return '#,0.##"%"';
  if (['$', '€', '£', '₹'].includes(u)) return `${u}#,0.##`;
  if (u) return `#,0.##" ${escapeDaxString(u)}"`;
  return '#,0.##';
}

/**
 * Runs Stages 1-3 (Profiling/Cleaning, Relationships/Calendar, DAX Synthesis)
 * and builds the complete SemanticModel TMDL folder structure in memory.
 * `stagedTables` are pre-streamed dataset tables (see dataStaging.js) appended to the model.
 */
function buildSemanticModel(dashboard, pipelineConfig = {}, { stagedTables = [] } = {}) {
  const title = String(dashboard?.title || 'DocDash Report').trim() || 'DocDash Report';
  const kpis = Array.isArray(dashboard?.kpis) ? dashboard.kpis : [];
  const charts = Array.isArray(dashboard?.charts) ? dashboard.charts : [];

  const files = {};
  const tableNames = [];
  const usedTableNames = new Set();
  const usedMeasureNames = new Set();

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
      const unit = String(kpi?.unit || '').trim() || inferUnitFromDisplay(rawDisplay);
      const trend = String(kpi?.trend || 'neutral').trim();

      kpiRows.push([sortOrder, uniqueLabel, rawDisplay, isNumeric ? numeric : 0, unit, trend]);

      const measureName = makeUniqueName(`KPI_${sortOrder}`, usedMeasureNames);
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

    const mTotal = makeUniqueName(`Chart_${idx + 1}_Total`, usedMeasureNames);
    const mAvg = makeUniqueName(`Chart_${idx + 1}_Avg`, usedMeasureNames);
    const mTarget = makeUniqueName(`Chart_${idx + 1}_Target`, usedMeasureNames);
    const measures = [
      { name: mTotal, expression: `SUM('${tblName}'[Value])`, formatString: '#,0.##' },
      { name: mAvg, expression: `AVERAGE('${tblName}'[Value])`, formatString: '#,0.##' },
    ];
    if (hasTarget) {
      measures.push({ name: mTarget, expression: `SUM('${tblName}'[TargetValue])`, formatString: '#,0.##' });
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

  // 3. Stage 1: Profile & Clean Data_* tables (+ optional user custom cleaning rules)
  const cleaningOptions = pipelineConfig.cleaningOptions || {};
  const { profiledTables: inlineTables, summary: inlineSummary } = profileDashboardTables(
    dashboard,
    cleaningOptions,
    pipelineConfig.customCleaningRules || null
  );
  inlineTables.forEach((pt) => usedTableNames.add(pt.tableName.toLowerCase()));

  // 3b. Append streamed dataset tables, renaming on collision with inline tables.
  const dataFolderParameter = DATA_FOLDER_PARAMETER;
  const stagedProfiled = (Array.isArray(stagedTables) ? stagedTables : []).map((st) => {
    if (!usedTableNames.has(st.tableName.toLowerCase())) {
      usedTableNames.add(st.tableName.toLowerCase());
      return st;
    }
    const renamed = makeUniqueName(st.tableName, usedTableNames);
    return {
      ...st,
      tableName: renamed,
      powerQueryM: st.isFileBacked
        ? buildFileBackedPowerQueryM(renamed, st.columns, st.dataFileName, dataFolderParameter)
        : st.powerQueryM,
    };
  });
  const profiledTables = [...inlineTables, ...stagedProfiled];
  const profilingSummary = {
    ...inlineSummary,
    tableCount: profiledTables.length,
    totalRows: profiledTables.reduce((s, t) => s + (t.rowCount || 0), 0),
    totalDuplicatesRemoved: profiledTables.reduce((s, t) => s + (t.duplicateRowsRemoved || 0), 0),
    dateColumnsFound: profiledTables.reduce((s, t) => s + t.columns.filter((c) => c.isDate).length, 0),
    streamedTableCount: stagedProfiled.length,
    fileBackedTableCount: stagedProfiled.filter((t) => t.isFileBacked).length,
  };

  // 4. Stage 2: Dim_Calendar + Relationships
  const shouldGenerateCalendar = pipelineConfig.generateCalendar !== false;
  const dimCalendar = shouldGenerateCalendar ? buildDimCalendar(profiledTables) : null;
  const aiSuggestedLinks = pipelineConfig.aiSuggestedLinks || [];
  let relationships = detectRelationships(profiledTables, dimCalendar, aiSuggestedLinks);

  if (Array.isArray(pipelineConfig.disabledRelationships)) {
    const disabledSet = new Set(pipelineConfig.disabledRelationships);
    relationships = relationships.map((r) => ({
      ...r,
      enabled: !disabledSet.has(`${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}`),
    }));
  }

  // 5. Stage 3: Synthesize DAX Measures (deterministic + validated AI measures)
  const { byTable: measuresByTable, allMeasures } = synthesizeTableMeasures({
    profiledTables,
    relationships,
    aiMeasures: pipelineConfig.aiMeasures || [],
    usedMeasureNames,
  });

  const tableMeta = [];
  const dataFiles = [];
  profiledTables.forEach((pt, idx) => {
    tableNames.push(pt.tableName);
    const tblMeasures = measuresByTable.get(pt.tableName) || [];
    files[`definition/tables/${pt.tableName}.tmdl`] = buildTableTmdl({
      tableName: pt.tableName,
      columns: pt.columns,
      measures: tblMeasures,
      rows: pt.rows,
      powerQueryM: pt.isFileBacked ? pt.powerQueryM : null,
    });
    if (pt.isFileBacked && pt.dataFile) {
      dataFiles.push({ tableName: pt.tableName, fileName: pt.dataFileName, path: pt.dataFile, bytes: pt.dataBytes || 0, rowCount: pt.rowCount });
    }
    tableMeta.push({
      index: idx,
      title: pt.displayTitle,
      tableName: pt.tableName,
      columns: pt.columns,
      rowCount: pt.rowCount,
      rowCountIsEstimate: Boolean(pt.rowCountIsEstimate),
      cleaningLog: pt.cleaningLog,
      powerQueryM: pt.powerQueryM,
      isFileBacked: Boolean(pt.isFileBacked),
      dataFileName: pt.dataFileName || null,
      sourceName: pt.sourceName || null,
      sourceKind: pt.sourceKind || 'inline',
    });
  });

  if (dimCalendar) {
    tableNames.push(dimCalendar.tableName);
    files[`definition/tables/${dimCalendar.tableName}.tmdl`] = buildTableTmdl({
      tableName: dimCalendar.tableName,
      columns: dimCalendar.columns,
      measures: [],
      rows: dimCalendar.rows,
    });
  }

  const usesDataFolder = dataFiles.length > 0;
  const dataFolderDefault = String(pipelineConfig.dataFolder || 'C:\\DocDashData').trim() || 'C:\\DocDashData';
  if (usesDataFolder) {
    files['definition/expressions.tmdl'] = buildDataFolderExpressionTmdl(dataFolderParameter, dataFolderDefault);
  }

  const relationshipsTmdl = buildRelationshipsTmdl(relationships);
  if (relationshipsTmdl) {
    files['definition/relationships.tmdl'] = relationshipsTmdl;
  }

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
    ...(usesDataFolder ? [`ref expression ${dataFolderParameter}`, ''] : []),
    'ref cultureInfo en-US',
    '',
  ];
  files['definition/model.tmdl'] = modelLines.join('\n');
  files['definition/cultures/en-US.tmdl'] = 'cultureInfo en-US\n';

  return {
    files,
    modelMeta: {
      title,
      tableNames,
      kpiMeta,
      chartMeta,
      tableMeta,
      dimCalendar: dimCalendar ? { tableName: dimCalendar.tableName, rowCount: dimCalendar.rowCount } : null,
      relationships,
      synthesizedMeasures: allMeasures,
      profilingSummary,
      dataFiles,
      usesDataFolder,
      dataFolderParameter: usesDataFolder ? dataFolderParameter : null,
      dataFolderDefault: usesDataFolder ? dataFolderDefault : null,
    },
  };
}

module.exports = {
  DATA_FOLDER_PARAMETER,
  buildSemanticModel,
  sanitizeName,
  escapeDaxString,
  toNumericValue,
};
