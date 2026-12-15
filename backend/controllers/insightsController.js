const mongoose = require('mongoose');
const Document = require('../models/Document');
const { extractDocumentGraph, mergeGraphs } = require('../services/knowledgeGraph');
const { analyzeDocuments, compareDocuments } = require('../services/analysisEngine');
const { retrieveChunks } = require('../services/retrieval');
const { recordUsage, summarizeUsage } = require('../services/usageService');
const { uploadJobs } = require('../services/jobQueue');
const { exportPowerBiProjectBuffer, getStandalonePbiviz, previewPowerBiPipeline } = require('../services/powerbi/pbipPackager');
const { enqueuePowerBiExport, getPowerBiExportJob, openExportArtifact } = require('../services/powerbi/exportJobs');
const fs = require('fs');

const MAX_DOCUMENTS = 5;
const GRAPH_CACHE_MS = 7 * 24 * 60 * 60 * 1000;

const loadOwnedDocuments = async (req, select) => {
    const ids = Array.isArray(req.body.documentIds) ? [...new Set(req.body.documentIds.map(String))] : [];
    if (!ids.length || ids.length > MAX_DOCUMENTS || ids.some(id => !mongoose.Types.ObjectId.isValid(id))) {
        return { error: 'Select between 1 and 5 valid documents.' };
    }
    const found = await Document.find({ user: req.user._id, _id: { $in: ids } }).select(select);
    if (found.length !== ids.length) return { error: 'One or more selected documents were not found.' };
    const byId = new Map(found.map(document => [document._id.toString(), document]));
    return { documents: ids.map(id => byId.get(id)) };
};

// Builds the relationship map; per-document entity graphs are cached on the document for a week.
const buildGraph = async (req, res) => {
    try {
        const loaded = await loadOwnedDocuments(req, 'fileName dashboardData chunks extractedText graph');
        if (loaded.error) return res.status(400).json({ error: loaded.error });
        const startedAt = Date.now();
        const refresh = req.body.refresh === true;

        const graphs = await Promise.all(loaded.documents.map(async document => {
            const cached = document.graph;
            if (!refresh && cached?.generatedAt && Date.now() - new Date(cached.generatedAt).getTime() < GRAPH_CACHE_MS) return cached;
            try {
                const graph = await extractDocumentGraph(document);
                document.graph = { entities: graph.entities, relations: graph.relations, generatedAt: graph.generatedAt };
                await Document.updateOne({ _id: document._id }, { $set: { graph: document.graph } });
                await recordUsage({ userId: req.user._id, kind: 'graph', provider: graph.provider, usage: graph.usage, requestId: req.id });
                return document.graph;
            } catch (error) {
                console.warn(`Graph extraction skipped for ${document.fileName}: ${error.message}`);
                return null;
            }
        }));

        const merged = mergeGraphs(loaded.documents, graphs);
        res.json({
            ...merged,
            documents: loaded.documents.map((document, index) => ({
                documentId: document._id,
                fileName: document.fileName,
                extracted: Boolean(graphs[index]),
                generatedAt: graphs[index]?.generatedAt || null
            })),
            durationMs: Date.now() - startedAt
        });
    } catch (error) {
        console.error('Graph build failed:', error.message);
        res.status(500).json({ error: 'Could not build the relationship map.' });
    }
};

const analyze = async (req, res) => {
    try {
        const loaded = await loadOwnedDocuments(req, 'fileName dashboardData');
        if (loaded.error) return res.status(400).json({ error: loaded.error });
        res.json({
            insights: analyzeDocuments(loaded.documents),
            comparison: loaded.documents.length > 1 ? compareDocuments(loaded.documents) : null
        });
    } catch (error) {
        res.status(500).json({ error: 'Could not analyze the selected documents.' });
    }
};

// Semantic/lexical search across the user's most recent documents.
const search = async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 300) : '';
    if (!query) return res.status(400).json({ error: 'Query parameter q is required.' });
    const limit = Math.min(20, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    try {
        const documents = await Document.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(40).select('fileName chunks tags');
        const results = await retrieveChunks({ documents, query, limit, perDocumentMax: 3, userId: req.user._id });
        res.json({ query, results: results.map(({ text, ...rest }) => rest) });
    } catch (error) {
        res.status(500).json({ error: 'Search failed.' });
    }
};

const usage = async (req, res) => {
    try {
        const days = Math.min(90, Math.max(1, Number.parseInt(req.query.days, 10) || 30));
        const summary = await summarizeUsage(req.user._id, days);
        res.json({ ...summary, jobs: uploadJobs.stats() });
    } catch (error) {
        res.status(500).json({ error: 'Could not load usage.' });
    }
};

const resolveOwnedDashboard = async (req) => {
    const documentId = req.body?.documentId;
    if (req.body?.dashboard && typeof req.body.dashboard === 'object') {
        return { dashboard: req.body.dashboard };
    }
    if (documentId) {
        if (!mongoose.Types.ObjectId.isValid(String(documentId))) {
            return { errorStatus: 400, error: 'Invalid documentId.' };
        }
        const doc = await Document.findOne({ _id: documentId, user: req.user._id }).select('fileName dashboardData');
        if (!doc || !doc.dashboardData) {
            return { errorStatus: 404, error: 'Document dashboard not found.' };
        }
        return { dashboard: doc.dashboardData };
    }
    return { errorStatus: 400, error: 'Dashboard payload or documentId is required.' };
};

const parseExportOptions = (req) => ({
    mode: typeof req.body?.mode === 'string' ? req.body.mode : 'hybrid',
    chartTypes: req.body?.chartTypes && typeof req.body.chartTypes === 'object' ? req.body.chartTypes : {},
    pipelineConfig: req.body?.pipelineConfig && typeof req.body.pipelineConfig === 'object' ? req.body.pipelineConfig : {},
});

const exportPowerBi = async (req, res) => {
    try {
        const resolved = await resolveOwnedDashboard(req);
        if (resolved.error) return res.status(resolved.errorStatus).json({ error: resolved.error });
        const dashboard = resolved.dashboard;
        const { mode, chartTypes, pipelineConfig } = parseExportOptions(req);

        const result = await exportPowerBiProjectBuffer({ dashboard, userId: req.user._id, mode, chartTypes, pipelineConfig });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
        res.setHeader('X-PowerBI-Project', result.projectSlug);
        res.setHeader('X-PowerBI-Custom-Visual', result.meta.usesCustomVisual ? 'true' : 'false');
        return res.send(result.buffer);
    } catch (error) {
        console.error('Power BI export failed:', error.message);
        return res.status(500).json({ error: 'Could not generate Power BI export.' });
    }
};

// Queues a streamed export for large datasets; clients poll the job and then download the artifact.
const startPowerBiExportJob = async (req, res) => {
    try {
        const resolved = await resolveOwnedDashboard(req);
        if (resolved.error) return res.status(resolved.errorStatus).json({ error: resolved.error });
        const { mode, chartTypes, pipelineConfig } = parseExportOptions(req);
        const job = enqueuePowerBiExport({ ownerId: req.user._id, dashboard: resolved.dashboard, mode, chartTypes, pipelineConfig });
        return res.status(202).json({ jobId: job.id, status: job.status, progress: job.progress });
    } catch (error) {
        console.error('Power BI export job failed to start:', error.message);
        return res.status(500).json({ error: 'Could not start Power BI export.' });
    }
};

const getPowerBiExportJobStatus = (req, res) => {
    const job = getPowerBiExportJob(req.params.id, req.user._id);
    if (!job) return res.status(404).json({ error: 'Export job not found.' });
    res.json(job);
};

const downloadPowerBiExport = (req, res) => {
    const job = getPowerBiExportJob(req.params.id, req.user._id);
    if (!job) return res.status(404).json({ error: 'Export job not found.' });
    if (job.status !== 'completed') return res.status(409).json({ error: `Export is ${job.status}.`, status: job.status });
    const artifact = openExportArtifact(req.params.id, req.user._id);
    if (!artifact) return res.status(410).json({ error: 'Export file has expired. Start a new export.' });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', artifact.size);
    res.setHeader('Content-Disposition', `attachment; filename="${artifact.filename}"`);
    res.setHeader('X-PowerBI-Project', job.result?.projectSlug || '');
    res.setHeader('X-PowerBI-Custom-Visual', job.result?.meta?.usesCustomVisual ? 'true' : 'false');
    const stream = fs.createReadStream(artifact.filePath);
    stream.on('error', () => {
        if (!res.headersSent) res.status(500).json({ error: 'Could not read export file.' });
        else res.destroy();
    });
    stream.pipe(res);
};

const exportPowerBiCustomVisual = async (req, res) => {
    try {
        const { buffer, filename } = getStandalonePbiviz();
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(buffer);
    } catch (error) {
        console.error('Power BI custom visual download failed:', error.message);
        return res.status(500).json({ error: 'Custom visual package is unavailable.' });
    }
};

const previewPowerBi = async (req, res) => {
    try {
        const resolved = await resolveOwnedDashboard(req);
        if (resolved.error) return res.status(resolved.errorStatus).json({ error: resolved.error });
        const pipelineConfig = req.body?.pipelineConfig && typeof req.body.pipelineConfig === 'object' ? req.body.pipelineConfig : {};
        const useAI = req.body?.useAI === true;
        const aiStage = ['all', 'clean', 'relationships', 'dax'].includes(req.body?.aiStage) ? req.body.aiStage : 'all';
        const stagePrompts = req.body?.stagePrompts && typeof req.body.stagePrompts === 'object' ? req.body.stagePrompts : {};
        const preview = await previewPowerBiPipeline({
            dashboard: resolved.dashboard,
            userId: req.user._id,
            pipelineConfig,
            useAI,
            aiStage,
            stagePrompts,
        });
        return res.json(preview);
    } catch (error) {
        console.error('Power BI pipeline preview failed:', error.message);
        return res.status(500).json({ error: 'Could not preview Power BI pipeline.' });
    }
};

module.exports = {
    analyze,
    buildGraph,
    search,
    usage,
    exportPowerBi,
    exportPowerBiCustomVisual,
    previewPowerBi,
    startPowerBiExportJob,
    getPowerBiExportJobStatus,
    downloadPowerBiExport,
};
