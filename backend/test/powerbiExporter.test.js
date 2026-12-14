const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');

const { CUSTOM_VISUAL_GUID, VISUAL_MAPPINGS, resolvePowerBiVisual } = require('../services/powerbi/visualRegistry');
const { buildSemanticModel, escapeDaxString, toNumericValue } = require('../services/powerbi/tmdlBuilder');
const { buildPowerBiProject, exportPowerBiProjectBuffer, getStandalonePbiviz, previewPowerBiPipeline } = require('../services/powerbi/pbipPackager');
const { parseDateLike, profileDashboardTables } = require('../services/powerbi/dataProfiler');
const { buildDimCalendar, detectRelationships, buildRelationshipsTmdl } = require('../services/powerbi/relationshipDetector');
const { validateAiMeasure } = require('../services/powerbi/aiPipelineEnhancer');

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
  });
});
