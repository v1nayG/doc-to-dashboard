const mongoose = require('mongoose');

const vectorChunkSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    document: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
    fileName: { type: String, required: true },
    chunkIndex: { type: Number, required: true },
    text: { type: String, required: true },
    start: Number,
    end: Number,
    page: Number,
    sheet: String,
    embedding: { type: [Number], default: undefined },
    embeddingDim: { type: Number, default: 0 },
    embeddingModel: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
});

vectorChunkSchema.index({ user: 1, document: 1, chunkIndex: 1 }, { unique: true });
vectorChunkSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('VectorChunk', vectorChunkSchema);
