const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const SUPPORTED_PROVIDERS = new Set(['google', 'github']);
const EXCHANGE_CODE_TTL_MS = 60 * 1000;
const OAUTH_FETCH_TIMEOUT_MS = 15000;

// Short-lived, single-use exchange codes so long-lived JWTs never appear in URLs or browser history.
const pendingExchangeCodes = new Map();

const getJwtSecret = (env = process.env) => {
    if (!env.JWT_SECRET) {
        throw new Error('FATAL: JWT_SECRET environment variable is not defined');
    }
    return env.JWT_SECRET;
};

const getAllowedOrigins = (env = process.env) => (env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map(origin => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);

const resolveAllowedClientOrigin = (requestedOrigin, env = process.env) => {
    const allowed = getAllowedOrigins(env);
    const cleaned = String(requestedOrigin || '').trim().replace(/\/$/, '');
    if (cleaned && allowed.includes(cleaned)) return cleaned;
    return allowed[0] || 'http://localhost:5173';
};

const getProviderConfig = (provider, env = process.env) => {
    if (provider === 'google') {
        const clientId = env.GOOGLE_CLIENT_ID;
        const clientSecret = env.GOOGLE_CLIENT_SECRET;
        return clientId && clientSecret ? { clientId, clientSecret } : null;
    }
    if (provider === 'github') {
        const clientId = env.GITHUB_CLIENT_ID;
        const clientSecret = env.GITHUB_CLIENT_SECRET;
        return clientId && clientSecret ? { clientId, clientSecret } : null;
    }
    return null;
};

const getConfiguredProviders = (env = process.env) => ({
    google: Boolean(getProviderConfig('google', env)),
    github: Boolean(getProviderConfig('github', env))
});

const buildCallbackUrl = (req, provider, env = process.env) => {
    if (env.BACKEND_URL) {
        return `${env.BACKEND_URL.replace(/\/$/, '')}/api/auth/oauth/${provider}/callback`;
    }
    const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const protocol = forwardedProto || req.protocol || 'http';
    return `${protocol}://${req.get('host')}/api/auth/oauth/${provider}/callback`;
};

const createPkcePair = () => {
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    return { codeVerifier, codeChallenge };
};

const createOAuthState = ({ provider, clientOrigin, codeVerifier }, env = process.env) => {
    return jwt.sign(
        { provider, clientOrigin, codeVerifier, nonce: crypto.randomBytes(16).toString('hex') },
        getJwtSecret(env),
        { expiresIn: '10m' }
    );
};

const verifyOAuthState = (stateToken, expectedProvider, env = process.env) => {
    if (!stateToken) throw new Error('Missing OAuth state parameter');
    const decoded = jwt.verify(stateToken, getJwtSecret(env));
    if (decoded.provider !== expectedProvider) {
        throw new Error('OAuth state provider mismatch');
    }
    return decoded;
};

const pruneExpiredCodes = () => {
    const now = Date.now();
    for (const [code, entry] of pendingExchangeCodes) {
        if (entry.expiresAt <= now) pendingExchangeCodes.delete(code);
    }
};

const issueExchangeCode = (userId) => {
    pruneExpiredCodes();
    const code = crypto.randomBytes(32).toString('hex');
    pendingExchangeCodes.set(code, {
        userId: String(userId),
        expiresAt: Date.now() + EXCHANGE_CODE_TTL_MS
    });
    return code;
};

const consumeExchangeCode = (code) => {
    pruneExpiredCodes();
    if (typeof code !== 'string' || !code) return null;
    const entry = pendingExchangeCodes.get(code);
    if (!entry) return null;
    pendingExchangeCodes.delete(code);
    if (entry.expiresAt <= Date.now()) return null;
    return entry.userId;
};

const buildAuthorizationUrl = ({ provider, callbackUrl, state, codeChallenge, env = process.env }) => {
    const config = getProviderConfig(provider, env);
    if (!config) {
        throw new Error(`${provider} OAuth is not configured on the server`);
    }

    if (provider === 'google') {
        const params = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: callbackUrl,
            response_type: 'code',
            scope: 'openid email profile',
            state,
            code_challenge: codeChallenge,
            code_challenge_method: 'S256',
            access_type: 'online',
            prompt: 'select_account'
        });
        return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    }

    if (provider === 'github') {
        const params = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: callbackUrl,
            scope: 'read:user user:email',
            state
        });
        return `https://github.com/login/oauth/authorize?${params.toString()}`;
    }

    throw new Error(`Unsupported OAuth provider: ${provider}`);
};

const fetchWithTimeout = async (url, options = {}, fetchImpl = fetch) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OAUTH_FETCH_TIMEOUT_MS);
    try {
        return await fetchImpl(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
};

const fetchGoogleProfile = async ({ code, callbackUrl, codeVerifier, env = process.env, fetchImpl = fetch }) => {
    const config = getProviderConfig('google', env);
    const tokenRes = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: callbackUrl,
            grant_type: 'authorization_code',
            code_verifier: codeVerifier
        }).toString()
    }, fetchImpl);

    if (!tokenRes.ok) {
        throw new Error(`Google token exchange failed (HTTP ${tokenRes.status})`);
    }
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
        throw new Error('Google did not return an access token');
    }

    const userRes = await fetchWithTimeout('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
    }, fetchImpl);
    if (!userRes.ok) {
        throw new Error(`Google userinfo request failed (HTTP ${userRes.status})`);
    }

    const profile = await userRes.json();
    if (!profile.email || !profile.email_verified) {
        throw new Error('Google account email is missing or not verified');
    }

    return {
        provider: 'google',
        providerId: String(profile.sub),
        email: String(profile.email).toLowerCase().trim(),
        name: String(profile.name || profile.email.split('@')[0]).trim(),
        avatarUrl: String(profile.picture || '')
    };
};

const fetchGithubProfile = async ({ code, callbackUrl, env = process.env, fetchImpl = fetch }) => {
    const config = getProviderConfig('github', env);
    const tokenRes = await fetchWithTimeout('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
        },
        body: JSON.stringify({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            code,
            redirect_uri: callbackUrl
        })
    }, fetchImpl);

    if (!tokenRes.ok) {
        throw new Error(`GitHub token exchange failed (HTTP ${tokenRes.status})`);
    }
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
        throw new Error(tokenData.error_description || 'GitHub did not return an access token');
    }

    const ghHeaders = {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'DocDash-OAuth'
    };

    const [userRes, emailsRes] = await Promise.all([
        fetchWithTimeout('https://api.github.com/user', { headers: ghHeaders }, fetchImpl),
        fetchWithTimeout('https://api.github.com/user/emails', { headers: ghHeaders }, fetchImpl)
    ]);

    if (!userRes.ok) {
        throw new Error(`GitHub user request failed (HTTP ${userRes.status})`);
    }
    const ghUser = await userRes.json();

    let verifiedEmail = '';
    if (emailsRes.ok) {
        const emails = await emailsRes.json();
        const primaryVerified = (Array.isArray(emails) ? emails : []).find(e => e.primary && e.verified);
        const anyVerified = (Array.isArray(emails) ? emails : []).find(e => e.verified);
        verifiedEmail = primaryVerified?.email || anyVerified?.email || '';
    }
    if (!verifiedEmail) {
        throw new Error('GitHub account has no verified email address');
    }

    return {
        provider: 'github',
        providerId: String(ghUser.id),
        email: String(verifiedEmail).toLowerCase().trim(),
        name: String(ghUser.name || ghUser.login || verifiedEmail.split('@')[0]).trim(),
        avatarUrl: String(ghUser.avatar_url || '')
    };
};

const fetchOAuthProfile = async ({ provider, code, callbackUrl, codeVerifier, env = process.env, fetchImpl = fetch }) => {
    if (provider === 'google') {
        return fetchGoogleProfile({ code, callbackUrl, codeVerifier, env, fetchImpl });
    }
    if (provider === 'github') {
        return fetchGithubProfile({ code, callbackUrl, env, fetchImpl });
    }
    throw new Error(`Unsupported OAuth provider: ${provider}`);
};

const sanitizeUsernameBase = (name, email) => {
    const raw = (name || email.split('@')[0] || 'user')
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '')
        .slice(0, 18);
    return raw.length >= 3 ? raw : `${raw}user`.slice(0, 8);
};

const generateUniqueUsername = async (name, email) => {
    const base = sanitizeUsernameBase(name, email);
    const existingBase = await User.findOne({ username: base }).select('_id');
    if (!existingBase) return base;

    for (let attempt = 0; attempt < 6; attempt += 1) {
        const candidate = `${base}_${crypto.randomBytes(2).toString('hex')}`;
        const exists = await User.findOne({ username: candidate }).select('_id');
        if (!exists) return candidate;
    }
    return `${base}_${Date.now().toString(36)}`;
};

/**
 * Find an existing user by provider ID or verified email, linking the OAuth provider if needed,
 * or create a new passwordless OAuth user.
 */
const upsertOAuthUser = async (profile) => {
    const providerField = profile.provider === 'google' ? 'googleId' : 'githubId';
    let user = await User.findOne({
        $or: [
            { [providerField]: profile.providerId },
            { email: profile.email }
        ]
    });

    if (user) {
        let changed = false;
        if (!user[providerField]) {
            user[providerField] = profile.providerId;
            changed = true;
        }
        if (!user.avatarUrl && profile.avatarUrl) {
            user.avatarUrl = profile.avatarUrl;
            changed = true;
        }
        const providers = new Set(Array.isArray(user.authProviders) ? user.authProviders : []);
        if (!providers.has(profile.provider)) {
            providers.add(profile.provider);
            user.authProviders = [...providers];
            changed = true;
        }
        if (changed) await user.save();
        return user;
    }

    const username = await generateUniqueUsername(profile.name, profile.email);
    user = await User.create({
        username,
        email: profile.email,
        [providerField]: profile.providerId,
        avatarUrl: profile.avatarUrl,
        authProviders: [profile.provider]
    });
    return user;
};

module.exports = {
    SUPPORTED_PROVIDERS,
    buildAuthorizationUrl,
    buildCallbackUrl,
    consumeExchangeCode,
    createOAuthState,
    createPkcePair,
    fetchOAuthProfile,
    getConfiguredProviders,
    getProviderConfig,
    issueExchangeCode,
    resolveAllowedClientOrigin,
    upsertOAuthUser,
    verifyOAuthState
};
