const OPENROUTER_FREE_MODELS = [
    'meta/muse-ember-1.1:free',
    'nvidia/nemotron-3.5-super-vl:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'google/gemma-4-31b-it:free',
    'google/gemma-4-26b-a4b-it:free',
    'openrouter/free'
];

const GROQ_FALLBACK_MODELS = [
    'qwen/qwen3.8-27b',
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b'
];

const PROVIDERS = {
    openrouter: {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        key: 'OPENROUTER_API_KEY',
        model: 'OPENROUTER_MODEL',
        defaultModel: OPENROUTER_FREE_MODELS[0]
    },
    groq: {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        key: 'GROQ_API_KEY',
        model: 'GROQ_MODEL',
        defaultModel: GROQ_FALLBACK_MODELS[0]
    },
    gemini: {
        url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        key: 'GEMINI_API_KEY',
        model: 'GEMINI_MODEL',
        defaultModel: 'gemini-2.5-flash'
    },
    openai: {
        url: 'https://api.openai.com/v1/chat/completions',
        key: 'OPENAI_API_KEY',
        model: 'OPENAI_MODEL',
        defaultModel: 'gpt-4o-mini'
    }
};

// In-memory circuit breaker + dynamic model discovery cache
const MODEL_COOLDOWN_MS = 10 * 60 * 1000;
const DISCOVERY_TTL_MS = 6 * 60 * 60 * 1000;
const modelCooldowns = new Map();
let discoveredOpenRouterCache = { fetchedAt: 0, models: [] };

const isModelCoolingDown = modelName => {
    const until = modelCooldowns.get(modelName);
    if (!until) return false;
    if (Date.now() >= until) {
        modelCooldowns.delete(modelName);
        return false;
    }
    return true;
};

const markModelCooldown = (modelName, status) => {
    // Cool down deprecated (404) or rate-limited (429) models so subsequent calls skip them fast.
    if (status === 404 || status === 429 || status === 402 || status >= 500) {
        modelCooldowns.set(modelName, Date.now() + MODEL_COOLDOWN_MS);
    }
};

const discoverOpenRouterFreeModels = async (env = process.env) => {
    if (env.AI_DYNAMIC_MODELS === 'off' || env.NODE_ENV === 'test') return [];
    if (Date.now() - discoveredOpenRouterCache.fetchedAt < DISCOVERY_TTL_MS && discoveredOpenRouterCache.models.length) {
        return discoveredOpenRouterCache.models;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const res = await fetch('https://openrouter.ai/api/v1/models', { signal: controller.signal });
        if (!res.ok) return discoveredOpenRouterCache.models;
        const payload = await res.json();
        const live = (Array.isArray(payload?.data) ? payload.data : [])
            .filter(m =>
                m?.id &&
                (m.id.endsWith(':free') || m.id === 'openrouter/free') &&
                !m.id.includes('lyria') &&
                !m.id.includes('toolcall') &&
                (m.supported_parameters || []).includes('response_format')
            )
            .sort((a, b) => {
                const aStruct = (a.supported_parameters || []).includes('structured_outputs') ? 1 : 0;
                const bStruct = (b.supported_parameters || []).includes('structured_outputs') ? 1 : 0;
                if (bStruct !== aStruct) return bStruct - aStruct;
                return (b.context_length || 0) - (a.context_length || 0);
            })
            .map(m => m.id)
            .slice(0, 8);

        if (live.length) {
            discoveredOpenRouterCache = { fetchedAt: Date.now(), models: live };
        }
        return live;
    } catch {
        return discoveredOpenRouterCache.models;
    } finally {
        clearTimeout(timer);
    }
};

const clampInteger = (value, fallback, min, max) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

const getOpenRouterModels = (env = process.env) => {
    if (env.AI_FALLBACK_MODELS) {
        return env.AI_FALLBACK_MODELS.split(',').map(m => m.trim()).filter(Boolean);
    }
    if (env.OPENROUTER_MODEL) {
        return [...new Set([env.OPENROUTER_MODEL.trim(), ...OPENROUTER_FREE_MODELS])];
    }
    return OPENROUTER_FREE_MODELS;
};

const resolveProvider = (name, env = process.env) => {
    const providerName = String(name || '').trim().toLowerCase();
    const definition = PROVIDERS[providerName];
    if (!definition || !env[definition.key]) return null;

    let models;
    if (providerName === 'openrouter') {
        models = getOpenRouterModels(env);
    } else if (providerName === 'groq') {
        models = env[definition.model]
            ? [...new Set([env[definition.model].trim(), ...GROQ_FALLBACK_MODELS])]
            : GROQ_FALLBACK_MODELS;
    }

    return {
        name: providerName,
        url: definition.url,
        apiKey: env[definition.key],
        model: env[definition.model] || definition.defaultModel,
        ...(models ? { models } : {})
    };
};

const buildProviderChain = (env = process.env) => {
    const primary = String(env.AI_PRIMARY_PROVIDER || 'openrouter').toLowerCase();
    const fallback = String(env.AI_FALLBACK_PROVIDER || 'groq').toLowerCase();
    const defaults = ['openrouter', 'groq', 'gemini', 'openai'];
    return [...new Set([primary, fallback, ...defaults])]
        .filter(Boolean)
        .map(name => resolveProvider(name, env))
        .filter(Boolean);
};

const isRetryableStatus = status => status === 404 || status === 408 || status === 429 || status >= 500;
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

const requestSingleModel = async (provider, modelName, messages, options = {}) => {
    const fetchImpl = options.fetchImpl || fetch;
    const timeoutMs = clampInteger(options.timeoutMs ?? process.env.AI_REQUEST_TIMEOUT_MS, 45000, 1000, 120000);
    const retries = clampInteger(options.retries ?? process.env.AI_RETRIES, 1, 0, 2);
    const retryDelayMs = options.retryDelayMs ?? 250;
    // Reasoning models consume output tokens on chain-of-thought before emitting JSON content.
    const maxTokens = Math.max(options.maxTokens || 4096, 1024);
    let lastError;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const headers = {
                Authorization: `Bearer ${provider.apiKey}`,
                'Content-Type': 'application/json'
            };
            if (provider.name === 'openrouter') {
                headers['HTTP-Referer'] = 'https://github.com/v1nayG/doc-to-dashboard';
                headers['X-Title'] = 'DocDash';
            }

            const response = await fetchImpl(provider.url, {
                method: 'POST',
                headers,
                signal: controller.signal,
                body: JSON.stringify({
                    model: modelName,
                    max_tokens: maxTokens,
                    temperature: options.temperature ?? 0.2,
                    messages,
                    response_format: options.jsonMode === false ? undefined : { type: 'json_object' }
                })
            });

            if (!response.ok) {
                const error = new Error(`${provider.name} (${modelName}) returned HTTP ${response.status}`);
                error.status = response.status;
                error.retryable = isRetryableStatus(response.status);
                throw error;
            }

            const payload = await response.json();
            const content = payload?.choices?.[0]?.message?.content?.trim();
            if (!content) throw new Error(`${provider.name} (${modelName}) returned an empty response`);
            const usage = payload?.usage
                ? {
                    promptTokens: Number(payload.usage.prompt_tokens) || 0,
                    completionTokens: Number(payload.usage.completion_tokens) || 0,
                    totalTokens: Number(payload.usage.total_tokens) || 0
                }
                : null;
            return { content, provider: provider.name, model: modelName, usage };
        } catch (error) {
            lastError = error.name === 'AbortError'
                ? new Error(`${provider.name} (${modelName}) timed out after ${timeoutMs}ms`)
                : error;
            const retryable = error.name === 'AbortError' || error.retryable || !error.status;
            if (!retryable || attempt >= retries) break;
            if (retryDelayMs > 0) await wait(retryDelayMs * (attempt + 1));
        } finally {
            clearTimeout(timeout);
        }
    }

    throw lastError;
};

const getCandidateModels = async (provider, options = {}) => {
    if (options.fetchImpl) return [provider.model];
    const baseModels = Array.isArray(provider.models) && provider.models.length ? provider.models : [provider.model];
    let merged = baseModels;

    if (provider.name === 'openrouter' && !(options.env || process.env).AI_FALLBACK_MODELS) {
        const discovered = await discoverOpenRouterFreeModels(options.env || process.env);
        if (discovered.length) {
            merged = [...new Set([...baseModels, ...discovered])];
        }
    }

    const healthy = merged.filter(m => !isModelCoolingDown(`${provider.name}:${m}`));
    return healthy.length ? healthy : merged;
};

const requestProvider = async (provider, messages, options = {}) => {
    const models = await getCandidateModels(provider, options);

    let lastError;
    for (const modelName of models) {
        try {
            return await requestSingleModel(provider, modelName, messages, options);
        } catch (error) {
            lastError = error;
            markModelCooldown(`${provider.name}:${modelName}`, error.status);
            if (models.length > 1) {
                console.warn(`[AI] ${provider.name} model ${modelName} failed: ${error.message}`);
            }
            if (error.status === 401 || error.status === 403) break;
        }
    }
    throw lastError;
};

const generateWithFallback = async (messages, options = {}) => {
    const chain = options.chain || buildProviderChain(options.env || process.env);
    if (chain.length === 0) {
        throw new Error('No AI provider is configured. Set a provider API key in backend/.env.');
    }

    const errors = [];
    for (const provider of chain) {
        try {
            const models = await getCandidateModels(provider, options);
            let providerLastErr;
            for (const modelName of models) {
                try {
                    const result = await requestSingleModel(provider, modelName, messages, options);
                    if (options.validate) await options.validate(result.content);
                    return result;
                } catch (err) {
                    providerLastErr = err;
                    markModelCooldown(`${provider.name}:${modelName}`, err.status);
                    if (models.length > 1) {
                        console.warn(`[AI] ${provider.name} model ${modelName} failed: ${err.message}`);
                    }
                    if (err.status === 401 || err.status === 403) break;
                }
            }
            throw providerLastErr;
        } catch (error) {
            errors.push(`${provider.name}: ${error.message}`);
            console.warn(`AI provider ${provider.name} failed: ${error.message}`);
        }
    }

    throw new Error(`All configured AI providers failed. ${errors.join('; ')}`);
};

const EMBEDDING_DEFAULTS = {
    gemini: 'gemini-embedding-001',
    openai: 'text-embedding-3-small',
    openrouter: 'openai/text-embedding-3-small'
};

const resolveEmbeddingProvider = (env = process.env) => {
    const explicit = String(env.AI_EMBEDDINGS_PROVIDER || '').trim().toLowerCase();
    if (explicit === 'off' || explicit === 'none' || explicit === 'false') return null;

    const candidates = explicit && EMBEDDING_DEFAULTS[explicit]
        ? [explicit]
        : ['gemini', 'openai', 'openrouter'];

    for (const name of candidates) {
        const provider = resolveProvider(name, env);
        if (!provider) continue;
        return {
            ...provider,
            url: provider.url.replace(/\/chat\/completions$/, '/embeddings'),
            model: (explicit === name && env.AI_EMBEDDINGS_MODEL) ? env.AI_EMBEDDINGS_MODEL : EMBEDDING_DEFAULTS[name]
        };
    }
    return null;
};

const resolveEmbeddingChain = (env = process.env) => {
    const explicit = String(env.AI_EMBEDDINGS_PROVIDER || '').trim().toLowerCase();
    if (explicit === 'off' || explicit === 'none' || explicit === 'false') return [];

    const order = explicit && EMBEDDING_DEFAULTS[explicit]
        ? [explicit, ...['gemini', 'openai', 'openrouter'].filter(n => n !== explicit)]
        : ['gemini', 'openai', 'openrouter'];

    return order
        .map(name => {
            const provider = resolveProvider(name, env);
            if (!provider) return null;
            return {
                ...provider,
                url: provider.url.replace(/\/chat\/completions$/, '/embeddings'),
                model: (explicit === name && env.AI_EMBEDDINGS_MODEL) ? env.AI_EMBEDDINGS_MODEL : EMBEDDING_DEFAULTS[name]
            };
        })
        .filter(Boolean);
};

const embeddingsEnabled = (env = process.env) => resolveEmbeddingProvider(env) !== null;

const embedBatchWithProvider = async (provider, texts, options = {}) => {
    const fetchImpl = options.fetchImpl || fetch;
    const timeoutMs = clampInteger(options.timeoutMs ?? process.env.AI_REQUEST_TIMEOUT_MS, 45000, 1000, 120000);
    const batchSize = 64;
    const vectors = [];

    for (let start = 0; start < texts.length; start += batchSize) {
        const batch = texts.slice(start, start + batchSize).map(text => text.slice(0, 8000));
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetchImpl(provider.url, {
                method: 'POST',
                headers: { Authorization: `Bearer ${provider.apiKey}`, 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({ model: provider.model, input: batch })
            });
            if (!response.ok) throw new Error(`${provider.name} embeddings returned HTTP ${response.status}`);
            const payload = await response.json();
            const data = Array.isArray(payload?.data) ? payload.data : [];
            if (data.length !== batch.length) throw new Error(`${provider.name} embeddings returned ${data.length} vectors for ${batch.length} inputs`);
            data.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
            for (const item of data) vectors.push(item.embedding.map(Number));
        } finally {
            clearTimeout(timeout);
        }
    }

    return vectors;
};

// Returns null when embeddings are not configured or all configured providers fail, so callers fall back to lexical retrieval.
const embedTexts = async (texts, options = {}) => {
    if (!texts.length) return null;
    const chain = options.provider ? [options.provider] : resolveEmbeddingChain(options.env || process.env);
    if (!chain.length) return null;

    let lastError;
    for (const provider of chain) {
        try {
            return await embedBatchWithProvider(provider, texts, options);
        } catch (err) {
            lastError = err;
            console.warn(`[Embeddings] ${provider.name} failed: ${err.message}`);
        }
    }
    if (options.throwOnError && lastError) throw lastError;
    return null;
};

module.exports = {
    GROQ_FALLBACK_MODELS,
    OPENROUTER_FREE_MODELS,
    buildProviderChain,
    discoverOpenRouterFreeModels,
    embedTexts,
    embeddingsEnabled,
    generateWithFallback,
    requestProvider,
    resolveEmbeddingChain,
    resolveEmbeddingProvider,
    resolveProvider
};
