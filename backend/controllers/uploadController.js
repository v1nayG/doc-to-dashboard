const path = require('path');
const fs = require('fs');
const { extractText } = require('../services/ocrService');
const { extractDashboardData } = require('../services/aiService');
const { chunkText, MAX_CHUNKS } = require('../services/chunker');
const { mergeBatchDashboards } = require('../services/chunkMerger');
const { embedTexts, embeddingsEnabled, resolveEmbeddingProvider } = require('../services/aiProviders');
const { upsertDocumentChunks } = require('../services/vectorStore');
const { recordUsage } = require('../services/usageService');
const { uploadJobs } = require('../services/jobQueue');
const { persistUploadedDataset } = require('../services/powerbi/datasetRegistry');
const Document = require('../models/Document');
const mongoose = require('mongoose');

const MAX_STORED_TEXT_CHARS = 80000;
const MAX_TAGS = 8;

const deriveTags = (dashboardData, fileTypes = []) => {
    const tags = new Set(fileTypes.map(ft => String(ft || '').replace('.', '').toLowerCase()).filter(Boolean));
    if (dashboardData.document_type) tags.add(String(dashboardData.document_type).toLowerCase());
    for (const kpi of (dashboardData.kpis || []).slice(0, 4)) {
        const label = String(kpi.label || '').toLowerCase().trim();
        if (label) tags.add(label.slice(0, 40));
    }
    return [...tags].slice(0, MAX_TAGS);
};

const embedChunks = async chunks => {
    if (!embeddingsEnabled() || !chunks.length) return { chunks, embeddingModel: '' };
    const provider = resolveEmbeddingProvider();
    try {
        const vectors = await embedTexts(chunks.map(chunk => chunk.text));
        if (!vectors) return { chunks, embeddingModel: '' };
        return {
            chunks: chunks.map((chunk, index) => ({ ...chunk, embedding: vectors[index] })),
            embeddingModel: provider?.model || ''
        };
    } catch (error) {
        console.warn(`Chunk embeddings skipped: ${error.message}`);
        return { chunks, embeddingModel: '' };
    }
};

// Extracts text and generates a dashboard object for one file, removing the temp upload afterwards.
const extractSingleFileDashboard = async (context, file) => {
    const filePath = file.path;
    const startedAt = Date.now();
    try {
        const { text } = await extractText(filePath, file.originalname, context.password);

        if (!text || text.trim().length < 20) {
            const error = new Error('Could not extract readable text from this document. Try a different file.');
            error.statusCode = 422;
            throw error;
        }

        const t0 = Date.now();
        const dashboardData = await extractDashboardData(text, file.originalname);
        console.log(`[Upload] "${file.originalname}" fully processed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

        dashboardData.fileName = file.originalname;
        dashboardData.fileSize = file.size;
        dashboardData.processedAt = new Date().toISOString();

        // Keep the raw tabular source so Power BI exports can stream the full dataset later.
        try {
            const dataset = await persistUploadedDataset({
                userId: context.user?._id,
                filePath,
                originalName: file.originalname,
                size: file.size,
            });
            if (dataset) dashboardData.datasetSources = [dataset];
        } catch (datasetError) {
            console.warn(`[Upload] Dataset retention skipped for "${file.originalname}": ${datasetError.message}`);
        }

        return {
            success: true,
            file,
            text,
            fileType: path.extname(file.originalname).toLowerCase(),
            dashboardData,
            durationMs: Date.now() - startedAt
        };
    } catch (err) {
        console.error('Upload error:', file.originalname, err.message, err.name);
        if (err.name === 'PasswordException' || /password/i.test(err.message)) {
            const isIncorrect = Boolean(context.password);
            return {
                success: false,
                fileName: file.originalname,
                statusCode: 401,
                requiresPassword: true,
                error: isIncorrect ? 'Incorrect password. Please try again.' : 'This PDF is password-protected.'
            };
        }

        return {
            success: false,
            fileName: file.originalname,
            statusCode: err.statusCode || 500,
            error: err.message.includes('JSON')
                ? 'AI could not parse this document. Try a different file with clearer data.'
                : err.message || 'Processing failed'
        };
    } finally {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
};

// Saves one Document record (single or merged batch), persists vectors, and records token/timing usage.
const persistDashboardDocument = async (context, {
    fileName,
    fileType,
    fileSize,
    extractedText,
    rawChunks,
    tags,
    dashboardData,
    durationMs
}) => {
    if (mongoose.connection.readyState === 1) {
        const { chunks: embeddedChunks, embeddingModel } = await embedChunks(rawChunks);
        const documentChunks = embeddedChunks.map(({ embedding, ...rest }) => rest);
        const doc = new Document({
            user: context.user._id,
            fileName,
            fileType,
            fileSize,
            extractedText: extractedText.slice(0, MAX_STORED_TEXT_CHARS),
            textTruncated: extractedText.length > MAX_STORED_TEXT_CHARS,
            chunks: documentChunks,
            tags,
            dashboardData
        });
        const saved = await doc.save();

        const vectorResult = await upsertDocumentChunks({
            userId: context.user._id,
            documentId: saved._id,
            fileName,
            chunks: embeddedChunks,
            embeddingModel
        });

        dashboardData._id = saved._id;
        dashboardData.chunkCount = embeddedChunks.length;
        dashboardData.vectorStore = vectorResult.driver;
        dashboardData.vectorsPersisted = vectorResult.persistedVectorDb;

        await recordUsage({
            userId: context.user._id,
            kind: 'dashboard',
            provider: dashboardData.aiProvider,
            model: dashboardData.aiModel,
            durationMs,
            requestId: context.requestId
        });
    }
    dashboardData.tags = tags;
    return dashboardData;
};

// `context` carries only what processing needs so queued jobs do not retain request objects.
const processUploadedFile = async (context, file) => {
    const extracted = await extractSingleFileDashboard(context, file);
    if (!extracted.success) return extracted;

    const tags = deriveTags(extracted.dashboardData, [extracted.fileType]);
    const data = await persistDashboardDocument(context, {
        fileName: file.originalname,
        fileType: extracted.fileType,
        fileSize: file.size,
        extractedText: extracted.text,
        rawChunks: chunkText(extracted.text),
        tags,
        dashboardData: extracted.dashboardData,
        durationMs: extracted.durationMs
    });

    return { success: true, data };
};

const contextFrom = req => ({ user: req.user, password: req.body.password, requestId: req.id });

// Builds locator-preserving RAG chunks across multiple extracted files for one unified workspace.
const buildBatchChunks = (succeeded) => {
    const perFileLimit = Math.max(20, Math.floor(MAX_CHUNKS / succeeded.length));
    const combined = [];
    for (const item of succeeded) {
        const fileChunks = chunkText(item.text, { maxChunks: perFileLimit });
        for (const chunk of fileChunks) {
            combined.push({
                ...chunk,
                index: combined.length,
                text: `[${item.file.originalname}] ${chunk.text}`
            });
            if (combined.length >= MAX_CHUNKS) return combined;
        }
    }
    return combined;
};

const processBatch = async (context, files, onProgress = () => {}) => {
    const startedAt = Date.now();
    const results = new Array(files.length);
    let nextIndex = 0;
    let completed = 0;
    const workers = Array.from({ length: Math.min(2, files.length) }, async () => {
        while (nextIndex < files.length) {
            const index = nextIndex;
            nextIndex += 1;
            results[index] = await extractSingleFileDashboard(context, files[index]);
            completed += 1;
            onProgress({ completed, total: files.length, current: files[index].originalname });
        }
    });
    await Promise.all(workers);

    const succeeded = results.filter(result => result.success);
    const errors = results.filter(result => !result.success).map(({ statusCode, ...error }) => error);
    if (!succeeded.length) return { documents: [], errors };

    if (succeeded.length === 1) {
        const single = succeeded[0];
        const tags = deriveTags(single.dashboardData, [single.fileType]);
        const saved = await persistDashboardDocument(context, {
            fileName: single.file.originalname,
            fileType: single.fileType,
            fileSize: single.file.size,
            extractedText: single.text,
            rawChunks: chunkText(single.text),
            tags,
            dashboardData: single.dashboardData,
            durationMs: single.durationMs
        });
        return { documents: [saved], errors };
    }

    const sourceFiles = succeeded.map(item => item.file.originalname);
    const mergedDashboard = mergeBatchDashboards(
        succeeded.map(item => item.dashboardData),
        sourceFiles
    );
    const displayName = `${sourceFiles[0]} + ${sourceFiles.length - 1} more`;
    const totalSize = succeeded.reduce((sum, item) => sum + (item.file.size || 0), 0);

    mergedDashboard.fileName = displayName;
    mergedDashboard.fileSize = totalSize;
    mergedDashboard.processedAt = new Date().toISOString();
    mergedDashboard.aiProvider = succeeded[0].dashboardData.aiProvider;
    mergedDashboard.aiModel = succeeded[0].dashboardData.aiModel;
    mergedDashboard.datasetSources = succeeded.flatMap(item => item.dashboardData.datasetSources || []);
    if (errors.length) {
        mergedDashboard._warnings = errors.map(err => `${err.fileName}: ${err.error}`);
    }

    const combinedText = succeeded
        .map(item => `[[FILE: ${item.file.originalname}]]\n${item.text}`)
        .join('\n\n');
    const tags = deriveTags(mergedDashboard, succeeded.map(item => item.fileType));

    const saved = await persistDashboardDocument(context, {
        fileName: displayName,
        fileType: 'multi',
        fileSize: totalSize,
        extractedText: combinedText,
        rawChunks: buildBatchChunks(succeeded),
        tags,
        dashboardData: mergedDashboard,
        durationMs: Date.now() - startedAt
    });

    return { documents: [saved], errors };
};

const uploadDocument = async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const result = await processUploadedFile(contextFrom(req), req.file);
    if (!result.success) {
        const { statusCode, ...body } = result;
        return res.status(statusCode).json(body);
    }
    res.json(result);
};

const uploadDocuments = async (req, res) => {
    if (!req.files?.length) return res.status(400).json({ error: 'No files uploaded' });

    const { documents, errors } = await processBatch(contextFrom(req), req.files);
    if (documents.length === 0) {
        return res.status(422).json({ success: false, documents, errors });
    }
    res.status(201).json({ success: true, data: documents[0], documents, errors });
};

// Queues the batch and returns immediately; clients poll /api/jobs/:id for progress and results.
const uploadDocumentsAsync = async (req, res) => {
    if (!req.files?.length) return res.status(400).json({ error: 'No files uploaded' });
    const context = contextFrom(req);
    const files = req.files;
    const job = uploadJobs.enqueue({
        ownerId: req.user._id,
        type: 'upload',
        total: files.length,
        run: progress => processBatch(context, files, progress)
    });
    res.status(202).json({ jobId: job.id, status: job.status, progress: job.progress });
};

const getJob = (req, res) => {
    const job = uploadJobs.get(req.params.id, req.user._id);
    if (!job) return res.status(404).json({ error: 'Job not found.' });
    res.json(job);
};

module.exports = {
    getJob,
    processBatch,
    processUploadedFile,
    uploadDocument,
    uploadDocuments,
    uploadDocumentsAsync
};
