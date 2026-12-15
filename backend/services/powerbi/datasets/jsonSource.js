const fs = require('fs');
const readline = require('readline');

const SCHEMA_SAMPLE_ROWS = 500;

function flattenRecord(value, prefix = '', out = {}) {
  if (value === null || value === undefined) return out;
  if (typeof value !== 'object' || value instanceof Date || Array.isArray(value)) {
    out[prefix || 'value'] = Array.isArray(value) ? JSON.stringify(value) : value;
    return out;
  }
  for (const [key, child] of Object.entries(value)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === 'object' && !Array.isArray(child) && !(child instanceof Date)) {
      flattenRecord(child, nextKey, out);
    } else {
      out[nextKey] = Array.isArray(child) ? JSON.stringify(child) : child;
    }
  }
  return out;
}

/**
 * Locates the tabular payload inside a parsed JSON document: a top-level array,
 * or the first array-valued property (e.g. { rows: [...] }, { data: [...] }).
 */
function locateRecords(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    for (const key of ['rows', 'data', 'items', 'records', 'results', 'values']) {
      if (Array.isArray(parsed[key])) return parsed[key];
    }
    const firstArray = Object.values(parsed).find((v) => Array.isArray(v));
    if (firstArray) return firstArray;
    return [parsed];
  }
  return [];
}

/**
 * Converts a stream of heterogeneous records into header + row arrays.
 * Headers are the ordered union of keys across the first `SCHEMA_SAMPLE_ROWS` records.
 */
async function toTabular(records) {
  const iterator = records[Symbol.asyncIterator] ? records[Symbol.asyncIterator]() : records[Symbol.iterator]();
  const sample = [];
  const headers = [];
  const headerSet = new Set();

  const noteKeys = (flat) => {
    for (const key of Object.keys(flat)) {
      if (!headerSet.has(key)) {
        headerSet.add(key);
        headers.push(key);
      }
    }
  };

  while (sample.length < SCHEMA_SAMPLE_ROWS) {
    const { value, done } = await iterator.next();
    if (done) break;
    const flat = flattenRecord(value);
    noteKeys(flat);
    sample.push(flat);
  }

  const toRow = (flat) => headers.map((h) => (flat[h] === undefined ? '' : flat[h]));

  async function* rows() {
    try {
      for (const flat of sample) yield toRow(flat);
      for (;;) {
        const { value, done } = await iterator.next();
        if (done) break;
        yield toRow(flattenRecord(value));
      }
    } finally {
      // Propagate early termination (preview/dry-run, errors) to the underlying record source.
      if (typeof iterator.return === 'function') await iterator.return();
    }
  }

  return { headers, rows: rows() };
}

/**
 * Streams newline-delimited JSON (.ndjson / .jsonl) one record at a time, or
 * parses a regular .json document (bounded by the upload size cap).
 */
function createJsonSource({ filePath, name, format }) {
  const resolvedFormat = format || (/\.(ndjson|jsonl)$/i.test(filePath) ? 'ndjson' : 'json');
  return {
    kind: 'file',
    format: resolvedFormat,
    name: name || filePath,
    async open() {
      if (resolvedFormat === 'ndjson') {
        const fileStream = fs.createReadStream(filePath, { encoding: 'utf8' });
        const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });
        async function* records() {
          try {
            for await (const line of rl) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              yield JSON.parse(trimmed);
            }
          } finally {
            rl.close();
            fileStream.destroy();
          }
        }
        return toTabular(records());
      }

      const parsed = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
      return toTabular(locateRecords(parsed));
    },
  };
}

module.exports = { createJsonSource, flattenRecord, locateRecords, toTabular };
