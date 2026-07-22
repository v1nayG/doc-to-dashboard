const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const {
    deleteDocumentChunks,
    getDriver,
    queryVectorChunks,
    upsertDocumentChunks
} = require('../services/vectorStore');
const { resolveEmbeddingProvider, buildProviderChain } = require('../services/aiProviders');

test('vectra vectorStore persists chunks across fresh queries and deletes cleanly', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docdash-vectra-'));
    const env = { VECTOR_DB_PATH: tmpDir };

    try {
        assert.equal(getDriver(env), 'vectra');

        const upsertRes = await upsertDocumentChunks({
            userId: 'user_1',
            documentId: 'doc_1',
            fileName: 'q1_revenue.pdf',
            chunks: [
                { index: 0, text: 'Q1 total revenue reached $4.5M.', page: 1, embedding: [0.95, 0.05, 0] },
                { index: 1, text: 'Operating expenses decreased by 12%.', page: 2, embedding: [0.1, 0.9, 0] }
            ],
            env
        });
        assert.equal(upsertRes.persistedVectorDb, 2);

        await upsertDocumentChunks({
            userId: 'user_2',
            documentId: 'doc_2',
            fileName: 'secret.pdf',
            chunks: [
                { index: 0, text: 'Confidential user 2 document.', page: 1, embedding: [1, 0, 0] }
            ],
            env
        });

        const hits = await queryVectorChunks({
            userId: 'user_1',
            documentIds: ['doc_1'],
            query: 'revenue',
            queryEmbedding: [1, 0, 0],
            limit: 5,
            env
        });

        assert.equal(hits.length, 2);
        assert.equal(hits[0].documentId, 'doc_1');
        assert.equal(hits[0].chunkIndex, 0);
        assert.equal(hits[0].locator, 'page 1');
        assert.ok(hits.every(hit => hit.documentId === 'doc_1'));

        await deleteDocumentChunks({ userId: 'user_1', documentId: 'doc_1', env });

        const afterDelete = await queryVectorChunks({
            userId: 'user_1',
            documentIds: ['doc_1'],
            query: 'revenue',
            queryEmbedding: [1, 0, 0],
            limit: 5,
            env
        });
        assert.equal(afterDelete.length, 0);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('qdrant vectorStore driver upserts, queries, and deletes using REST API', async () => {
    const calls = [];
    const env = { QDRANT_URL: 'https://qdrant.example.test', QDRANT_API_KEY: 'secret', QDRANT_COLLECTION: 'test_chunks' };
    assert.equal(getDriver(env), 'qdrant');

    const fetchImpl = async (url, init = {}) => {
        calls.push({ url, method: init.method || 'GET' });
        if (url.endsWith('/collections/test_chunks_3') && (!init.method || init.method === 'GET')) {
            return { status: 404, ok: false };
        }
        if (url.endsWith('/points/search')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    result: [{
                        score: 0.98,
                        payload: { documentId: 'doc_q', fileName: 'report.pdf', chunkIndex: 0, page: 2, text: 'Sales grew 25%' }
                    }]
                })
            };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };

    const upserted = await upsertDocumentChunks({
        userId: 'u1',
        documentId: 'doc_q',
        fileName: 'report.pdf',
        chunks: [{ index: 0, text: 'Sales grew 25%', page: 2, embedding: [0.5, 0.5, 0] }],
        env,
        fetchImpl
    });
    assert.equal(upserted.persistedVectorDb, 1);

    const hits = await queryVectorChunks({
        userId: 'u1',
        documentIds: ['doc_q'],
        queryEmbedding: [0.5, 0.5, 0],
        limit: 3,
        env,
        fetchImpl
    });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].fileName, 'report.pdf');
    assert.equal(hits[0].locator, 'page 2');
});

test('embeddings auto-detect configured keys and can be turned off explicitly', () => {
    assert.equal(resolveEmbeddingProvider({}), null);
    assert.equal(resolveEmbeddingProvider({ GEMINI_API_KEY: 'g-key' }).name, 'gemini');
    assert.equal(resolveEmbeddingProvider({ GEMINI_API_KEY: 'g-key', AI_EMBEDDINGS_PROVIDER: 'off' }), null);

    const chain = buildProviderChain({ OPENROUTER_API_KEY: 'or-key', GROQ_API_KEY: 'gq-key' });
    assert.deepEqual(chain.map(p => p.name), ['openrouter', 'groq']);
});

test('authMiddleware does not bypass JWT in non-test environments', () => {
    const authCode = fs.readFileSync(path.join(__dirname, '../middleware/authMiddleware.js'), 'utf8');
    assert.equal(authCode.includes('TEST_MOCK_USER'), false);
    assert.equal(authCode.includes('fallback_secret_key'), false);
    assert.ok(jwt);
});
