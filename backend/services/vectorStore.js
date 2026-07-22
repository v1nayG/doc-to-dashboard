const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { LocalIndex } = require('vectra');
const VectorChunk = require('../models/VectorChunk');
const { describeLocator } = require('./chunker');

const DEFAULT_VECTOR_DIR = path.join(__dirname, '../.vectordb');
const indexLocks = new Map();
const qdrantCollectionsReady = new Set();

const isDatabaseConnected = () => mongoose.connection.readyState === 1;
const isObjectId = value => mongoose.Types.ObjectId.isValid(String(value || ''));

const sanitizeSegment = value => String(value || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');

const getVectorDir = (env = process.env) => path.resolve(env.VECTOR_DB_PATH || DEFAULT_VECTOR_DIR);

const getDriver = (env = process.env) => {
    const explicit = String(env.VECTOR_STORE_DRIVER || '').trim().toLowerCase();
    if (explicit) return explicit;
    if (env.QDRANT_URL) return 'qdrant';
    if (env.MONGODB_VECTOR_INDEX) return 'atlas';
    return 'vectra';
};

// Serialize writes per index folder so concurrent uploads cannot race on index.json.
const withIndexLock = (key, fn) => {
    const previous = indexLocks.get(key) || Promise.resolve();
    const next = previous.then(fn, fn).finally(() => {
        if (indexLocks.get(key) === next) indexLocks.delete(key);
    });
    indexLocks.set(key, next);
    return next;
};

const getVectraIndex = async (userId, dim, env = process.env) => {
    const folder = path.join(getVectorDir(env), `u_${sanitizeSegment(userId)}`, `d_${dim}`);
    const index = new LocalIndex(folder);
    if (!(await index.isIndexCreated())) {
        await index.createIndex({
            version: 1,
            metadata_config: { indexed: ['userId', 'documentId', 'chunkIndex'] }
        });
    }
    return { index, folder };
};

const chunkPointId = (documentId, chunkIndex) => {
    const hex = crypto.createHash('md5').update(`${documentId}:${chunkIndex}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

const upsertVectraChunks = async ({ userId, documentId, fileName, chunks, env = process.env }) => {
    const withVectors = chunks.filter(chunk => Array.isArray(chunk.embedding) && chunk.embedding.length > 0);
    if (!withVectors.length) return 0;

    const dim = withVectors[0].embedding.length;
    const lockKey = `${sanitizeSegment(userId)}:${dim}`;

    await withIndexLock(lockKey, async () => {
        const { index } = await getVectraIndex(userId, dim, env);
        const existing = await index.listItemsByMetadata({ documentId: String(documentId) });
        if (existing.length) {
            await index.deleteItems(existing.map(item => item.id));
        }

        await index.beginUpdate();
        try {
            for (const chunk of withVectors) {
                await index.upsertItem({
                    id: `${documentId}:${chunk.index}`,
                    vector: chunk.embedding,
                    metadata: {
                        userId: String(userId),
                        documentId: String(documentId),
                        fileName: String(fileName || ''),
                        chunkIndex: Number(chunk.index),
                        page: chunk.page ?? null,
                        sheet: chunk.sheet ?? null,
                        text: chunk.text
                    }
                });
            }
            await index.endUpdate();
        } catch (err) {
            index.cancelUpdate();
            throw err;
        }
    });

    return withVectors.length;
};

const qdrantHeaders = (env = process.env) => {
    const headers = { 'Content-Type': 'application/json' };
    if (env.QDRANT_API_KEY) headers['api-key'] = env.QDRANT_API_KEY;
    return headers;
};

const ensureQdrantCollection = async (dim, env = process.env, fetchImpl = fetch) => {
    const baseUrl = env.QDRANT_URL.replace(/\/$/, '');
    const collection = `${env.QDRANT_COLLECTION || 'docdash_chunks'}_${dim}`;
    if (qdrantCollectionsReady.has(collection)) return { baseUrl, collection };

    const check = await fetchImpl(`${baseUrl}/collections/${collection}`, { headers: qdrantHeaders(env) });
    if (check.status === 404) {
        const create = await fetchImpl(`${baseUrl}/collections/${collection}`, {
            method: 'PUT',
            headers: qdrantHeaders(env),
            body: JSON.stringify({ vectors: { size: dim, distance: 'Cosine' } })
        });
        if (!create.ok) throw new Error(`Qdrant collection creation failed: HTTP ${create.status}`);
    } else if (!check.ok) {
        throw new Error(`Qdrant check failed: HTTP ${check.status}`);
    }

    qdrantCollectionsReady.add(collection);
    return { baseUrl, collection };
};

const upsertQdrantChunks = async ({ userId, documentId, fileName, chunks, env = process.env, fetchImpl = fetch }) => {
    const withVectors = chunks.filter(chunk => Array.isArray(chunk.embedding) && chunk.embedding.length > 0);
    if (!withVectors.length) return 0;

    const dim = withVectors[0].embedding.length;
    const { baseUrl, collection } = await ensureQdrantCollection(dim, env, fetchImpl);
    const points = withVectors.map(chunk => ({
        id: chunkPointId(documentId, chunk.index),
        vector: chunk.embedding,
        payload: {
            userId: String(userId),
            documentId: String(documentId),
            fileName: String(fileName || ''),
            chunkIndex: Number(chunk.index),
            page: chunk.page ?? null,
            sheet: chunk.sheet ?? null,
            text: chunk.text
        }
    }));

    const res = await fetchImpl(`${baseUrl}/collections/${collection}/points?wait=true`, {
        method: 'PUT',
        headers: qdrantHeaders(env),
        body: JSON.stringify({ points })
    });
    if (!res.ok) throw new Error(`Qdrant upsert failed: HTTP ${res.status}`);
    return points.length;
};

/**
 * Persist chunks + vectors in MongoDB VectorChunk collection and the configured Vector DB.
 */
const upsertDocumentChunks = async ({ userId, documentId, fileName, chunks, embeddingModel = '', env = process.env, fetchImpl = fetch }) => {
    if (!Array.isArray(chunks) || !chunks.length) return { persistedMongo: 0, persistedVectorDb: 0, driver: getDriver(env) };

    let persistedMongo = 0;
    if (isDatabaseConnected() && isObjectId(userId) && isObjectId(documentId)) {
        const ops = chunks.map(chunk => ({
            updateOne: {
                filter: { user: userId, document: documentId, chunkIndex: chunk.index },
                update: {
                    $set: {
                        user: userId,
                        document: documentId,
                        fileName,
                        chunkIndex: chunk.index,
                        text: chunk.text,
                        start: chunk.start,
                        end: chunk.end,
                        page: chunk.page,
                        sheet: chunk.sheet,
                        embedding: Array.isArray(chunk.embedding) ? chunk.embedding : undefined,
                        embeddingDim: Array.isArray(chunk.embedding) ? chunk.embedding.length : 0,
                        embeddingModel
                    }
                },
                upsert: true
            }
        }));
        await VectorChunk.bulkWrite(ops, { ordered: false });
        persistedMongo = chunks.length;
    }

    const driver = getDriver(env);
    let persistedVectorDb = 0;
    try {
        if (driver === 'qdrant' && env.QDRANT_URL) {
            persistedVectorDb = await upsertQdrantChunks({ userId, documentId, fileName, chunks, env, fetchImpl });
        } else if (driver === 'vectra' || driver === 'atlas') {
            persistedVectorDb = await upsertVectraChunks({ userId, documentId, fileName, chunks, env });
        }
    } catch (err) {
        console.warn(`[VectorStore] ${driver} upsert skipped: ${err.message}`);
    }

    return { persistedMongo, persistedVectorDb, driver };
};

/**
 * Re-hydrate Vectra disk index from persistent MongoDB VectorChunk records if missing on disk.
 */
const hydrateVectraFromMongo = async ({ userId, documentIds, dim, env = process.env }) => {
    if (!isDatabaseConnected() || !isObjectId(userId)) return 0;

    const filter = { user: userId, embeddingDim: dim };
    if (Array.isArray(documentIds) && documentIds.length) {
        const validIds = documentIds.filter(isObjectId);
        if (validIds.length) filter.document = { $in: validIds };
    }

    const stored = await VectorChunk.find(filter).select('document fileName chunkIndex text page sheet embedding');
    if (!stored.length) return 0;

    const byDoc = new Map();
    for (const item of stored) {
        const docId = String(item.document);
        if (!byDoc.has(docId)) byDoc.set(docId, { fileName: item.fileName, chunks: [] });
        byDoc.get(docId).chunks.push({
            index: item.chunkIndex,
            text: item.text,
            page: item.page,
            sheet: item.sheet,
            embedding: item.embedding
        });
    }

    let count = 0;
    for (const [docId, group] of byDoc) {
        count += await upsertVectraChunks({ userId, documentId: docId, fileName: group.fileName, chunks: group.chunks, env });
    }
    return count;
};

const formatVectorHit = (item, score) => ({
    documentId: String(item.documentId),
    fileName: item.fileName,
    chunkIndex: Number(item.chunkIndex),
    page: item.page ?? undefined,
    sheet: item.sheet ?? undefined,
    locator: describeLocator({ page: item.page, sheet: item.sheet, index: Number(item.chunkIndex) }),
    score: Number(Number(score).toFixed(4)),
    text: item.text
});

const queryQdrantChunks = async ({ userId, documentIds, queryEmbedding, limit = 12, env = process.env, fetchImpl = fetch }) => {
    const dim = queryEmbedding.length;
    const baseUrl = env.QDRANT_URL.replace(/\/$/, '');
    const collection = `${env.QDRANT_COLLECTION || 'docdash_chunks'}_${dim}`;
    const must = [{ key: 'userId', match: { value: String(userId) } }];
    if (Array.isArray(documentIds) && documentIds.length) {
        must.push({ key: 'documentId', match: { any: documentIds.map(String) } });
    }

    const res = await fetchImpl(`${baseUrl}/collections/${collection}/points/search`, {
        method: 'POST',
        headers: qdrantHeaders(env),
        body: JSON.stringify({ vector: queryEmbedding, limit, with_payload: true, filter: { must } })
    });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Qdrant search failed: HTTP ${res.status}`);
    const payload = await res.json();
    return (payload?.result || []).map(hit => formatVectorHit(hit.payload, hit.score));
};

const queryAtlasVectorChunks = async ({ userId, documentIds, queryEmbedding, limit = 12, env = process.env }) => {
    if (!isDatabaseConnected() || !isObjectId(userId)) return [];
    const filter = { user: new mongoose.Types.ObjectId(String(userId)) };
    if (Array.isArray(documentIds) && documentIds.length) {
        const validIds = documentIds.filter(isObjectId).map(id => new mongoose.Types.ObjectId(String(id)));
        if (validIds.length) filter.document = { $in: validIds };
    }

    const rows = await VectorChunk.aggregate([
        {
            $vectorSearch: {
                index: env.MONGODB_VECTOR_INDEX,
                path: 'embedding',
                queryVector: queryEmbedding,
                numCandidates: Math.max(limit * 8, 50),
                limit,
                filter
            }
        },
        {
            $project: {
                documentId: '$document',
                fileName: 1,
                chunkIndex: 1,
                page: 1,
                sheet: 1,
                text: 1,
                score: { $meta: 'vectorSearchScore' }
            }
        }
    ]);
    return rows.map(row => formatVectorHit(row, row.score));
};

const queryVectraChunks = async ({ userId, documentIds, query, queryEmbedding, limit = 12, env = process.env }) => {
    const dim = queryEmbedding.length;
    const folder = path.join(getVectorDir(env), `u_${sanitizeSegment(userId)}`, `d_${dim}`);
    if (!fs.existsSync(path.join(folder, 'index.json'))) {
        await hydrateVectraFromMongo({ userId, documentIds, dim, env });
    }
    if (!fs.existsSync(path.join(folder, 'index.json'))) return [];

    const index = new LocalIndex(folder);
    const filter = documentIds?.length
        ? { userId: { $eq: String(userId) }, documentId: { $in: documentIds.map(String) } }
        : { userId: { $eq: String(userId) } };

    // Use pure vector cosine similarity in Vectra (retrieval.js blends this 50/50 with BM25 safely at any doc count).
    const results = await index.queryItems(queryEmbedding, query || '', limit, filter, false);
    return results.map(hit => formatVectorHit(hit.item.metadata, hit.score));
};

/**
 * Query the persistent Vector DB for top matching chunks.
 */
const queryVectorChunks = async ({ userId, documentIds = [], query = '', queryEmbedding, limit = 12, env = process.env, fetchImpl = fetch }) => {
    if (!userId || !Array.isArray(queryEmbedding) || !queryEmbedding.length) return [];
    const driver = getDriver(env);
    try {
        if (driver === 'qdrant' && env.QDRANT_URL) {
            return await queryQdrantChunks({ userId, documentIds, queryEmbedding, limit, env, fetchImpl });
        }
        if (driver === 'atlas' && env.MONGODB_VECTOR_INDEX) {
            return await queryAtlasVectorChunks({ userId, documentIds, queryEmbedding, limit, env });
        }
        return await queryVectraChunks({ userId, documentIds, query, queryEmbedding, limit, env });
    } catch (err) {
        console.warn(`[VectorStore] ${driver} query failed: ${err.message}`);
        return [];
    }
};

/**
 * Load persisted chunks from VectorChunk when Document.chunks is empty or omitted.
 */
const loadPersistedChunks = async ({ userId, documentIds }) => {
    if (!isDatabaseConnected() || !isObjectId(userId) || !Array.isArray(documentIds) || !documentIds.length) return new Map();
    const validIds = documentIds.filter(isObjectId);
    if (!validIds.length) return new Map();

    const rows = await VectorChunk.find({ user: userId, document: { $in: validIds } })
        .sort({ chunkIndex: 1 })
        .select('document fileName chunkIndex text start end page sheet embedding');

    const byDoc = new Map();
    for (const row of rows) {
        const docId = String(row.document);
        if (!byDoc.has(docId)) byDoc.set(docId, []);
        byDoc.get(docId).push({
            index: row.chunkIndex,
            text: row.text,
            start: row.start,
            end: row.end,
            page: row.page,
            sheet: row.sheet,
            embedding: row.embedding
        });
    }
    return byDoc;
};

/**
 * Remove vectors for a deleted document from MongoDB VectorChunk, Vectra disk index, and Qdrant.
 */
const deleteDocumentChunks = async ({ userId, documentId, env = process.env, fetchImpl = fetch }) => {
    if (isDatabaseConnected() && isObjectId(userId) && isObjectId(documentId)) {
        await VectorChunk.deleteMany({ user: userId, document: documentId });
    }

    const userFolder = path.join(getVectorDir(env), `u_${sanitizeSegment(userId)}`);
    if (fs.existsSync(userFolder)) {
        for (const entry of fs.readdirSync(userFolder)) {
            if (!entry.startsWith('d_')) continue;
            const dim = entry.slice(2);
            const lockKey = `${sanitizeSegment(userId)}:${dim}`;
            await withIndexLock(lockKey, async () => {
                const index = new LocalIndex(path.join(userFolder, entry));
                if (await index.isIndexCreated()) {
                    const items = await index.listItemsByMetadata({ documentId: String(documentId) });
                    if (items.length) await index.deleteItems(items.map(item => item.id));
                }
            });
        }
    }

    if (getDriver(env) === 'qdrant' && env.QDRANT_URL) {
        try {
            const baseUrl = env.QDRANT_URL.replace(/\/$/, '');
            const listRes = await fetchImpl(`${baseUrl}/collections`, { headers: qdrantHeaders(env) });
            if (listRes.ok) {
                const data = await listRes.json();
                const prefix = `${env.QDRANT_COLLECTION || 'docdash_chunks'}_`;
                for (const col of data?.result?.collections || []) {
                    if (!col.name?.startsWith(prefix)) continue;
                    await fetchImpl(`${baseUrl}/collections/${col.name}/points/delete?wait=true`, {
                        method: 'POST',
                        headers: qdrantHeaders(env),
                        body: JSON.stringify({
                            filter: { must: [{ key: 'userId', match: { value: String(userId) } }, { key: 'documentId', match: { value: String(documentId) } }] }
                        })
                    });
                }
            }
        } catch (err) {
            console.warn(`[VectorStore] Qdrant delete skipped: ${err.message}`);
        }
    }
};

module.exports = {
    deleteDocumentChunks,
    getDriver,
    getVectraIndex,
    hydrateVectraFromMongo,
    loadPersistedChunks,
    queryVectorChunks,
    upsertDocumentChunks
};
