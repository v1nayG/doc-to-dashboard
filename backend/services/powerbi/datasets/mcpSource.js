const dns = require('dns');
const net = require('net');
const { locateRecords, toTabular } = require('./jsonSource');

const PROTOCOL_VERSION = '2025-06-18';
const DEFAULT_TIMEOUT_MS = 60000;
const DEFAULT_MAX_PAGES = 10000;
const DEFAULT_PAGE_SIZE = 1000;
const MAX_RETRIES = 2;
const BLOCKED_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal', 'localhost']);

const getPath = (obj, dotPath) => {
  if (!dotPath) return undefined;
  return String(dotPath)
    .split('.')
    .filter(Boolean)
    .reduce((acc, key) => (acc === null || acc === undefined ? undefined : acc[key]), obj);
};

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

/**
 * True for loopback, link-local, RFC1918/ULA, CGNAT, unspecified and IPv4-mapped equivalents.
 */
function isPrivateAddress(address) {
  let ip = String(address || '').trim().toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) ip = mapped[1];
  const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    ip = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    const inRange = (cidr, bits) => (n >>> (32 - bits)) === (ipv4ToInt(cidr) >>> (32 - bits));
    return (
      inRange('0.0.0.0', 8) || inRange('10.0.0.0', 8) || inRange('100.64.0.0', 10) || inRange('127.0.0.0', 8) ||
      inRange('169.254.0.0', 16) || inRange('172.16.0.0', 12) || inRange('192.168.0.0', 16) || n >= ipv4ToInt('224.0.0.0')
    );
  }
  if (net.isIPv6(ip)) {
    return ip === '::' || ip === '::1' || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip);
  }
  return false;
}

/**
 * Outbound MCP calls are limited to hosts listed in MCP_ALLOWED_HOSTS. "*" allows any
 * public host; private, loopback and link-local destinations are rejected after DNS
 * resolution in that mode. Unset means MCP sources are disabled.
 */
function assertAllowedMcpUrl(rawUrl, allowedHosts = process.env.MCP_ALLOWED_HOSTS) {
  let url;
  try {
    url = new URL(String(rawUrl));
  } catch {
    throw new Error('MCP server URL is invalid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('MCP server URL must use http or https.');
  }
  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || (isPrivateAddress(host) && !explicitlyAllowed(host, allowedHosts))) {
    throw new Error('MCP server host is not allowed.');
  }

  const list = parseAllowedHosts(allowedHosts);
  if (list.length === 0) {
    throw new Error('MCP dataset sources are disabled. Set MCP_ALLOWED_HOSTS to enable them.');
  }
  if (!list.includes('*') && !explicitlyAllowed(host, allowedHosts)) {
    throw new Error(`MCP server host "${host}" is not in MCP_ALLOWED_HOSTS.`);
  }
  return url;
}

function parseAllowedHosts(allowedHosts) {
  return String(allowedHosts || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function explicitlyAllowed(host, allowedHosts) {
  return parseAllowedHosts(allowedHosts).some((entry) => entry !== '*' && (host === entry || host.endsWith(`.${entry}`)));
}

/**
 * Wildcard mode resolves the hostname and refuses private/internal destinations so an
 * attacker cannot point the exporter at internal services via DNS.
 */
async function assertResolvesToPublicAddress(url, allowedHosts) {
  const host = url.hostname.toLowerCase();
  if (explicitlyAllowed(host, allowedHosts)) return;
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error('MCP server host is not allowed.');
    return;
  }
  const records = await dns.promises.lookup(host, { all: true, verbatim: true });
  if (records.some((r) => isPrivateAddress(r.address))) {
    throw new Error('MCP server host resolves to a private address and is not allowed.');
  }
}

function parseSseJson(text) {
  const payloads = [];
  for (const block of String(text).split(/\n\n+/)) {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n');
    if (!data) continue;
    try {
      payloads.push(JSON.parse(data));
    } catch {
      // ignore non-JSON events (keep-alives, comments)
    }
  }
  return payloads;
}

function createMcpClient({ url, headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch }) {
  let sessionId = null;
  let nextId = 1;

  const post = async (body, { expectResponse = true } = {}) => {
    for (let attempt = 0; ; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': PROTOCOL_VERSION,
            ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
            ...headers,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
          // Never follow redirects: the allowlist was checked for the original URL only.
          redirect: 'manual',
        });
        const newSession = res.headers.get('mcp-session-id');
        if (newSession) sessionId = newSession;

        if (res.status >= 300 && res.status < 400) {
          throw new Error('MCP server attempted a redirect, which is not allowed.');
        }
        if (res.status === 429 || res.status >= 500) {
          if (attempt < MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
            continue;
          }
          throw new Error(`MCP server returned HTTP ${res.status}`);
        }
        if (!res.ok) throw new Error(`MCP server returned HTTP ${res.status}`);
        if (!expectResponse || res.status === 202) return null;

        const contentType = res.headers.get('content-type') || '';
        const text = await res.text();
        let messages;
        try {
          messages = contentType.includes('text/event-stream') ? parseSseJson(text) : [JSON.parse(text)];
        } catch {
          throw new Error('MCP server returned a non-JSON response.');
        }
        const reply = messages.find((m) => m && m.id === body.id) || messages.find((m) => m && ('result' in m || 'error' in m));
        if (!reply) throw new Error('MCP server returned no JSON-RPC response.');
        if (reply.error) throw new Error(`MCP error ${reply.error.code}: ${reply.error.message}`);
        return reply.result;
      } finally {
        clearTimeout(timer);
      }
    }
  };

  const request = (method, params) => post({ jsonrpc: '2.0', id: nextId++, method, params });
  const notify = (method, params) => post({ jsonrpc: '2.0', method, params }, { expectResponse: false });

  return {
    async initialize() {
      const result = await request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'docdash-powerbi-exporter', version: '1.0.0' },
      });
      await notify('notifications/initialized', {});
      return result;
    },
    listTools: () => request('tools/list', {}),
    callTool: (name, args) => request('tools/call', { name, arguments: args || {} }),
    get sessionId() {
      return sessionId;
    },
  };
}

/**
 * Extracts tabular records from a tools/call result: structuredContent first,
 * then the first JSON-parsable text content block.
 */
function extractToolPayload(result) {
  if (!result || typeof result !== 'object') return null;
  if (result.isError) {
    const msg = Array.isArray(result.content) ? result.content.map((c) => c?.text).filter(Boolean).join(' ') : '';
    throw new Error(`MCP tool reported an error${msg ? `: ${msg.slice(0, 300)}` : ''}`);
  }
  if (result.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent;
  for (const block of Array.isArray(result.content) ? result.content : []) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      try {
        return JSON.parse(block.text);
      } catch {
        // keep looking
      }
    }
  }
  return null;
}

/**
 * Generic MCP dataset source: repeatedly calls one tool, following cursor or
 * offset pagination, and streams the records it returns.
 *
 * descriptor = {
 *   url, headers?, tool, arguments?,
 *   rowsPath?,                                   // dot path to the records array
 *   pagination?: {
 *     mode: 'cursor' | 'offset' | 'none',
 *     cursorArgument?, cursorPath?,              // cursor mode
 *     offsetArgument?, limitArgument?, pageSize? // offset mode
 *     maxPages?, maxRows?
 *   }
 * }
 */
function createMcpSource(descriptor, { fetchImpl, allowedHosts = process.env.MCP_ALLOWED_HOSTS } = {}) {
  const url = assertAllowedMcpUrl(descriptor.url, allowedHosts);
  const tool = String(descriptor.tool || '').trim();
  if (!tool) throw new Error('MCP dataset source requires a tool name.');

  const pagination = descriptor.pagination && typeof descriptor.pagination === 'object' ? descriptor.pagination : {};
  const mode = ['cursor', 'offset', 'none'].includes(pagination.mode) ? pagination.mode : 'none';
  const maxPages = Math.max(1, Math.min(DEFAULT_MAX_PAGES, Number.parseInt(pagination.maxPages, 10) || DEFAULT_MAX_PAGES));
  const maxRows = Number.parseInt(pagination.maxRows, 10) > 0 ? Number.parseInt(pagination.maxRows, 10) : Infinity;
  const pageSize = Math.max(1, Number.parseInt(pagination.pageSize, 10) || DEFAULT_PAGE_SIZE);
  const baseArgs = descriptor.arguments && typeof descriptor.arguments === 'object' ? descriptor.arguments : {};

  return {
    kind: 'mcp',
    format: 'mcp',
    name: descriptor.name || `${url.host}:${tool}`,
    async open() {
      await assertResolvesToPublicAddress(url, allowedHosts);
      const client = createMcpClient({ url: url.toString(), headers: descriptor.headers || {}, fetchImpl });
      await client.initialize();

      async function* records() {
        let cursor = null;
        let offset = 0;
        let emitted = 0;
        for (let page = 0; page < maxPages && emitted < maxRows; page += 1) {
          const args = { ...baseArgs };
          if (mode === 'cursor') {
            if (cursor) args[pagination.cursorArgument || 'cursor'] = cursor;
            if (pagination.pageSizeArgument) args[pagination.pageSizeArgument] = pageSize;
          } else if (mode === 'offset') {
            args[pagination.offsetArgument || 'offset'] = offset;
            args[pagination.limitArgument || 'limit'] = pageSize;
          }

          const payload = extractToolPayload(await client.callTool(tool, args));
          const rows = descriptor.rowsPath ? getPath(payload, descriptor.rowsPath) : locateRecords(payload);
          const list = Array.isArray(rows) ? rows : [];
          for (const record of list) {
            if (emitted >= maxRows) return;
            emitted += 1;
            yield record;
          }

          if (mode === 'cursor') {
            cursor = getPath(payload, pagination.cursorPath || 'nextCursor');
            if (!cursor) return;
          } else if (mode === 'offset') {
            if (list.length < pageSize) return;
            offset += list.length;
          } else {
            return;
          }
        }
      }

      return toTabular(records());
    },
  };
}

module.exports = { assertAllowedMcpUrl, createMcpClient, createMcpSource, extractToolPayload, isPrivateAddress, parseSseJson };
