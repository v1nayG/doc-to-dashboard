const express = require('express');
const cors = require('cors');
let helmet;
try {
    helmet = require('helmet');
} catch (e) {
    // helmet will be loaded once installed
}
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const path = require('path');
const dns = require('dns');
const { startKeepAlive } = require('./services/keepAliveService');
const { requestContext } = require('./middleware/requestContext');

dotenv.config();

// In local dev, force Node.js to use Google DNS if ISP blocks MongoDB SRV records
if (process.env.NODE_ENV !== 'production') {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
}

const app = express();
const PORT = process.env.PORT || 5000;
const defaultTrustProxy = process.env.NODE_ENV === 'production' ? 1 : 0;
app.set('trust proxy', Number.parseInt(process.env.TRUST_PROXY_HOPS, 10) || defaultTrustProxy);
app.disable('x-powered-by');
app.use(requestContext);

// ─── SECURITY HEADERS ──────────────────────────────────────────────────────────
if (helmet) {
    app.use(helmet({
        crossOriginResourcePolicy: { policy: "cross-origin" }
    }));
} else {
    // Built-in standard security headers fallback if helmet package is pending installation
    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-XSS-Protection', '1; mode=block');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        next();
    });
}

// ─── CORS ──────────────────────────────────────────────────────────────────────
// Only allow requests from the configured frontend origin
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map(o => o.trim());

app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (curl, Postman, mobile apps)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        callback(new Error(`CORS: origin '${origin}' is not allowed`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Content-Disposition', 'X-PowerBI-Project', 'X-PowerBI-Custom-Visual'],
}));

// Health checks (exempt from general rate limiter so Render health probes never receive 429)
app.get('/', (req, res) => {
    res.json({ status: 'Doc-to-Dashboard API is running 🚀' });
});

app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

app.get('/ready', (req, res) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    res.status(databaseConnected ? 200 : 503).json({
        status: databaseConnected ? 'ready' : 'not_ready',
        database: databaseConnected ? 'connected' : 'disconnected'
    });
});

const { authLimiter, uploadLimiter, generalLimiter } = require('./middleware/rateLimiter');

app.use(generalLimiter);

// ─── BODY PARSING ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// ─── ROUTES ────────────────────────────────────────────────────────────────────
app.use('/api/auth',    authLimiter,   require('./routes/auth'));
app.use('/api/upload',  uploadLimiter, require('./routes/upload'));
app.use('/api/history',                require('./routes/history'));
app.use('/api/chat',                   require('./routes/chat'));
app.use('/api/insights',               require('./routes/insights'));

// ─── MONGODB + SERVER START ────────────────────────────────────────────────────
const connectMongoWithRetry = async (attempt = 1) => {
    if (!process.env.MONGODB_URI || process.env.MONGODB_URI.includes('<username>')) {
        console.log('⚠️  No MongoDB URI — running without database (history disabled)');
        return;
    }

    try {
        await mongoose.connect(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 10000,
            connectTimeoutMS: 10000,
        });
        console.log('✅ MongoDB connected');
    } catch (err) {
        console.warn(`⚠️  MongoDB connection failed (attempt ${attempt}) — retrying in 15s:`, err.message);
        setTimeout(() => connectMongoWithRetry(attempt + 1), 15000).unref();
    }
};

const startServer = async () => {
    app.listen(PORT, () => {
        console.log(`🚀 Server running on http://localhost:${PORT}`);
        console.log(`🔒 CORS allowed origins: ${allowedOrigins.join(', ')}`);
    });
    startKeepAlive();
    await connectMongoWithRetry();
};

startServer();

// ─── GLOBAL ERROR HANDLERS ─────────────────────────────────────────────────────
process.on('uncaughtException', (err) => {
    console.error('💥 Uncaught Exception:', err.message);
    console.error(err.stack);
});

process.on('unhandledRejection', (reason) => {
    console.error('💥 Unhandled Rejection:', reason);
});
