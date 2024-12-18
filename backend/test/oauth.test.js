const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
    buildAuthorizationUrl,
    consumeExchangeCode,
    createOAuthState,
    createPkcePair,
    fetchOAuthProfile,
    getConfiguredProviders,
    issueExchangeCode,
    resolveAllowedClientOrigin,
    verifyOAuthState
} = require('../services/oauthService');

test('PKCE pair produces valid S256 challenge and verifier', () => {
    const { codeVerifier, codeChallenge } = createPkcePair();
    assert.ok(codeVerifier.length >= 43);
    const expected = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    assert.equal(codeChallenge, expected);
});

test('signed OAuth state verifies matching provider and rejects tampering', () => {
    const env = { JWT_SECRET: 'test-oauth-secret-key' };
    const state = createOAuthState({ provider: 'google', clientOrigin: 'http://localhost:5173', codeVerifier: 'abc' }, env);

    const decoded = verifyOAuthState(state, 'google', env);
    assert.equal(decoded.clientOrigin, 'http://localhost:5173');
    assert.equal(decoded.codeVerifier, 'abc');

    assert.throws(() => verifyOAuthState(state, 'github', env), /mismatch/);
    assert.throws(() => verifyOAuthState(`${state}tamper`, 'google', env));
});

test('resolveAllowedClientOrigin prevents open-redirect attacks', () => {
    const env = { CLIENT_URL: 'https://doc-to-dashboard.vercel.app,http://localhost:5173' };
    assert.equal(resolveAllowedClientOrigin('http://localhost:5173', env), 'http://localhost:5173');
    assert.equal(resolveAllowedClientOrigin('https://doc-to-dashboard.vercel.app/', env), 'https://doc-to-dashboard.vercel.app');
    assert.equal(resolveAllowedClientOrigin('https://evil-phishing.example', env), 'https://doc-to-dashboard.vercel.app');
});

test('one-time OAuth exchange code can only be consumed once', () => {
    const code = issueExchangeCode('user123');
    assert.equal(consumeExchangeCode(code), 'user123');
    assert.equal(consumeExchangeCode(code), null);
    assert.equal(consumeExchangeCode('nonexistent'), null);
});

test('Google authorization URL includes PKCE and state parameters', () => {
    const env = { GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsec' };
    assert.deepEqual(getConfiguredProviders(env), { google: true, github: false });

    const url = new URL(buildAuthorizationUrl({
        provider: 'google',
        callbackUrl: 'http://localhost:5000/api/auth/oauth/google/callback',
        state: 'signed-state',
        codeChallenge: 'challenge-123',
        env
    }));

    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('code_challenge'), 'challenge-123');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('state'), 'signed-state');
});

test('fetchOAuthProfile enforces verified email for Google and GitHub', async () => {
    const googleEnv = { GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsec' };
    const googleUnverified = await assert.rejects(
        fetchOAuthProfile({
            provider: 'google',
            code: 'auth-code',
            callbackUrl: 'http://localhost:5000/cb',
            codeVerifier: 'ver',
            env: googleEnv,
            fetchImpl: async url => {
                if (url.includes('oauth2.googleapis.com/token')) {
                    return { ok: true, json: async () => ({ access_token: 'tok' }) };
                }
                return { ok: true, json: async () => ({ sub: '1', email: 'a@b.com', email_verified: false }) };
            }
        }),
        /not verified/
    );
    assert.equal(googleUnverified, undefined);

    const ghEnv = { GITHUB_CLIENT_ID: 'ghid', GITHUB_CLIENT_SECRET: 'ghsec' };
    const ghProfile = await fetchOAuthProfile({
        provider: 'github',
        code: 'gh-code',
        callbackUrl: 'http://localhost:5000/cb',
        env: ghEnv,
        fetchImpl: async url => {
            if (url.includes('login/oauth/access_token')) {
                return { ok: true, json: async () => ({ access_token: 'gh-tok' }) };
            }
            if (url.endsWith('/user')) {
                return { ok: true, json: async () => ({ id: 42, login: 'v1nayG', name: 'Vinay G', avatar_url: 'https://a/b.png' }) };
            }
            return {
                ok: true,
                json: async () => ([
                    { email: 'unverified@x.com', primary: false, verified: false },
                    { email: 'vinay@example.com', primary: true, verified: true }
                ])
            };
        }
    });
    assert.equal(ghProfile.provider, 'github');
    assert.equal(ghProfile.providerId, '42');
    assert.equal(ghProfile.email, 'vinay@example.com');
});
