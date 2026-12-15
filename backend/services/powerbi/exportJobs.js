const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createJobQueue } = require('../jobQueue');
const { exportPowerBiProjectToFile } = require('./pbipPackager');

const DEFAULT_CONCURRENCY = Number.parseInt(process.env.POWERBI_EXPORT_CONCURRENCY, 10) || 1;
const EXPORT_TTL_MS = (Number.parseInt(process.env.POWERBI_EXPORT_TTL_MINUTES, 10) || 120) * 60 * 1000;

const resolveExportDir = () => process.env.POWERBI_EXPORT_DIR || path.join(__dirname, '..', '..', '.exports');

const exportJobs = createJobQueue({ concurrency: DEFAULT_CONCURRENCY, ttlMs: EXPORT_TTL_MS });

// Owner + file path are kept out of the public job view; the download route resolves them here.
const artifacts = new Map();
const jobTokens = new Map();

async function sweepExpiredArtifacts(now = Date.now()) {
  for (const [token, artifact] of artifacts) {
    if (now - artifact.createdAt > EXPORT_TTL_MS) {
      artifacts.delete(token);
      for (const [jobId, t] of jobTokens) if (t === token) jobTokens.delete(jobId);
      await fs.promises.rm(artifact.dir, { recursive: true, force: true }).catch(() => {});
    }
  }
  // Also remove stale folders left by crashed/failed jobs or previous process instances.
  const dir = resolveExportDir();
  let entries = [];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const tracked = new Set([...artifacts.values()].map((a) => a.dir));
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (tracked.has(full)) continue;
    try {
      const stat = await fs.promises.stat(full);
      if (now - stat.mtimeMs > EXPORT_TTL_MS) await fs.promises.rm(full, { recursive: true, force: true });
    } catch {
      // ignore races with concurrent sweeps
    }
  }
}

/**
 * Queues a streamed Power BI export. The finished ZIP is written under the export
 * directory and served by `openExportArtifact`; nothing large is held in memory.
 */
function enqueuePowerBiExport({ ownerId, dashboard, mode, chartTypes, pipelineConfig, mcpOptions }) {
  sweepExpiredArtifacts().catch(() => {});
  const token = crypto.randomUUID();
  const jobDir = path.join(resolveExportDir(), token);
  const workDir = path.join(os.tmpdir(), `docdash-pbi-${token}`);

  const job = exportJobs.enqueue({
    ownerId,
    type: 'powerbi-export',
    run: async (progress) => {
      progress({ phase: 'staging' });
      let result;
      try {
        result = await exportPowerBiProjectToFile({
          dashboard,
          userId: ownerId,
          mode,
          chartTypes,
          pipelineConfig,
          mcpOptions,
          workDir,
          outputPath: path.join(jobDir, 'export.zip'),
          onProgress: (p) => progress(p),
        });
      } catch (err) {
        await fs.promises.rm(jobDir, { recursive: true, force: true }).catch(() => {});
        throw err;
      }
      artifacts.set(token, {
        ownerId: String(ownerId),
        dir: jobDir,
        filePath: result.filePath,
        filename: result.filename,
        size: result.size,
        createdAt: Date.now(),
      });
      return {
        filename: result.filename,
        size: result.size,
        projectSlug: result.projectSlug,
        meta: result.meta,
        tables: result.tables,
        datasets: result.datasets,
      };
    },
  });
  jobTokens.set(job.id, token);
  return job;
}

function getPowerBiExportJob(id, ownerId) {
  return exportJobs.get(id, ownerId);
}

function openExportArtifact(id, ownerId) {
  const token = jobTokens.get(id);
  const artifact = token ? artifacts.get(token) : null;
  if (!artifact || artifact.ownerId !== String(ownerId)) return null;
  if (!fs.existsSync(artifact.filePath)) return null;
  return artifact;
}

module.exports = {
  EXPORT_TTL_MS,
  enqueuePowerBiExport,
  exportJobs,
  getPowerBiExportJob,
  openExportArtifact,
  resolveExportDir,
  sweepExpiredArtifacts,
};
