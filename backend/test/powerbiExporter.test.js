const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');

const { CUSTOM_VISUAL_GUID, VISUAL_MAPPINGS, resolvePowerBiVisual } = require('../services/powerbi/visualRegistry');
const { buildSemanticModel, escapeDaxString, toNumericValue } = require('../services/powerbi/tmdlBuilder');
const { buildPowerBiProject, exportPowerBiProjectBuffer, getStandalonePbiviz, previewPowerBiPipeline } = require('../services/powerbi/pbipPackager');
const { parseDateLike, profileDashboardTables, applyCustomCleaningRules } = require('../services/powerbi/dataProfiler');
const { buildDimCalendar, detectRelationships, buildRelationshipsTmdl } = require('../services/powerbi/relationshipDetector');
const { validateAiMeasure, validateCleaningRules } = require('../services/powerbi/aiPipelineEnhancer');
const { formatDaxCell } = require('../services/powerbi/tmdlBuilderHelpers');

const SAMPLE_DASHBOARD = {
  title: 'Q4 "Global" Revenue & Ops Review',
  document_type: 'Financial Report',
  summary: 'Quarterly performance across NA, EMEA, and APAC regions.',
  kpis: [
    { label: 'Total Revenue', value: '$1.25M', unit: '$', trend: 'up' },
    { label: 'Operating Margin', value: '24.5%', unit: '%', trend: 'up' },
    { label: 'Status', value: 'Healthy', unit: '', trend: 'neutral' },
  ],
  charts: [
    {
      title: 'Revenue by Month',
      type: 'bar',
      data: [
        { label: 'Jan', value: 120000 },
        { label: 'Feb', value: 145000 },
        { label: 'Jan', value: 98000 },
      ],
    },
    {
      title: 'Regional Share',
      type: 'waffle',
      data: [
        { label: 'North America', value: 520 },
        { label: 'EMEA', value: 310 },
        { label: 'APAC', value: 170 },
      ],
    },
    {
      title: 'Pipeline Breakdown',
      type: 'treemap',
      data: [
        { label: 'Enterprise', value: 600 },
        { label: 'Mid-Market', value: 250 },
      ],
    },
    {
      title: 'Goal Attainment',
      type: 'gauge',
      data: [{ label: 'Q4 Target', value: 88 }],
    },
    {
      title: 'Deal Velocity',
      type: 'scatter',
      data: [
        { label: 'Cohort A', value: 42 },
        { label: 'Cohort B', value: 76 },
      ],
    },
  ],
  tables: [
    {
      title: 'Regional Summary',
      headers: ['Region', 'Deals', 'Revenue', 'Margin'],
      rows: [
        ['North America', 45, 520000.5, '26.1%'],
        ['EMEA', 31, 310000.0, '22.4%'],
      ],
    },
  ],
};

describe('Power BI Visual Registry', () => {
  it('covers all 42 DocDash chart IDs cleanly', () => {
    const ids = Object.keys(VISUAL_MAPPINGS);
    assert.equal(ids.length, 42);
    for (const id of ids) {
      const hybrid = resolvePowerBiVisual(id, 'hybrid');
      const nativeOnly = resolvePowerBiVisual(id, 'native');
      const customOnly = resolvePowerBiVisual(id, 'custom');
      assert.ok(hybrid.visualType);
      assert.equal(nativeOnly.useCustom, false);
      assert.equal(customOnly.useCustom, true);
      assert.equal(customOnly.visualType, CUSTOM_VISUAL_GUID);
    }
  });
});

describe('Power BI TMDL Semantic Model Builder', () => {
  it('parses numbers with suffixes and escapes DAX string literals', () => {
    assert.equal(toNumericValue('$1.25M'), 1250000);
    assert.equal(toNumericValue('42.5K'), 42500);
    assert.equal(escapeDaxString('Q4 "Global"\nReport'), 'Q4 ""Global"" Report');
  });

  it('builds TMDL tables, deduplicates sort keys, and emits typed DATATABLE partitions', () => {
    const { files, modelMeta } = buildSemanticModel(SAMPLE_DASHBOARD);
    assert.ok(files['definition/database.tmdl'].includes('compatibilityLevel: 1606'));
    assert.ok(files['definition/model.tmdl'].includes('ref cultureInfo en-US'));
    assert.ok(modelMeta.tableNames.includes('KPI_Metrics'));

    const kpiTmdl = files['definition/tables/KPI_Metrics.tmdl'];
    assert.ok(kpiTmdl.includes('measure KPI_1 = CALCULATE(MAX(\'KPI_Metrics\'[NumericValue])'));
    assert.ok(kpiTmdl.includes('1250000'));
    assert.ok(kpiTmdl.includes('MEASURE KPI_3') === false);

    // Duplicate 'Jan' label in Chart 1 must be deduplicated for valid sortByColumn
    const revChartName = modelMeta.chartMeta[0].tableName;
    const revTmdl = files[`definition/tables/${revChartName}.tmdl`];
    assert.ok(revTmdl.includes('"Jan (3)"'));
    assert.ok(revTmdl.includes('sortByColumn: RowOrder'));

    // Table column type inference: Deals=INTEGER, Revenue=DOUBLE, Region/Margin=STRING
    const dataTableName = modelMeta.tableMeta[0].tableName;
    const dataTmdl = files[`definition/tables/${dataTableName}.tmdl`];
    assert.ok(dataTmdl.includes('"Deals", INTEGER'));
    assert.ok(dataTmdl.includes('"Revenue", DOUBLE'));
    assert.ok(dataTmdl.includes('"Region", STRING'));
  });
});

describe('Power BI PBIP & PBIVIZ Packager', () => {
  it('generates valid multi-page PBIR + CustomVisual structure in hybrid mode', () => {
    const built = buildPowerBiProject({
      dashboard: SAMPLE_DASHBOARD,
      mode: 'hybrid',
      chartTypes: { 1: 'sankey' }, // override chart index 1 from waffle to sankey
    });

    assert.equal(built.reportSummary.usesCustomVisual, true);
    assert.equal(built.reportSummary.pagesCount, 3); // Overview + Visuals 2 + Data Tables

    const paths = Object.keys(built.projectFiles);
    const reportJsonPath = paths.find((p) => p.endsWith('/definition/report.json'));
    const reportJson = JSON.parse(built.projectFiles[reportJsonPath]);
    assert.equal(reportJson.resourcePackages.length, 2);
    assert.equal(reportJson.resourcePackages[1].type, 'CustomVisual');

    // Verify custom visual JSON and bounds across all visuals
    const visualPaths = paths.filter((p) => p.endsWith('/visual.json'));
    assert.ok(visualPaths.length >= 10);

    let sawTreemap = false;
    let sawGauge = false;
    let sawScatter = false;
    let sawSankeyCustom = false;

    for (const vp of visualPaths) {
      const vj = JSON.parse(built.projectFiles[vp]);
      assert.ok(vj.position.x >= 0 && vj.position.x + vj.position.width <= 1280);
      assert.ok(vj.position.y >= 0 && vj.position.y + vj.position.height <= 720);

      const vt = vj.visual.visualType;
      const qs = vj.visual.query?.queryState || {};
      if (vt === 'treemap') {
        sawTreemap = true;
        assert.ok(qs.Group && qs.Values);
      } else if (vt === 'gauge') {
        sawGauge = true;
        assert.ok(qs.Y);
      } else if (vt === 'scatterChart') {
        sawScatter = true;
        assert.ok(qs.Category && qs.X && qs.Y);
      } else if (vt === CUSTOM_VISUAL_GUID) {
        sawSankeyCustom = true;
        assert.ok(qs.category && qs.measure);
        assert.equal(vj.visual.objects.chartConfig[0].properties.chartType.expr.Literal.Value, "'sankey'");
      }
    }

    assert.ok(sawTreemap && sawGauge && sawScatter && sawSankeyCustom);
  });

  it('generates native-only PBIP zip and standalone .pbiviz bundle', async () => {
    const nativeExport = await exportPowerBiProjectBuffer({ dashboard: SAMPLE_DASHBOARD, mode: 'native' });
    assert.equal(nativeExport.meta.usesCustomVisual, false);
    const zip = await JSZip.loadAsync(nativeExport.buffer);
    const entries = Object.keys(zip.files);
    assert.ok(entries.some((e) => e.endsWith('.pbip')));
    assert.ok(entries.some((e) => e.endsWith('definition.pbir')));
    assert.ok(entries.some((e) => e.endsWith('definition.pbism')));
    assert.ok(!entries.some((e) => e.includes('CustomVisuals/')));

    const pbiviz = getStandalonePbiviz();
    const pvZip = await JSZip.loadAsync(pbiviz.buffer);
    assert.ok(pvZip.files['package.json']);
    assert.ok(pvZip.files[`resources/${CUSTOM_VISUAL_GUID}.pbiviz.json`]);
  });
});

describe('Power BI End-to-End Pipeline (Profiling, Relationships, DAX)', () => {
  const MULTI_TABLE_DASHBOARD = {
    title: 'Enterprise Sales Pipeline',
    kpis: [{ label: 'Revenue', value: '$450K', unit: '$', trend: 'up' }],
    charts: [],
    tables: [
      {
        title: 'Sales Orders',
        headers: ['OrderDate', 'Region', 'Actual', 'Target'],
        rows: [
          ['Jan 2025', 'North America ', '$120,000', '$100,000'],
          ['Feb 2025', 'EMEA', '$95,000', '$100,000'],
          ['Feb 2025', 'EMEA', '$95,000', '$100,000'], // duplicate row
          ['Mar 2025', 'APAC', '$80,000', '$75,000'],
        ],
      },
      {
        title: 'Region Targets',
        headers: ['Region', 'Owner'],
        rows: [
          ['North America', 'Alice'],
          ['EMEA', 'Bob'],
          ['APAC', 'Charlie'],
        ],
      },
    ],
  };

  it('cleans currency/dates, removes duplicates, and builds Dim_Calendar + relationships.tmdl', async () => {
    assert.equal(parseDateLike('Jan 2025'), '2025-01-01');
    assert.equal(parseDateLike('Q2 2025'), '2025-04-01');
    assert.equal(parseDateLike('2024-02-29'), '2024-02-29');
    assert.equal(parseDateLike('2024-02-31'), null);
    assert.equal(parseDateLike('2023-02-29'), null);
    assert.equal(parseDateLike('31-Feb-2024'), null);
    assert.equal(parseDateLike('02/29/2024'), '2024-02-29');
    assert.equal(parseDateLike('02/29/2023'), null);

    const { profiledTables, summary } = profileDashboardTables(MULTI_TABLE_DASHBOARD);
    assert.equal(summary.totalDuplicatesRemoved, 1);
    assert.equal(profiledTables[0].rowCount, 3);
    assert.equal(profiledTables[0].columns[0].daxType, 'DATETIME');
    assert.equal(profiledTables[0].columns[2].daxType, 'INTEGER');

    const cal = buildDimCalendar(profiledTables);
    assert.ok(cal && cal.tableName === 'Dim_Calendar');
    const rels = detectRelationships(profiledTables, cal);
    assert.ok(rels.some((r) => r.toTable === 'Dim_Calendar'));
    assert.ok(rels.some((r) => r.fromTable === 'Sales_Orders' && r.toTable === 'Region_Targets' && r.toColumn === 'Region'));

    const relTmdl = buildRelationshipsTmdl(rels);
    assert.ok(relTmdl.includes('fromColumn:') && relTmdl.includes('toColumn:'));
    assert.ok(relTmdl.includes('crossFilteringBehavior: bothDirections'));

    const preview = await previewPowerBiPipeline({ dashboard: MULTI_TABLE_DASHBOARD, useAI: false });
    assert.ok(preview.measures.some((m) => m.name.startsWith('YTD_T1_')));
    assert.ok(preview.measures.some((m) => m.name.startsWith('Variance_T1')));
    assert.ok(preview.tables[0].powerQueryM.includes('Table.TransformColumnTypes'));

    const built = buildPowerBiProject({ dashboard: MULTI_TABLE_DASHBOARD, mode: 'native' });
    const paths = Object.keys(built.projectFiles);
    assert.ok(paths.some((p) => p.endsWith('definition/relationships.tmdl')));
    assert.ok(paths.some((p) => p.endsWith('definition/tables/Dim_Calendar.tmdl')));
  });

  it('validates AI-proposed DAX measures against actual model schema', () => {
    const map = new Map([['Data_1_Sales', new Set(['Actual', 'Target'])]]);
    assert.equal(validateAiMeasure({
      name: 'BeatRate',
      tableName: 'Data_1_Sales',
      expression: "DIVIDE(SUM('Data_1_Sales'[Actual]), SUM('Data_1_Sales'[Target]), 0)",
    }, map), true);
    assert.equal(validateAiMeasure({
      name: 'Hallucinated',
      tableName: 'Data_1_Sales',
      expression: "SUM('Data_1_Sales'[NonExistentCol])",
    }, map), false);
    assert.equal(validateAiMeasure({
      name: 'SelfCycle',
      tableName: 'Data_1_Sales',
      expression: "SUM('Data_1_Sales'[Actual]) + [SelfCycle]",
    }, map), false);
    assert.equal(validateAiMeasure({
      name: 'UnbalancedParens',
      tableName: 'Data_1_Sales',
      expression: "SUM('Data_1_Sales'[Actual]",
    }, map), false);
    assert.equal(validateAiMeasure({
      name: 'MultilineInjection',
      tableName: 'Data_1_Sales',
      expression: "SUM('Data_1_Sales'[Actual])\n// hacked",
    }, map), false);
  });
});

describe('Power BI Adversarial Scale, Format & Graph Stress Tests', () => {
  it('handles accounting negatives, scientific notation, phone numbers, zero-padded IDs, and nulls without silent coercion bugs', () => {
    assert.equal(toNumericValue('($1,250.50)'), -1250.5);
    assert.equal(toNumericValue('(45.2K)'), -45200);
    assert.equal(toNumericValue('USD 1,200.75'), 1200.75);
    assert.equal(toNumericValue('1.5e4'), 15000);
    assert.equal(toNumericValue('123-456-7890'), null);
    assert.equal(formatDaxCell('', 'INTEGER'), 'BLANK()');
    assert.equal(formatDaxCell('', 'DATETIME'), 'BLANK()');
    assert.equal(formatDaxCell(null, 'DOUBLE'), 'BLANK()');

    assert.equal(parseDateLike('2025-12-31T10:30:00Z'), '2025-12-31');
    assert.equal(parseDateLike('14-Mar-2025'), '2025-03-14');

    const nastyDashboard = {
      title: 'Edge Formats Check',
      kpis: [{ label: 'Rev', value: '$1,500', unit: '' }],
      charts: [],
      tables: [
        {
          title: 'Mixed Messy Records',
          headers: ['ZipCode', 'OrderDate', 'Phone', 'Revenue', 'Meta', '売上'],
          rows: [
            ['00412', '14-Mar-2025', '123-456-7890', '($1,250.50)', { a: 1 }, 'X'],
            ['00991', 'N/A', '987-654-3210', '', ['k1', 'k2']], // intentionally shorter ragged row
          ],
        },
      ],
    };

    const { profiledTables } = profileDashboardTables(nastyDashboard);
    const tbl = profiledTables[0];
    assert.equal(tbl.columns[0].daxType, 'STRING'); // ZipCode "00412" kept as string
    assert.equal(tbl.columns[1].daxType, 'DATETIME'); // "14-Mar-2025" parsed; "N/A" normalized
    assert.equal(tbl.columns[2].daxType, 'STRING'); // Phone preserved
    assert.equal(tbl.columns[3].daxType, 'DOUBLE'); // "($1,250.50)" -> -1250.5
    assert.equal(tbl.rows[0][4], '{"a":1}'); // No "[object Object]"
    assert.equal(tbl.rows[1][4], 'k1, k2');
    assert.match(tbl.columns[5].colName, /^Col_/); // Pure non-Latin header gets safe fallback
  });

  it('prevents ambiguous filter cycles, avoids Dim_Calendar collisions, and paginates multi-page overflow at scale', () => {
    const bigRows = Array.from({ length: 3000 }, (_, i) => [
      `2025-${String((i % 12) + 1).padStart(2, '0')}-01`,
      i < 4 ? ['NA', 'EMEA', 'APAC', 'LATAM'][i] : `Reg_${i}`,
      i * 10,
    ]);

    const scaleDashboard = {
      title: 'Scale & Pagination Torture Test',
      kpis: Array.from({ length: 10 }, (_, i) => ({ label: `Metric ${i + 1}`, value: `$${i + 1}0K`, trend: 'up' })),
      charts: Array.from({ length: 7 }, (_, i) => ({
        title: `Chart ${i + 1}`,
        type: i % 2 === 0 ? 'waffle' : 'bar',
        data: [{ label: 'A', value: 10 }, { label: 'B', value: 20 }],
      })),
      tables: [
        { title: 'BigFact', headers: ['OrderDate', 'Region', 'Amount'], rows: bigRows },
        { title: 'RegionDim', headers: ['OrderDate', 'Region', 'Owner'], rows: [['2025-01-01', 'NA', 'A'], ['2025-02-01', 'EMEA', 'B'], ['2025-03-01', 'APAC', 'C']] },
        { title: 'Dim Calendar', headers: ['Note'], rows: [['Must not overwrite Dim_Calendar']] },
        { title: 'Tbl 4', headers: ['K', 'V'], rows: [['a', 1]] },
        { title: 'Tbl 5', headers: ['K', 'V'], rows: [['b', 2]] },
        { title: 'Tbl 6', headers: ['K', 'V'], rows: [['c', 3]] },
      ],
    };

    const t0 = Date.now();
    const built = buildPowerBiProject({ dashboard: scaleDashboard, mode: 'hybrid' });
    const elapsedMs = Date.now() - t0;

    assert.ok(elapsedMs < 3000, `Expected fast build at 3k rows, took ${elapsedMs}ms`);
    // Dim Calendar collision safely renamed to Dim_Calendar_2 while system Dim_Calendar exists
    assert.ok(built.modelMeta.tableNames.includes('Dim_Calendar'));
    assert.ok(built.modelMeta.tableNames.includes('Dim_Calendar_2'));

    const bigFact = built.modelMeta.tableMeta.find((table) => table.title === 'BigFact');
    assert.equal(bigFact.rowCount, bigRows.length);
    const bigFactTmdl = built.projectFiles[
      Object.keys(built.projectFiles).find((p) => p.endsWith(`/definition/tables/${bigFact.tableName}.tmdl`))
    ];
    assert.ok(bigFactTmdl.includes('"Reg_2999"'));
    assert.ok(bigFactTmdl.includes('29990'));

    const longCalendar = buildDimCalendar([
      {
        columns: [{ isDate: true }],
        rows: [['1970-01-15'], ['2080-12-15']],
      },
    ]);
    assert.ok(longCalendar.rows.some(([date]) => date === '2080-12-01'));

    const observedDates = Array.from({ length: 1601 }, (_, i) => [
      new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
    ]);
    const fullCalendar = buildDimCalendar([
      {
        columns: [{ isDate: true }],
        rows: observedDates,
      },
    ]);
    assert.ok(fullCalendar.rows.some(([date]) => date === observedDates[observedDates.length - 1][0]));

    // Secondary edge between tables already bridged via Dim_Calendar must be marked isActive: false
    const inactiveRels = built.modelMeta.relationships.filter((r) => r.isActive === false);
    assert.ok(inactiveRels.length >= 1);
    const relTmdl = built.projectFiles[Object.keys(built.projectFiles).find((p) => p.endsWith('relationships.tmdl'))];
    assert.ok(relTmdl.includes('isActive: false'));

    // Verify full pagination: Overview + Visuals 2 + Additional KPIs + Data Tables + Data Tables 2 = 5 pages
    assert.equal(built.reportSummary.pagesCount, 5);
    const pagesJsonPath = Object.keys(built.projectFiles).find((p) => p.endsWith('definition/pages/pages.json'));
    const pagesMeta = JSON.parse(built.projectFiles[pagesJsonPath]);
    assert.equal(pagesMeta.pageOrder.length, 5);

    // Every single visual across all 5 pages must remain strictly within 1280x720 bounds
    const visualPaths = Object.keys(built.projectFiles).filter((p) => p.endsWith('/visual.json'));
    for (const vp of visualPaths) {
      const vj = JSON.parse(built.projectFiles[vp]);
      assert.ok(vj.position.x >= 0 && vj.position.x + vj.position.width <= 1280, `Horizontal out-of-bounds in ${vp}`);
      assert.ok(vj.position.y >= 0 && vj.position.y + vj.position.height <= 720, `Vertical out-of-bounds in ${vp}`);
    }
  });
});

describe('Power BI User Customization & Custom Cleaning Engine', () => {
  it('validates custom cleaning rules strictly against known schema and safe operators', () => {
    const schemaMap = new Map([
      ['Sales_Data', new Set(['OrderDate', 'Region', 'Revenue', 'Status'])],
    ]);

    const validated = validateCleaningRules(
      {
        renameColumns: [
          { tableName: 'Sales_Data', fromColumn: 'Revenue', toColumn: 'Net_Revenue' },
          { tableName: 'Unknown_Table', fromColumn: 'Revenue', toColumn: 'Bad' },
          { tableName: 'Sales_Data', fromColumn: 'Revenue', toColumn: '   ' },
        ],
        fillNulls: [
          { tableName: 'Sales_Data', column: 'Region', value: 'Unassigned' },
          { tableName: 'Sales_Data', column: 'GhostCol', value: 'X' },
        ],
        filterRows: [
          { tableName: 'Sales_Data', column: 'Status', operator: 'not_equals', value: 'Cancelled' },
          { tableName: 'Sales_Data', column: 'Status', operator: 'eval_js', value: '1=1' },
        ],
        roundDecimals: [
          { tableName: 'Sales_Data', column: 'Revenue', decimals: 99 },
        ],
      },
      schemaMap
    );

    assert.equal(validated.renameColumns.length, 1);
    assert.equal(validated.renameColumns[0].toColumn, 'Net_Revenue');
    assert.equal(validated.fillNulls.length, 1);
    assert.equal(validated.fillNulls[0].value, 'Unassigned');
    assert.equal(validated.filterRows.length, 1);
    assert.equal(validated.filterRows[0].operator, 'not_equals');
    assert.equal(validated.roundDecimals.length, 1);
    assert.equal(validated.roundDecimals[0].decimals, 6);
  });

  it('applies custom fillNulls, roundDecimals, filterRows, and renameColumns cleanly into PBIP TMDL', () => {
    const dash = {
      title: 'Custom Transform Test',
      kpis: [{ label: 'Total', value: '$100', trend: 'up' }],
      charts: [],
      tables: [
        {
          title: 'Sales Data',
          headers: ['OrderDate', 'Region', 'Revenue', 'Status'],
          rows: [
            ['2025-01-15', null, 123.4567, 'Completed'],
            ['2025-02-10', 'EMEA', 456.7891, 'Cancelled'],
            ['2025-03-05', 'APAC', 789.1234, 'Completed'],
          ],
        },
      ],
    };

    const customCleaningRules = {
      fillNulls: [{ tableName: 'Sales_Data', column: 'Region', value: 'Unknown' }],
      roundDecimals: [{ tableName: 'Sales_Data', column: 'Revenue', decimals: 2 }],
      filterRows: [{ tableName: 'Sales_Data', column: 'Status', operator: 'not_equals', value: 'Cancelled' }],
      renameColumns: [{ tableName: 'Sales_Data', fromColumn: 'Revenue', toColumn: 'Net_Revenue' }],
    };

    const { profiledTables: profiled } = profileDashboardTables(dash, {}, customCleaningRules);
    assert.equal(profiled.length, 1);
    assert.equal(applyCustomCleaningRules(profiled, {}), profiled);
    const tbl = profiled[0];
    assert.equal(tbl.rowCount, 2);
    const revCol = tbl.columns.find((c) => c.colName === 'Net_Revenue');
    const regCol = tbl.columns.find((c) => c.colName === 'Region');
    assert.ok(revCol);
    assert.equal(regCol.nullCount, 0);
    assert.equal(tbl.rows[0][1], 'Unknown');
    assert.equal(tbl.rows[0][2], 123.46);
    assert.ok(tbl.cleaningLog.some((msg) => msg.includes('Custom rule:')));

    const built = buildPowerBiProject({
      dashboard: dash,
      mode: 'hybrid',
      pipelineConfig: { customCleaningRules, generateCalendar: true },
    });
    const salesTmdlKey = Object.keys(built.projectFiles).find((p) => p.endsWith('tables/Sales_Data.tmdl'));
    const salesTmdl = built.projectFiles[salesTmdlKey];
    assert.ok(salesTmdl.includes('column Net_Revenue'));
    assert.ok(salesTmdl.includes('123.46'));
    assert.ok(!salesTmdl.includes('Cancelled'));
    assert.ok(!/partition Sales_Data = calculated[\s\S]*\r?\n\s*ROW\(/.test(salesTmdl));
  });

  it('retains customCleaningRules in previewPowerBiPipeline alongside automated Dim_Calendar and DAX', async () => {
    const customCleaningRules = {
      renameColumns: [{ tableName: 'Monthly_Sales', fromColumn: 'Profit', toColumn: 'Net_Profit' }],
      fillNulls: [],
      filterRows: [{ tableName: 'Monthly_Sales', column: 'Region', operator: 'not_equals', value: 'Test' }],
      roundDecimals: [],
    };
    const dash = {
      title: 'Pipeline Preview Retention Test',
      kpis: [{ label: 'Rev', value: '$500', trend: 'up' }],
      charts: [],
      tables: [
        {
          title: 'Monthly Sales',
          headers: ['OrderDate', 'Region', 'Revenue', 'Profit'],
          rows: [
            ['2025-01-01', 'NA', 1000, 200],
            ['2025-02-01', 'Test', 50, 5],
            ['2025-03-01', 'EMEA', 1500, 350],
          ],
        },
      ],
    };

    const preview = await previewPowerBiPipeline({
      dashboard: dash,
      pipelineConfig: { customCleaningRules, generateCalendar: true },
      useAI: false,
      aiStage: 'clean',
    });

    assert.equal(preview.tables[0].rowCount, 2);
    assert.ok(preview.tables[0].columns.some((c) => c.colName === 'Net_Profit'));
    assert.ok(preview.dimCalendar && preview.dimCalendar.rowCount > 0);
    assert.ok(preview.measures.length > 0);
    assert.deepEqual(preview.resolvedPipelineConfig.customCleaningRules, customCleaningRules);
  });
});
