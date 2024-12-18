const jwt = require('jsonwebtoken');
const User = require('../models/User');
const {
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
} = require('../services/oauthService');

// Generate JWT
const generateToken = (id) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('FATAL: JWT_SECRET environment variable is not defined');
    }
    return jwt.sign({ id }, secret, {
        expiresIn: '30d',
    });
};

const formatAuthUser = (user, includeToken = true) => ({
    _id: user.id || user._id,
    username: user.username,
    email: user.email,
    avatarUrl: user.avatarUrl || '',
    authProviders: user.authProviders || ['local'],
    ...(includeToken ? { token: generateToken(user._id) } : {})
});

// @desc    Register new user
// @route   POST /api/auth/register
// @access  Public
const registerUser = async (req, res) => {
    try {
        const { username, email, password } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({ error: 'Please add all fields' });
        }

        const normalizedEmail = String(email).toLowerCase().trim();
        const userExists = await User.findOne({ $or: [{ email: normalizedEmail }, { username }] });

        if (userExists) {
            return res.status(400).json({ error: 'User already exists' });
        }

        const user = await User.create({
            username,
            email: normalizedEmail,
            password,
            authProviders: ['local']
        });

        if (user) {
            res.status(201).json(formatAuthUser(user));
        } else {
            res.status(400).json({ error: 'Invalid user data' });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// @desc    Authenticate a user
// @route   POST /api/auth/login
// @access  Public
const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;
        const normalizedEmail = String(email || '').toLowerCase().trim();

        const user = await User.findOne({ email: normalizedEmail }).select('+password');

        if (user && !user.password) {
            return res.status(401).json({
                error: 'This account uses Google or GitHub sign-in. Please continue with your social provider.'
            });
        }

        if (user && (await user.matchPassword(password))) {
            res.json(formatAuthUser(user));
        } else {
            res.status(401).json({ error: 'Invalid credentials' });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// @desc    Get user data
// @route   GET /api/auth/me
// @access  Private
const getMe = async (req, res) => {
    res.status(200).json(req.user);
};

// @desc    Report which OAuth providers are configured
// @route   GET /api/auth/providers
// @access  Public
const listOAuthProviders = (req, res) => {
    res.json(getConfiguredProviders());
};

// @desc    Redirect user to Google/GitHub OAuth consent screen
// @route   GET /api/auth/oauth/:provider
// @access  Public
const startOAuth = (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!SUPPORTED_PROVIDERS.has(provider)) {
        return res.status(400).json({ error: 'Unsupported OAuth provider' });
    }

    const clientOrigin = resolveAllowedClientOrigin(req.query.origin);
    if (!getProviderConfig(provider)) {
        const message = encodeURIComponent(`${provider} OAuth is not configured on the server.`);
        return res.redirect(`${clientOrigin}/?oauth_error=${message}`);
    }

    try {
        const { codeVerifier, codeChallenge } = createPkcePair();
        const callbackUrl = buildCallbackUrl(req, provider);
        const state = createOAuthState({ provider, clientOrigin, codeVerifier });
        const authUrl = buildAuthorizationUrl({ provider, callbackUrl, state, codeChallenge });
        res.redirect(authUrl);
    } catch (err) {
        const message = encodeURIComponent(err.message || 'Could not start OAuth flow');
        res.redirect(`${clientOrigin}/?oauth_error=${message}`);
    }
};

// @desc    Handle OAuth provider callback, upsert user, redirect with short-lived exchange code
// @route   GET /api/auth/oauth/:provider/callback
// @access  Public
const oauthCallback = async (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    const fallbackOrigin = resolveAllowedClientOrigin();

    if (!SUPPORTED_PROVIDERS.has(provider)) {
        return res.redirect(`${fallbackOrigin}/?oauth_error=${encodeURIComponent('Unsupported OAuth provider')}`);
    }

    let clientOrigin = fallbackOrigin;
    try {
        if (req.query.error) {
            throw new Error(req.query.error_description || req.query.error || 'OAuth authorization cancelled');
        }

        const statePayload = verifyOAuthState(req.query.state, provider);
        clientOrigin = resolveAllowedClientOrigin(statePayload.clientOrigin);

        const code = String(req.query.code || '');
        if (!code) throw new Error('Missing authorization code from provider');

        const callbackUrl = buildCallbackUrl(req, provider);
        const profile = await fetchOAuthProfile({
            provider,
            code,
            callbackUrl,
            codeVerifier: statePayload.codeVerifier
        });

        const user = await upsertOAuthUser(profile);
        const exchangeCode = issueExchangeCode(user._id);
        return res.redirect(`${clientOrigin}/?oauth_code=${encodeURIComponent(exchangeCode)}`);
    } catch (err) {
        console.error(`[OAuth ${provider}] callback failed:`, err.message);
        const message = encodeURIComponent(err.message || 'OAuth authentication failed');
        return res.redirect(`${clientOrigin}/?oauth_error=${message}`);
    }
};

// @desc    Exchange one-time OAuth code for JWT session
// @route   POST /api/auth/oauth/exchange
// @access  Public
const exchangeOAuthCode = async (req, res) => {
    try {
        const userId = consumeExchangeCode(req.body?.code);
        if (!userId) {
            return res.status(401).json({ error: 'Invalid or expired OAuth exchange code. Please sign in again.' });
        }

        const user = await User.findById(userId).select('-password');
        if (!user) {
            return res.status(404).json({ error: 'User account not found' });
        }

        res.json(formatAuthUser(user));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

module.exports = {
    registerUser,
    loginUser,
    getMe,
    listOAuthProviders,
    startOAuth,
    oauthCallback,
    exchangeOAuthCode
};
