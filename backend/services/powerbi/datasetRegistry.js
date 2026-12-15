const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TABULAR_EXTENSIONS = new Set(['.csv', '.xlsx', '.xls', '.json', '.ndjson', '.jsonl']);
const ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const resolveStoreDir = () => process.env.DATASET_STORE_DIR || path.join(__dirname, '..', '..', '.datasets');

const safeUserDir = (userId) => {
  const id = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) throw new Error('A user id is required to access dataset storage.');
  return path.join(resolveStoreDir(), id);
};

const formatForExtension = (ext) => {
  if (ext === '.xls' || ext === '.xlsx') return 'xlsx';
  if (ext === '.ndjson' || ext === '.jsonl') return 'ndjson';
  return ext.slice(1);
};

function isTabularUpload(originalName) {
  return TABULAR_EXTENSIONS.has(path.extname(String(originalName || '')).toLowerCase());
}

/**
 * Copies a raw tabular upload into per-user dataset storage so Power BI exports can
 * stream the full source later (the dashboard JSON only holds AI-extracted samples).
 * Returns a descriptor that is safe to persist inside dashboardData.
 */
async function persistUploadedDataset({ userId, filePath, originalName, size }) {
  if (!isTabularUpload(originalName)) return null;
  const ext = path.extname(originalName).toLowerCase();
  const id = crypto.randomUUID();
  const dir = safeUserDir(userId);
  await fs.promises.mkdir(dir, { recursive: true });
  const target = path.join(dir, `${id}${ext}`);
  await fs.promises.copyFile(filePath, target);

  const descriptor = {
    id,
    kind: 'file',
    format: formatForExtension(ext),
    originalName: String(originalName),
    size: Number(size) || (await fs.promises.stat(target)).size,
    storedAt: new Date().toISOString(),
  };

  if (descriptor.format === 'xlsx') {
    try {
      const { listXlsxSheets } = require('./datasets/xlsxSource');
      descriptor.sheets = listXlsxSheets(target).slice(0, 25);
    } catch (err) {
      console.warn(`Could not enumerate sheets for ${originalName}: ${err.message}`);
    }
  }
  return descriptor;
}

/**
 * Resolves a stored dataset strictly by id inside the owner's directory.
 * Client payloads never supply paths, which keeps path traversal impossible.
 */
async function resolveStoredDataset({ userId, id }) {
  if (!ID_PATTERN.test(String(id || ''))) return null;
  const dir = safeUserDir(userId);
  let entries;
  try {
    entries = await fs.promises.readdir(dir);
  } catch {
    return null;
  }
  const match = entries.find((name) => name.toLowerCase().startsWith(String(id).toLowerCase() + '.'));
  if (!match) return null;
  const ext = path.extname(match).toLowerCase();
  if (!TABULAR_EXTENSIONS.has(ext)) return null;
  const fullPath = path.join(dir, match);
  const stat = await fs.promises.stat(fullPath);
  return { id, path: fullPath, format: formatForExtension(ext), size: stat.size };
}

async function deleteStoredDatasets({ userId, ids = [] }) {
  let removed = 0;
  for (const id of ids) {
    const resolved = await resolveStoredDataset({ userId, id });
    if (!resolved) continue;
    await fs.promises.unlink(resolved.path).catch(() => {});
    removed += 1;
  }
  return removed;
}

module.exports = {
  TABULAR_EXTENSIONS,
  deleteStoredDatasets,
  isTabularUpload,
  persistUploadedDataset,
  resolveStoreDir,
  resolveStoredDataset,
};
