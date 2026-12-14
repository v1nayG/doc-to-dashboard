const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { CUSTOM_VISUAL_GUID, CUSTOM_VISUAL_VERSION } = require('./visualRegistry');
const { buildSemanticModel, sanitizeName } = require('./tmdlBuilder');
const { buildPbirReport } = require('./pbirBuilder');
const { profileDashboardTables } = require('./dataProfiler');
const { enhancePipelineWithAI } = require('./aiPipelineEnhancer');

const ASSETS_DIR = path.join(__dirname, 'assets', CUSTOM_VISUAL_GUID);
const VALID_MODES = new Set(['hybrid', 'native', 'custom']);

let cachedCustomVisual = undefined;

function loadCustomVisualAssets() {
  if (cachedCustomVisual !== undefined) return cachedCustomVisual;
  try {
    const pkgPath = path.join(ASSETS_DIR, 'package.json');
    const pbivizJsonPath = path.join(ASSETS_DIR, 'resources', `${CUSTOM_VISUAL_GUID}.pbiviz.json`);
    const pbivizPath = path.join(ASSETS_DIR, `${CUSTOM_VISUAL_GUID}.${CUSTOM_VISUAL_VERSION}.pbiviz`);
    if (fs.existsSync(pkgPath) && fs.existsSync(pbivizJsonPath)) {
      cachedCustomVisual = {
        packageJson: fs.readFileSync(pkgPath, 'utf8'),
        pbivizJson: fs.readFileSync(pbivizJsonPath, 'utf8'),
        pbivizBuffer: fs.existsSync(pbivizPath) ? fs.readFileSync(pbivizPath) : null,
      };
      return cachedCustomVisual;
    }
  } catch (err) {
    console.warn('Could not load Power BI custom visual assets:', err.message);
  }
  cachedCustomVisual = null;
  return cachedCustomVisual;
}

function makeProjectSlug(title) {
  const cleaned = sanitizeName(title, 'DocDash_Report', 36).replace(/[^a-zA-Z0-9_-]+/g, '_');
  return cleaned || 'DocDash_Report';
}

function buildOpenInstructions({ projectSlug, modelMeta, reportSummary, mode }) {
  return [
    `DocDash AI — Power BI Project Export (${projectSlug})`,
    '====================================================',
    '',
    'What is inside this ZIP:',
    `1. ${projectSlug}.pbip                -> Main Power BI Project launcher`,
    `2. ${projectSlug}.SemanticModel/      -> TMDL data model with embedded data tables & DAX measures`,
    `3. ${projectSlug}.Report/             -> PBIR report layout (${reportSummary.pagesCount} page(s), ${reportSummary.visualsCount} visual(s))`,
    reportSummary.usesCustomVisual
      ? `4. ${projectSlug}.Report/CustomVisuals/${CUSTOM_VISUAL_GUID}/ -> Bundled DocDash TypeScript custom visual (.pbiviz)`
      : null,
    '',
    `Export mode: ${mode}`,
    `Tables in Semantic Model: ${modelMeta.tableNames.join(', ')}`,
    '',
    'How to open in Power BI Desktop:',
    '1. Extract the entire ZIP archive to a folder (do NOT double-click inside the compressed preview).',
    `2. Double-click "${projectSlug}.pbip" inside the extracted folder.`,
    '3. In Power BI Desktop: File -> Options and settings -> Options -> Preview features:',
    '   ensure "Power BI Project (.pbip) save option" and "Store reports using enhanced metadata format (PBIR)" are checked (standard in current Power BI Desktop builds).',
    reportSummary.usesCustomVisual
      ? '4. If prompted to enable custom visuals in this report, click "Enable" so DocDash custom charts render.'
      : null,
    '5. Press Ctrl+S inside Power BI Desktop if you want to save a single monolithic .pbix copy.',
    '',
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function mergeCleaningRules(base = {}, incoming = {}) {
  const list = (key) => [
    ...(Array.isArray(base?.[key]) ? base[key] : []),
    ...(Array.isArray(incoming?.[key]) ? incoming[key] : []),
  ];
  return {
    renameColumns: list('renameColumns'),
    fillNulls: list('fillNulls'),
    filterRows: list('filterRows'),
    roundDecimals: list('roundDecimals'),
  };
}

/**
 * Runs Stages 1-3 (with optional AI semantic enrichment and per-stage user prompts)
 * and builds a compact preview payload for Power BI Pipeline Studio.
 */
async function previewPowerBiPipeline({
  dashboard,
  pipelineConfig = {},
  useAI = false,
  aiStage = 'all',
  stagePrompts = {},
}) {
  if (!dashboard || typeof dashboard !== 'object') {
    throw new Error('Dashboard payload is required for Power BI pipeline preview');
  }

  let aiSuggestions = {
    customCleaningRules: null,
    suggestedLinks: [],
    customMeasures: [],
    aiUsed: false,
  };
  if (useAI) {
    const { profiledTables } = profileDashboardTables(
      dashboard,
      pipelineConfig.cleaningOptions || {},
      pipelineConfig.customCleaningRules || null
    );
    aiSuggestions = await enhancePipelineWithAI({
      title: dashboard.title || 'DocDash Report',
      profiledTables,
      charts: dashboard.charts || [],
      aiStage,
      stagePrompts,
    });
  }

  const mergedCleaningRules = mergeCleaningRules(
    pipelineConfig.customCleaningRules,
    aiSuggestions.customCleaningRules
  );

  const mergedConfig = {
    ...pipelineConfig,
    customCleaningRules: mergedCleaningRules,
    aiSuggestedLinks: [
      ...(Array.isArray(pipelineConfig.aiSuggestedLinks) ? pipelineConfig.aiSuggestedLinks : []),
      ...aiSuggestions.suggestedLinks,
    ],
    aiMeasures: [
      ...(Array.isArray(pipelineConfig.aiMeasures) ? pipelineConfig.aiMeasures : []),
      ...aiSuggestions.customMeasures,
    ],
  };

  const { modelMeta } = buildSemanticModel(dashboard, mergedConfig);
  return {
    title: modelMeta.title,
    profilingSummary: modelMeta.profilingSummary,
    dimCalendar: modelMeta.dimCalendar,
    tables: modelMeta.tableMeta.map((t) => ({
      tableName: t.tableName,
      title: t.title,
      rowCount: t.rowCount,
      cleaningLog: t.cleaningLog,
      powerQueryM: t.powerQueryM,
      columns: t.columns.map((c) => ({
        colName: c.colName,
        displayLabel: c.displayLabel,
        daxType: c.daxType,
        nullCount: c.nullCount,
        uniqueCount: c.uniqueCount,
        isDate: c.isDate,
        isKeyCandidate: c.isKeyCandidate,
      })),
    })),
    relationships: modelMeta.relationships,
    measures: modelMeta.synthesizedMeasures,
    ai: {
      used: aiSuggestions.aiUsed,
      stage: aiStage,
      provider: aiSuggestions.provider || null,
      model: aiSuggestions.model || null,
      suggestedLinksCount: aiSuggestions.suggestedLinks.length,
      customMeasuresCount: aiSuggestions.customMeasures.length,
    },
    resolvedPipelineConfig: mergedConfig,
  };
}

/**
 * Generates an in-memory map of relative paths -> file content strings,
 * plus project metadata, ready to zip or materialize on disk.
 */
function buildPowerBiProject({ dashboard, mode = 'hybrid', chartTypes = {}, pipelineConfig = {} }) {
  if (!dashboard || typeof dashboard !== 'object') {
    throw new Error('Dashboard payload is required for Power BI export');
  }

  const safeMode = VALID_MODES.has(mode) ? mode : 'hybrid';
  const projectSlug = makeProjectSlug(dashboard.title || 'DocDash_Report');
  const customVisualAsset = safeMode === 'native' ? null : loadCustomVisualAssets();

  const { files: tmdlFiles, modelMeta } = buildSemanticModel(dashboard, pipelineConfig);
  const { pbipManifest, reportFiles, summary } = buildPbirReport({
    projectSlug,
    dashboard,
    modelMeta,
    mode: safeMode,
    chartTypes,
    customVisualAsset,
  });

  const projectFiles = {};
  projectFiles[`${projectSlug}/${projectSlug}.pbip`] = pbipManifest;

  for (const [relPath, content] of Object.entries(tmdlFiles)) {
    projectFiles[`${projectSlug}/${projectSlug}.SemanticModel/${relPath}`] = content;
  }
  for (const [relPath, content] of Object.entries(reportFiles)) {
    projectFiles[`${projectSlug}/${projectSlug}.Report/${relPath}`] = content;
  }

  projectFiles[`${projectSlug}/README_POWER_BI.txt`] = buildOpenInstructions({
    projectSlug,
    modelMeta,
    reportSummary: summary,
    mode: safeMode,
  });

  return {
    projectSlug,
    mode: safeMode,
    projectFiles,
    modelMeta,
    reportSummary: summary,
  };
}

/**
 * Packages the Power BI Project (.pbip) into a downloadable ZIP Buffer.
 */
async function exportPowerBiProjectBuffer(options) {
  const built = buildPowerBiProject(options);
  const zip = new JSZip();

  for (const [filePath, content] of Object.entries(built.projectFiles)) {
    zip.file(filePath, content);
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    buffer,
    filename: `${built.projectSlug}.pbip.zip`,
    projectSlug: built.projectSlug,
    meta: built.reportSummary,
    tables: built.modelMeta.tableNames,
  };
}

/**
 * Returns the compiled DocDash Universal TypeScript custom visual (.pbiviz) Buffer.
 */
function getStandalonePbiviz() {
  const asset = loadCustomVisualAssets();
  if (!asset || !asset.pbivizBuffer) {
    throw new Error('Compiled DocDash custom visual (.pbiviz) is not available');
  }
  return {
    buffer: asset.pbivizBuffer,
    filename: `DocDashUniversal.${CUSTOM_VISUAL_VERSION}.pbiviz`,
  };
}

module.exports = {
  buildPowerBiProject,
  exportPowerBiProjectBuffer,
  getStandalonePbiviz,
  previewPowerBiPipeline,
  makeProjectSlug,
};
