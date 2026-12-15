const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { once } = require('events');
const JSZip = require('jszip');
const { CUSTOM_VISUAL_GUID, CUSTOM_VISUAL_VERSION } = require('./visualRegistry');
const { buildSemanticModel, sanitizeName } = require('./tmdlBuilder');
const { buildPbirReport } = require('./pbirBuilder');
const { profileDashboardTables } = require('./dataProfiler');
const { enhancePipelineWithAI } = require('./aiPipelineEnhancer');
const { openDatasetSources } = require('./datasets');
const { stageDatasetSources } = require('./dataStaging');

const ASSETS_DIR = path.join(__dirname, 'assets', CUSTOM_VISUAL_GUID);
const VALID_MODES = new Set(['hybrid', 'native', 'custom']);
const DATA_DIR_NAME = 'DocDashData';
const LAUNCHER_NAME = 'Open-In-Power-BI.cmd';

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
  const usesDataFolder = Boolean(modelMeta.usesDataFolder);
  const dataFileLines = usesDataFolder
    ? modelMeta.dataFiles.map((f) => `   - ${DATA_DIR_NAME}/${f.fileName}  (${f.rowCount.toLocaleString()} rows, ${(f.bytes / (1024 * 1024)).toFixed(1)} MB) -> table ${f.tableName}`)
    : [];
  return [
    `DocDash AI — Power BI Project Export (${projectSlug})`,
    '====================================================',
    '',
    'What is inside this ZIP:',
    `1. ${projectSlug}.pbip                -> Main Power BI Project launcher`,
    `2. ${projectSlug}.SemanticModel/      -> TMDL data model with data tables & DAX measures`,
    `3. ${projectSlug}.Report/             -> PBIR report layout (${reportSummary.pagesCount} page(s), ${reportSummary.visualsCount} visual(s))`,
    reportSummary.usesCustomVisual
      ? `4. ${projectSlug}.Report/CustomVisuals/${CUSTOM_VISUAL_GUID}/ -> Bundled DocDash TypeScript custom visual (.pbiviz)`
      : null,
    usesDataFolder ? `5. ${DATA_DIR_NAME}/                   -> Staged full-size dataset files loaded through Power Query:` : null,
    ...dataFileLines,
    usesDataFolder ? `6. ${LAUNCHER_NAME}       -> One-click launcher that points the model at this folder and opens the project` : null,
    '',
    `Export mode: ${mode}`,
    `Tables in Semantic Model: ${modelMeta.tableNames.join(', ')}`,
    '',
    'How to open in Power BI Desktop:',
    '1. Extract the entire ZIP archive to a folder (do NOT double-click inside the compressed preview).',
    usesDataFolder
      ? `2. Double-click "${LAUNCHER_NAME}". It sets the ${modelMeta.dataFolderParameter} parameter to the extracted ${DATA_DIR_NAME} folder and opens the project.`
      : `2. Double-click "${projectSlug}.pbip" inside the extracted folder.`,
    usesDataFolder
      ? `   (Manual alternative: open "${projectSlug}.pbip", then Transform data -> Edit parameters -> set ${modelMeta.dataFolderParameter} to the full path of the ${DATA_DIR_NAME} folder.)`
      : null,
    '3. When Power BI Desktop asks to load/refresh data, click Refresh (projects store the model definition; data loads on first open).',
    '4. In Power BI Desktop: File -> Options and settings -> Options -> Preview features:',
    '   ensure "Power BI Project (.pbip) save option" and "Store reports using enhanced metadata format (PBIR)" are checked (standard in current Power BI Desktop builds).',
    reportSummary.usesCustomVisual
      ? '5. If prompted to enable custom visuals in this report, click "Enable" so DocDash custom charts render.'
      : null,
    '6. Press Ctrl+S inside Power BI Desktop to save a single .pbix copy with the loaded data embedded.',
    '',
  ]
    .filter((line) => line !== null)
    .join('\n');
}

/**
 * Windows launcher: rewrites the data-folder parameter default to the extracted
 * location (so Power Query finds the staged CSVs) and opens the .pbip.
 * Returns { cmd, ps1 } file contents.
 */
function buildLauncherScripts({ projectSlug, parameterName }) {
  const ps1Name = LAUNCHER_NAME.replace(/\.cmd$/i, '.ps1');
  const cmd = [
    '@echo off',
    `powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0${ps1Name}"`,
    'if errorlevel 1 pause',
    '',
  ].join('\r\n');

  const ps1 = [
    '$ErrorActionPreference = "Stop"',
    '$root = Split-Path -Parent $MyInvocation.MyCommand.Path',
    `$dataFolder = Join-Path $root "${DATA_DIR_NAME}"`,
    `$expressions = Join-Path $root "${projectSlug}.SemanticModel\\definition\\expressions.tmdl"`,
    `$project = Join-Path $root "${projectSlug}.pbip"`,
    'if (-not (Test-Path -LiteralPath $expressions)) { throw "Could not find $expressions. Extract the full ZIP first." }',
    'if (-not (Test-Path -LiteralPath $dataFolder)) { throw "Could not find $dataFolder. Extract the full ZIP first." }',
    '$content = Get-Content -LiteralPath $expressions -Raw',
    '$escaped = $dataFolder.Replace(\'"\', \'""\')',
    `$pattern = '(?m)^(expression ${parameterName} = )"[^"]*"'`,
    '$updated = [regex]::Replace($content, $pattern, { param($m) $m.Groups[1].Value + \'"\' + $escaped + \'"\' })',
    'Set-Content -LiteralPath $expressions -Value $updated -NoNewline -Encoding UTF8',
    `Write-Host "Set ${parameterName} to $dataFolder"`,
    'Start-Process -FilePath $project',
    '',
  ].join('\r\n');

  return { cmd, ps1, ps1Name };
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
 * Resolves and streams every attached dataset source (stored uploads + MCP) into
 * staged tables. `dryRun` profiles only the sample so previews stay fast.
 */
async function stageDashboardDatasets({ dashboard, userId, pipelineConfig = {}, workDir, dryRun = false, onProgress, mcpOptions }) {
  const { sources, skipped } = await openDatasetSources({ userId, dashboard, pipelineConfig, mcpOptions });
  if (sources.length === 0) return { staged: [], skipped, failures: [], workDir: null };

  const stagingDir = workDir || (await fs.promises.mkdtemp(path.join(os.tmpdir(), 'docdash-pbi-')));
  const usedTableNames = new Set(['dim_calendar', 'docdash_summary', 'kpi_metrics']);
  let result;
  try {
    result = await stageDatasetSources({
      sources,
      usedTableNames,
      options: pipelineConfig.cleaningOptions || {},
      customRules: pipelineConfig.customCleaningRules || null,
      workDir: stagingDir,
      dryRun,
      limits: pipelineConfig.stagingLimits && typeof pipelineConfig.stagingLimits === 'object' ? pipelineConfig.stagingLimits : {},
      onProgress,
    });
  } catch (err) {
    await cleanupDir(stagingDir);
    throw err;
  }
  return { staged: result.staged, skipped, failures: result.failures, workDir: stagingDir };
}

/**
 * Runs Stages 1-3 (with optional AI semantic enrichment and per-stage user prompts)
 * and builds a compact preview payload for Power BI Pipeline Studio.
 */
async function previewPowerBiPipeline({
  dashboard,
  userId = null,
  pipelineConfig = {},
  useAI = false,
  aiStage = 'all',
  stagePrompts = {},
  mcpOptions,
}) {
  if (!dashboard || typeof dashboard !== 'object') {
    throw new Error('Dashboard payload is required for Power BI pipeline preview');
  }

  // Sample-profile attached datasets so AI suggestions and the preview see their real schema.
  const stagingPreview = await stageDashboardDatasets({ dashboard, userId, pipelineConfig, dryRun: true, mcpOptions });
  try {
    return await buildPreviewPayload({ dashboard, pipelineConfig, useAI, aiStage, stagePrompts, stagingPreview });
  } finally {
    await cleanupDir(stagingPreview.workDir);
  }
}

async function buildPreviewPayload({ dashboard, pipelineConfig, useAI, aiStage, stagePrompts, stagingPreview }) {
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
      profiledTables: [...profiledTables, ...stagingPreview.staged],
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

  const { modelMeta } = buildSemanticModel(dashboard, mergedConfig, { stagedTables: stagingPreview.staged });
  return {
    title: modelMeta.title,
    profilingSummary: modelMeta.profilingSummary,
    dimCalendar: modelMeta.dimCalendar,
    tables: modelMeta.tableMeta.map((t) => ({
      tableName: t.tableName,
      title: t.title,
      rowCount: t.rowCount,
      rowCountIsEstimate: t.rowCountIsEstimate,
      sourceKind: t.sourceKind,
      sourceName: t.sourceName,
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
    datasets: {
      attached: stagingPreview.staged.length,
      skipped: stagingPreview.skipped.map((s) => ({ id: s.descriptor?.id || null, kind: s.descriptor?.kind || 'file', name: s.descriptor?.originalName || s.descriptor?.name || null, reason: s.reason })),
      failures: stagingPreview.failures,
    },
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
 * Generates an in-memory map of relative paths -> file content strings, a list of
 * staged data files to copy alongside, plus project metadata.
 */
function buildPowerBiProject({ dashboard, mode = 'hybrid', chartTypes = {}, pipelineConfig = {}, stagedTables = [] }) {
  if (!dashboard || typeof dashboard !== 'object') {
    throw new Error('Dashboard payload is required for Power BI export');
  }

  const safeMode = VALID_MODES.has(mode) ? mode : 'hybrid';
  const projectSlug = makeProjectSlug(dashboard.title || 'DocDash_Report');
  const customVisualAsset = safeMode === 'native' ? null : loadCustomVisualAssets();

  const { files: tmdlFiles, modelMeta } = buildSemanticModel(dashboard, pipelineConfig, { stagedTables });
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

  // Staged CSVs are referenced by path and streamed into the archive, never read into memory.
  const dataFiles = modelMeta.dataFiles.map((f) => ({
    zipPath: `${projectSlug}/${DATA_DIR_NAME}/${f.fileName}`,
    sourcePath: f.path,
    bytes: f.bytes,
    tableName: f.tableName,
    rowCount: f.rowCount,
  }));

  if (modelMeta.usesDataFolder) {
    const launcher = buildLauncherScripts({ projectSlug, parameterName: modelMeta.dataFolderParameter });
    projectFiles[`${projectSlug}/${LAUNCHER_NAME}`] = launcher.cmd;
    projectFiles[`${projectSlug}/${launcher.ps1Name}`] = launcher.ps1;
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
    dataFiles,
    modelMeta,
    reportSummary: {
      ...summary,
      tableCount: modelMeta.tableNames.length,
      streamedTableCount: modelMeta.profilingSummary.streamedTableCount || 0,
      fileBackedTableCount: modelMeta.profilingSummary.fileBackedTableCount || 0,
      totalRows: modelMeta.profilingSummary.totalRows || 0,
      usesDataFolder: modelMeta.usesDataFolder,
    },
  };
}

function addProjectToZip(zip, built) {
  for (const [filePath, content] of Object.entries(built.projectFiles)) {
    zip.file(filePath, content);
  }
  for (const data of built.dataFiles) {
    zip.file(data.zipPath, fs.createReadStream(data.sourcePath), { compression: 'DEFLATE' });
  }
}

async function cleanupDir(dir) {
  if (!dir) return;
  await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
}

/**
 * Stages attached datasets, builds the project, and packages it into a ZIP Buffer.
 * Suitable for small/medium exports and tests; large exports should use
 * exportPowerBiProjectToFile so the archive is streamed to disk.
 */
async function exportPowerBiProjectBuffer({ dashboard, userId = null, mode, chartTypes, pipelineConfig = {}, mcpOptions } = {}) {
  const staging = await stageDashboardDatasets({ dashboard, userId, pipelineConfig, mcpOptions });
  try {
    const built = buildPowerBiProject({ dashboard, mode, chartTypes, pipelineConfig, stagedTables: staging.staged });
    const zip = new JSZip();
    addProjectToZip(zip, built);
    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
      streamFiles: true,
    });
    return {
      buffer,
      filename: `${built.projectSlug}.pbip.zip`,
      projectSlug: built.projectSlug,
      meta: built.reportSummary,
      tables: built.modelMeta.tableNames,
      datasets: { staged: staging.staged.length, skipped: staging.skipped, failures: staging.failures },
    };
  } finally {
    await cleanupDir(staging.workDir);
  }
}

/**
 * Streams the packaged project ZIP to `outputPath` with bounded memory: TMDL/PBIR
 * text stays small and staged data files are piped from disk into the archive.
 */
async function exportPowerBiProjectToFile({ dashboard, userId = null, mode, chartTypes, pipelineConfig = {}, outputPath, workDir, onProgress = () => {}, mcpOptions } = {}) {
  if (!outputPath) throw new Error('outputPath is required');
  const staging = await stageDashboardDatasets({
    dashboard,
    userId,
    pipelineConfig,
    workDir,
    mcpOptions,
    onProgress: (p) => onProgress({ phase: 'staging', ...p }),
  });
  try {
    onProgress({ phase: 'building' });
    const built = buildPowerBiProject({ dashboard, mode, chartTypes, pipelineConfig, stagedTables: staging.staged });
    const zip = new JSZip();
    addProjectToZip(zip, built);

    await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
    const out = fs.createWriteStream(outputPath);
    const zipStream = zip.generateNodeStream({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
      streamFiles: true,
    });
    onProgress({ phase: 'packaging' });
    await new Promise((resolve, reject) => {
      zipStream.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      zipStream.pipe(out);
    });
    const { size } = await fs.promises.stat(outputPath);

    return {
      filePath: outputPath,
      size,
      filename: `${built.projectSlug}.pbip.zip`,
      projectSlug: built.projectSlug,
      meta: built.reportSummary,
      tables: built.modelMeta.tableNames,
      datasets: { staged: staging.staged.length, skipped: staging.skipped, failures: staging.failures },
    };
  } finally {
    await cleanupDir(staging.workDir);
  }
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
  DATA_DIR_NAME,
  LAUNCHER_NAME,
  buildPowerBiProject,
  exportPowerBiProjectBuffer,
  exportPowerBiProjectToFile,
  getStandalonePbiviz,
  previewPowerBiPipeline,
  stageDashboardDatasets,
  makeProjectSlug,
};
