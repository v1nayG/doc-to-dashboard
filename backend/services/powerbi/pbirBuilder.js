const crypto = require('crypto');
const { CUSTOM_VISUAL_GUID, resolvePowerBiVisual } = require('./visualRegistry');

const SCHEMAS = {
  pbip: 'https://developer.microsoft.com/json-schemas/fabric/pbip/pbipProperties/1.0.0/schema.json',
  platform: 'https://developer.microsoft.com/json-schemas/fabric/gitIntegration/platformProperties/2.0.0/schema.json',
  pbir: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definitionProperties/2.0.0/schema.json',
  version: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/versionMetadata/1.0.0/schema.json',
  report: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/report/3.1.0/schema.json',
  pages: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/pagesMetadata/1.0.0/schema.json',
  page: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/page/2.0.0/schema.json',
  visual: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.5.0/schema.json',
};

const DOCDASH_BASE_THEME = {
  name: 'DocDashBase',
  dataColors: [
    '#2563EB',
    '#10B981',
    '#F59E0B',
    '#06B6D4',
    '#EF4444',
    '#8B5CF6',
    '#14B8A6',
    '#F97316',
  ],
  background: '#F8FAFC',
  foreground: '#0F172A',
  tableAccent: '#2563EB',
  good: '#10B981',
  neutral: '#F59E0B',
  bad: '#EF4444',
  visualStyles: {
    '*': {
      '*': {
        background: [{ color: { solid: { color: '#FFFFFF' } }, transparency: 0 }],
        border: [{ show: true, color: { solid: { color: '#E2E8F0' } }, radius: 8 }],
      },
    },
    page: {
      '*': {
        background: [{ color: { solid: { color: '#F1F5F9' } }, transparency: 0 }],
      },
    },
  },
};

function makeHexId(seed) {
  return crypto.createHash('sha1').update(String(seed)).digest('hex').slice(0, 20);
}

function lit(val) {
  if (typeof val === 'boolean') return { expr: { Literal: { Value: val ? 'true' : 'false' } } };
  if (typeof val === 'number') {
    const numStr = Number.isInteger(val) ? `${val}L` : `${val}D`;
    return { expr: { Literal: { Value: numStr } } };
  }
  return { expr: { Literal: { Value: `'${String(val).replace(/'/g, "''")}'` } } };
}

function solidColor(hex) {
  return { solid: { color: lit(hex) } };
}

function colField(entity, property) {
  return {
    field: {
      Column: {
        Expression: { SourceRef: { Entity: entity } },
        Property: property,
      },
    },
    queryRef: `${entity}.${property}`,
    nativeQueryRef: property,
  };
}

function measureField(entity, property) {
  return {
    field: {
      Measure: {
        Expression: { SourceRef: { Entity: entity } },
        Property: property,
      },
    },
    queryRef: `${entity}.${property}`,
    nativeQueryRef: property,
  };
}

function containerChrome(titleText, showTitle = true) {
  return {
    title: [
      {
        properties: {
          show: lit(showTitle),
          ...(showTitle && titleText ? { text: lit(titleText), fontSize: lit(11), fontColor: solidColor('#0F172A'), bold: lit(true) } : {}),
        },
      },
    ],
    background: [{ properties: { show: lit(true), color: solidColor('#FFFFFF') } }],
    border: [{ properties: { show: lit(true), color: solidColor('#CBD5E1'), radius: lit(8) } }],
  };
}

function buildTextboxVisual({ id, x, y, z, width, height, title, subtitle }) {
  const paragraphs = [
    {
      textRuns: [
        {
          value: title,
          textStyle: { fontSize: '15pt', fontWeight: 'bold', color: '#0F172A' },
        },
      ],
    },
  ];
  if (subtitle) {
    paragraphs.push({
      textRuns: [
        {
          value: subtitle,
          textStyle: { fontSize: '9.5pt', color: '#475569' },
        },
      ],
    });
  }
  return {
    $schema: SCHEMAS.visual,
    name: id,
    position: { x, y, z, width, height, tabOrder: z },
    visual: {
      visualType: 'textbox',
      objects: {
        general: [{ properties: { paragraphs } }],
      },
      visualContainerObjects: {
        title: [{ properties: { show: lit(false) } }],
        background: [{ properties: { show: lit(true), color: solidColor('#FFFFFF') } }],
        border: [{ properties: { show: lit(true), color: solidColor('#CBD5E1'), radius: lit(8) } }],
      },
      drillFilterOtherVisuals: true,
    },
  };
}

function buildKpiCardVisual({ id, x, y, z, width, height, kpi }) {
  return {
    $schema: SCHEMAS.visual,
    name: id,
    position: { x, y, z, width, height, tabOrder: z },
    visual: {
      visualType: 'card',
      query: {
        queryState: {
          Values: {
            projections: [measureField(kpi.tableName, kpi.measureName)],
          },
        },
      },
      objects: {
        categoryLabels: [{ properties: { show: lit(false) } }],
        labels: [{ properties: { fontSize: lit(20), color: solidColor('#0F172A') } }],
      },
      visualContainerObjects: containerChrome(kpi.label, true),
      drillFilterOtherVisuals: true,
    },
  };
}

function buildChartVisual({ id, x, y, z, width, height, chartMeta, resolvedVisual, accentHex }) {
  const { tableName, categoryCol, rowOrderCol, measureName, targetMeasureName, title } = chartMeta;

  if (resolvedVisual.useCustom) {
    const queryState = {
      category: { projections: [{ ...colField(tableName, categoryCol), active: true }] },
      measure: { projections: [measureField(tableName, measureName)] },
    };
    if (targetMeasureName) {
      queryState.target = { projections: [measureField(tableName, targetMeasureName)] };
    }
    return {
      $schema: SCHEMAS.visual,
      name: id,
      position: { x, y, z, width, height, tabOrder: z },
      visual: {
        visualType: CUSTOM_VISUAL_GUID,
        query: { queryState },
        objects: {
          chartConfig: [
            {
              properties: {
                chartType: lit(resolvedVisual.docdashType),
                accentColor: solidColor(accentHex),
                showValues: lit(true),
                anchorZero: lit(true),
              },
            },
          ],
        },
        visualContainerObjects: containerChrome(title, true),
        drillFilterOtherVisuals: true,
      },
    };
  }

  const vt = resolvedVisual.visualType;
  let queryState;
  if (vt === 'treemap') {
    queryState = {
      Group: { projections: [{ ...colField(tableName, categoryCol), active: true }] },
      Values: { projections: [measureField(tableName, measureName)] },
    };
  } else if (vt === 'gauge') {
    queryState = {
      Y: { projections: [measureField(tableName, measureName)] },
    };
  } else if (vt === 'scatterChart') {
    queryState = {
      Category: { projections: [{ ...colField(tableName, categoryCol), active: true }] },
      X: {
        projections: [
          {
            field: {
              Aggregation: {
                Expression: colField(tableName, rowOrderCol).field,
                Function: 0,
              },
            },
            queryRef: `Sum(${tableName}.${rowOrderCol})`,
            nativeQueryRef: `Order`,
          },
        ],
      },
      Y: { projections: [measureField(tableName, measureName)] },
    };
  } else if (vt === 'multiRowCard') {
    queryState = {
      Values: {
        projections: [colField(tableName, categoryCol), measureField(tableName, measureName)],
      },
    };
  } else if (vt === 'tableEx') {
    queryState = {
      Values: {
        projections: [colField(tableName, categoryCol), measureField(tableName, measureName)],
      },
    };
  } else {
    // Standard categorical + Y visuals: clusteredColumnChart, clusteredBarChart, lineChart, areaChart, pieChart, donutChart, funnel, waterfallChart, ribbonChart
    queryState = {
      Category: { projections: [{ ...colField(tableName, categoryCol), active: true }] },
      Y: { projections: [measureField(tableName, measureName)] },
    };
  }

  return {
    $schema: SCHEMAS.visual,
    name: id,
    position: { x, y, z, width, height, tabOrder: z },
    visual: {
      visualType: vt,
      query: { queryState },
      visualContainerObjects: containerChrome(title, true),
      drillFilterOtherVisuals: true,
    },
  };
}

function buildDataTableVisual({ id, x, y, z, width, height, tableMeta }) {
  const projections = tableMeta.columns.slice(0, 12).map((c) => colField(tableMeta.tableName, c.colName));
  return {
    $schema: SCHEMAS.visual,
    name: id,
    position: { x, y, z, width, height, tabOrder: z },
    visual: {
      visualType: 'tableEx',
      query: {
        queryState: {
          Values: { projections },
        },
      },
      visualContainerObjects: containerChrome(tableMeta.title, true),
      drillFilterOtherVisuals: true,
    },
  };
}

/**
 * Generates all PBIR Report files and root .pbip manifest.
 * @param {object} opts
 * @param {string} opts.projectSlug
 * @param {object} opts.dashboard
 * @param {object} opts.modelMeta
 * @param {'hybrid'|'native'|'custom'} opts.mode
 * @param {Record<number, string>} opts.chartTypes - Optional user chart type overrides by index
 * @param {object|null} opts.customVisualAsset - Optional { packageJson, pbivizJson }
 */
function buildPbirReport({ projectSlug, dashboard, modelMeta, mode = 'hybrid', chartTypes = {}, customVisualAsset = null }) {
  const files = {};
  const pages = [];
  const palette = DOCDASH_BASE_THEME.dataColors;
  const chartMeta = modelMeta.chartMeta || [];
  const kpiMeta = modelMeta.kpiMeta || [];
  const tableMeta = modelMeta.tableMeta || [];

  let anyCustomVisualUsed = false;
  const resolvedCharts = chartMeta.map((cm) => {
    const requestedType = chartTypes[cm.index] || chartTypes[String(cm.index)] || cm.originalType || 'bar';
    const resolved = resolvePowerBiVisual(requestedType, customVisualAsset ? mode : 'native');
    if (resolved.useCustom) anyCustomVisualUsed = true;
    return { cm, resolved };
  });

  // Page 1: Executive Overview (Banner + up to 6 KPIs + first 4 charts)
  const page1Id = makeHexId(`${projectSlug}-page-overview`);
  const page1Visuals = [];
  let zOrder = 1;

  const summaryText = dashboard?.summary ? String(dashboard.summary).slice(0, 260) : 'Generated by DocDash AI';
  page1Visuals.push(
    buildTextboxVisual({
      id: makeHexId(`${page1Id}-header`),
      x: 16,
      y: 12,
      z: zOrder++,
      width: 1248,
      height: 74,
      title: modelMeta.title,
      subtitle: summaryText,
    })
  );

  const overviewKpis = kpiMeta.slice(0, 6);
  let nextY = 98;
  if (overviewKpis.length > 0) {
    const gap = 12;
    const totalW = 1248;
    const cardW = Math.floor((totalW - gap * (overviewKpis.length - 1)) / overviewKpis.length);
    overviewKpis.forEach((kpi, kIdx) => {
      page1Visuals.push(
        buildKpiCardVisual({
          id: makeHexId(`${page1Id}-kpi-${kIdx}`),
          x: 16 + kIdx * (cardW + gap),
          y: nextY,
          z: zOrder++,
          width: cardW,
          height: 92,
          kpi,
        })
      );
    });
    nextY += 104;
  }

  const page1Charts = resolvedCharts.slice(0, 4);
  if (page1Charts.length > 0) {
    const cols = page1Charts.length === 1 ? 1 : 2;
    const rows = Math.ceil(page1Charts.length / cols);
    const availH = Math.max(220, 704 - nextY);
    const chartH = Math.floor((availH - (rows - 1) * 12) / rows);
    const chartW = cols === 1 ? 1248 : 618;

    page1Charts.forEach(({ cm, resolved }, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      page1Visuals.push(
        buildChartVisual({
          id: makeHexId(`${page1Id}-chart-${cm.index}`),
          x: 16 + col * (chartW + 12),
          y: nextY + row * (chartH + 12),
          z: zOrder++,
          width: chartW,
          height: chartH,
          chartMeta: cm,
          resolvedVisual: resolved,
          accentHex: palette[cm.index % palette.length],
        })
      );
    });
  } else if (tableMeta.length > 0) {
    // If document only had tables and KPIs, show first table directly on Overview
    page1Visuals.push(
      buildDataTableVisual({
        id: makeHexId(`${page1Id}-tbl-0`),
        x: 16,
        y: nextY,
        z: zOrder++,
        width: 1248,
        height: Math.max(220, 704 - nextY),
        tableMeta: tableMeta[0],
      })
    );
  }

  pages.push({ id: page1Id, displayName: 'Overview', visuals: page1Visuals });

  // Additional Visual Pages (4 charts per page)
  for (let offset = 4, pageIdx = 2; offset < resolvedCharts.length; offset += 4, pageIdx += 1) {
    const chunk = resolvedCharts.slice(offset, offset + 4);
    const pgId = makeHexId(`${projectSlug}-page-charts-${pageIdx}`);
    const pgVisuals = [];
    const cols = chunk.length === 1 ? 1 : 2;
    const rows = Math.ceil(chunk.length / cols);
    const chartW = cols === 1 ? 1248 : 618;
    const chartH = Math.floor((688 - (rows - 1) * 12) / rows);

    chunk.forEach(({ cm, resolved }, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      pgVisuals.push(
        buildChartVisual({
          id: makeHexId(`${pgId}-chart-${cm.index}`),
          x: 16 + col * (chartW + 12),
          y: 16 + row * (chartH + 12),
          z: idx + 1,
          width: chartW,
          height: chartH,
          chartMeta: cm,
          resolvedVisual: resolved,
          accentHex: palette[cm.index % palette.length],
        })
      );
    });

    pages.push({ id: pgId, displayName: `Visuals ${pageIdx}`, visuals: pgVisuals });
  }

  // Overflow KPIs page (when > 6 KPIs exist in merged multi-doc dashboards)
  if (kpiMeta.length > 6) {
    const extraKpis = kpiMeta.slice(6);
    const kpiPageId = makeHexId(`${projectSlug}-page-kpis`);
    const kpiVisuals = [];
    const cols = Math.min(4, extraKpis.length);
    const rows = Math.ceil(extraKpis.length / cols);
    const cardW = Math.floor((1248 - 12 * (cols - 1)) / cols);
    const cardH = Math.min(160, Math.floor((688 - 12 * (rows - 1)) / rows));
    extraKpis.forEach((kpi, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      kpiVisuals.push(
        buildKpiCardVisual({
          id: makeHexId(`${kpiPageId}-kpi-${idx}`),
          x: 16 + col * (cardW + 12),
          y: 16 + row * (cardH + 12),
          z: idx + 1,
          width: cardW,
          height: cardH,
          kpi,
        })
      );
    });
    pages.push({ id: kpiPageId, displayName: 'Additional KPIs', visuals: kpiVisuals });
  }

  // Dedicated Data Tables pages (paginate 4 tables per page so no table is dropped)
  for (let offset = 0, tblPageNum = 1; offset < tableMeta.length; offset += 4, tblPageNum += 1) {
    const tblPageId = makeHexId(`${projectSlug}-page-tables-${tblPageNum}`);
    const tblVisuals = [];
    const perPage = tableMeta.slice(offset, offset + 4);
    const count = perPage.length;
    const tblH = Math.floor((688 - (count - 1) * 12) / count);
    perPage.forEach((tm, idx) => {
      tblVisuals.push(
        buildDataTableVisual({
          id: makeHexId(`${tblPageId}-table-${offset + idx}`),
          x: 16,
          y: 16 + idx * (tblH + 12),
          z: idx + 1,
          width: 1248,
          height: tblH,
          tableMeta: tm,
        })
      );
    });
    pages.push({
      id: tblPageId,
      displayName: tblPageNum === 1 ? 'Data Tables' : `Data Tables ${tblPageNum}`,
      visuals: tblVisuals,
    });
  }

  // Emit Report files
  files['.platform'] = JSON.stringify(
    {
      $schema: SCHEMAS.platform,
      metadata: { type: 'Report', displayName: modelMeta.title },
      config: { version: '2.0', logicalId: crypto.randomUUID() },
    },
    null,
    2
  );

  files['definition.pbir'] = JSON.stringify(
    {
      $schema: SCHEMAS.pbir,
      version: '4.0',
      datasetReference: {
        byPath: { path: `../${projectSlug}.SemanticModel` },
      },
    },
    null,
    2
  );

  files['definition/version.json'] = JSON.stringify(
    {
      $schema: SCHEMAS.version,
      version: '2.0.0',
    },
    null,
    2
  );

  files['StaticResources/SharedResources/BaseThemes/DocDashBase.json'] = JSON.stringify(DOCDASH_BASE_THEME, null, 2);

  const resourcePackages = [
    {
      name: 'SharedResources',
      type: 'SharedResources',
      items: [
        {
          name: 'DocDashBase',
          path: 'BaseThemes/DocDashBase.json',
          type: 'BaseTheme',
        },
      ],
    },
  ];

  if (anyCustomVisualUsed && customVisualAsset) {
    files[`CustomVisuals/${CUSTOM_VISUAL_GUID}/package.json`] = customVisualAsset.packageJson;
    files[`CustomVisuals/${CUSTOM_VISUAL_GUID}/resources/${CUSTOM_VISUAL_GUID}.pbiviz.json`] = customVisualAsset.pbivizJson;
    resourcePackages.push({
      name: CUSTOM_VISUAL_GUID,
      type: 'CustomVisual',
      items: [
        {
          name: `${CUSTOM_VISUAL_GUID}.pbiviz.json`,
          path: `${CUSTOM_VISUAL_GUID}.pbiviz.json`,
          type: 'CustomVisualMetadata',
        },
      ],
    });
  }

  files['definition/report.json'] = JSON.stringify(
    {
      $schema: SCHEMAS.report,
      themeCollection: {
        baseTheme: {
          name: 'DocDashBase',
          reportVersionAtImport: {
            report: '3.1.0',
            page: '2.0.0',
            visual: '2.5.0',
          },
          type: 'SharedResources',
        },
      },
      resourcePackages,
      settings: {
        useStylableVisualContainerHeader: true,
        exportDataMode: 'AllowSummarized',
        defaultDrillFilterOtherVisuals: true,
        allowChangeFilterTypes: true,
        useEnhancedTooltips: true,
      },
    },
    null,
    2
  );

  files['definition/pages/pages.json'] = JSON.stringify(
    {
      $schema: SCHEMAS.pages,
      pageOrder: pages.map((p) => p.id),
      activePageName: pages[0].id,
    },
    null,
    2
  );

  pages.forEach((pg) => {
    files[`definition/pages/${pg.id}/page.json`] = JSON.stringify(
      {
        $schema: SCHEMAS.page,
        name: pg.id,
        displayName: pg.displayName,
        displayOption: 'FitToPage',
        height: 720,
        width: 1280,
      },
      null,
      2
    );

    pg.visuals.forEach((v) => {
      files[`definition/pages/${pg.id}/visuals/${v.name}/visual.json`] = JSON.stringify(v, null, 2);
    });
  });

  const pbipManifest = JSON.stringify(
    {
      $schema: SCHEMAS.pbip,
      version: '1.0',
      artifacts: [{ report: { path: `${projectSlug}.Report` } }],
      settings: { enableAutoRecovery: true },
    },
    null,
    2
  );

  return {
    pbipManifest,
    reportFiles: files,
    summary: {
      pagesCount: pages.length,
      visualsCount: pages.reduce((s, p) => s + p.visuals.length, 0),
      usesCustomVisual: anyCustomVisualUsed && Boolean(customVisualAsset),
    },
  };
}

module.exports = {
  buildPbirReport,
  DOCDASH_BASE_THEME,
  SCHEMAS,
};
