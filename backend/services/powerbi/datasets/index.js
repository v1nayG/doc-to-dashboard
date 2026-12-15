const { createCsvSource } = require('./csvSource');
const { createXlsxSource } = require('./xlsxSource');
const { createJsonSource } = require('./jsonSource');
const { createMcpSource } = require('./mcpSource');
const { resolveStoredDataset } = require('../datasetRegistry');

const MAX_SOURCES = 50;

function baseName(name) {
  return String(name || '').replace(/\.[a-z0-9]+$/i, '');
}

/**
 * Builds streaming sources for every dataset attached to a dashboard plus any
 * per-request sources supplied in pipelineConfig.datasetSources. File sources are
 * resolved by id inside the owner's storage; MCP sources are validated against the
 * host allowlist. Skipped descriptors are reported instead of failing the export.
 */
async function openDatasetSources({ userId, dashboard, pipelineConfig = {}, mcpOptions = {} }) {
  const persisted = Array.isArray(dashboard?.datasetSources) ? dashboard.datasetSources : [];
  const requested = Array.isArray(pipelineConfig?.datasetSources) ? pipelineConfig.datasetSources : [];
  const excluded = new Set((Array.isArray(pipelineConfig?.excludeDatasetIds) ? pipelineConfig.excludeDatasetIds : []).map(String));

  const sources = [];
  const skipped = [];
  const seen = new Set();

  for (const descriptor of [...persisted, ...requested].slice(0, MAX_SOURCES)) {
    if (!descriptor || typeof descriptor !== 'object') continue;
    const key = descriptor.kind === 'mcp' ? `mcp:${descriptor.url}:${descriptor.tool}` : `file:${descriptor.id}`;
    if (seen.has(key) || (descriptor.id && excluded.has(String(descriptor.id)))) continue;
    seen.add(key);

    try {
      if (descriptor.kind === 'mcp') {
        sources.push({ descriptor, source: createMcpSource(descriptor, mcpOptions) });
        continue;
      }

      if (!userId) {
        skipped.push({ descriptor, reason: 'Stored datasets require an authenticated owner.' });
        continue;
      }
      const stored = await resolveStoredDataset({ userId, id: descriptor.id });
      if (!stored) {
        skipped.push({ descriptor, reason: 'Stored dataset file was not found.' });
        continue;
      }
      const displayName = baseName(descriptor.originalName || stored.id);

      if (stored.format === 'csv') {
        sources.push({ descriptor, source: createCsvSource({ filePath: stored.path, name: displayName }) });
      } else if (stored.format === 'xlsx') {
        const sheets = Array.isArray(descriptor.sheets) && descriptor.sheets.length ? descriptor.sheets : [undefined];
        for (const sheetName of sheets) {
          const name = sheets.length > 1 && sheetName ? `${displayName} ${sheetName}` : displayName;
          sources.push({ descriptor, sheetName, source: createXlsxSource({ filePath: stored.path, name, sheetName }) });
        }
      } else if (stored.format === 'json' || stored.format === 'ndjson') {
        sources.push({ descriptor, source: createJsonSource({ filePath: stored.path, name: displayName, format: stored.format }) });
      } else {
        skipped.push({ descriptor, reason: `Unsupported dataset format "${stored.format}".` });
      }
    } catch (err) {
      skipped.push({ descriptor: { ...descriptor, headers: undefined }, reason: err.message });
    }
  }

  return { sources, skipped };
}

module.exports = {
  openDatasetSources,
  createCsvSource,
  createXlsxSource,
  createJsonSource,
  createMcpSource,
};
