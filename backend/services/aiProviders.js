const OPENROUTER_FREE_MODELS = [
    'meta-llama/llama-3.3-70b-instruct:free',
    'google/gemini-2.0-flash-exp:free',
    'qwen/qwen-2.5-72b-instruct:free',
    'openrouter/free',
    'meta-llama/llama-3.1-8b-instruct:free'
];

const PROVIDERS = {
    openrouter: {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        key: 'OPENROUTER_API_KEY',
        model: 'OPENROUTER_MODEL',
        defaultModel: OPENROUTER_FREE_MODELS[0]
    },
    openai: {
        url: 'https://api.openai.com/v1/chat/completions',
        key: 'OPENAI_API_KEY',
        model: 'OPENAI_MODEL',
        defaultModel: 'gpt-4o-mini'
    },
    groq: {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        key: 'GROQ_API_KEY',
        model: 'GROQ_MODEL',
        defaultModel: 'llama-3.3-70b-versatile'
    },
    gemini: {
        url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        key: 'GEMINI_API_KEY',
        model: 'GEMINI_MODEL',
        defaultModel: 'gemini-2.5-flash'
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

    const models = providerName === 'openrouter' ? getOpenRouterModels(env) : undefined;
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
                    max_tokens: options.maxTokens || 4096,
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

const requestProvider = async (provider, messages, options = {}) => {
    const models = Array.isArray(provider.models) && provider.models.length && !options.fetchImpl
        ? provider.models
        : [provider.model];

    let lastError;
    for (const modelName of models) {
        try {
            return await requestSingleModel(provider, modelName, messages, options);
        } catch (error) {
            lastError = error;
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
            const models = Array.isArray(provider.models) && provider.models.length && !options.fetchImpl
                ? provider.models
                : [provider.model];
            let providerLastErr;
            for (const modelName of models) {
                try {
                    const result = await requestSingleModel(provider, modelName, messages, options);
                    if (options.validate) await options.validate(result.content);
                    return result;
                } catch (err) {
                    providerLastErr = err;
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
    OPENROUTER_FREE_MODELS,
    buildProviderChain,
    embedTexts,
    embeddingsEnabled,
    generateWithFallback,
    requestProvider,
    resolveEmbeddingChain,
    resolveEmbeddingProvider,
    resolveProvider
};
