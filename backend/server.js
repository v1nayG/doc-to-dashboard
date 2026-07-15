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

dotenv.config();

// In local dev, force Node.js to use Google DNS if ISP blocks MongoDB SRV records
if (process.env.NODE_ENV !== 'production') {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
}

const app = express();
const PORT = process.env.PORT || 5000;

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
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
}));

const { authLimiter, uploadLimiter, generalLimiter } = require('./middleware/rateLimiter');

app.use(generalLimiter);

// ─── BODY PARSING ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// ─── ROUTES ────────────────────────────────────────────────────────────────────
app.use('/api/auth',    authLimiter,   require('./routes/auth'));
app.use('/api/upload',  uploadLimiter, require('./routes/upload'));
app.use('/api/history',                require('./routes/history'));

// Health check
app.get('/', (req, res) => {
    res.json({ status: 'Doc-to-Dashboard API is running 🚀' });
});

// ─── MONGODB + SERVER START ────────────────────────────────────────────────────
const startServer = async () => {
    app.listen(PORT, () => {
        console.log(`🚀 Server running on http://localhost:${PORT}`);
        console.log(`🔒 CORS allowed origins: ${allowedOrigins.join(', ')}`);
    });

    if (process.env.MONGODB_URI && !process.env.MONGODB_URI.includes('<username>')) {
        try {
            await mongoose.connect(process.env.MONGODB_URI, {
                serverSelectionTimeoutMS: 5000,
                connectTimeoutMS: 5000,
            });
            console.log('✅ MongoDB connected');
        } catch (err) {
            console.warn('⚠️  MongoDB connection failed — running without database (history & auth disabled)');
            console.warn('   Reason:', err.message);
        }
    } else {
        console.log('⚠️  No MongoDB URI — running without database (history disabled)');
    }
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
