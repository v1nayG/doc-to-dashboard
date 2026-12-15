const fs = require('fs');

const DEFAULT_HIGH_WATER_MARK = 256 * 1024;

/**
 * Incremental RFC 4180 CSV parser. Feed chunks with `push`, drain complete rows
 * with the returned arrays, and call `finish` to flush the trailing record.
 * Handles quoted fields, escaped quotes, embedded newlines, CRLF, and a UTF-8 BOM.
 */
function createCsvRowParser({ delimiter = ',' } = {}) {
  let field = '';
  let row = [];
  let inQuotes = false;
  let sawAnyChar = false;
  let pendingCarriageReturn = false;
  // A quote seen as the last char of a chunk while inside quotes: it is either an
  // escaped quote (next char is also a quote) or the closing quote.
  let pendingQuote = false;

  const push = (chunk) => {
    const rows = [];
    let text = chunk;
    if (!sawAnyChar && text.charCodeAt(0) === 0xfeff) text = text.slice(1);

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      sawAnyChar = true;

      if (pendingQuote) {
        pendingQuote = false;
        if (ch === '"') {
          field += '"';
          continue;
        }
        inQuotes = false;
      }

      if (pendingCarriageReturn) {
        pendingCarriageReturn = false;
        if (ch === '\n') continue;
      }

      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 >= text.length) {
            pendingQuote = true;
          } else if (text[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        field = '';
        rows.push(row);
        row = [];
        if (ch === '\r') pendingCarriageReturn = true;
      } else {
        field += ch;
      }
    }
    return rows;
  };

  const finish = () => {
    if (pendingQuote) {
      pendingQuote = false;
      inQuotes = false;
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      const last = row;
      row = [];
      field = '';
      return [last];
    }
    return [];
  };

  return { push, finish };
}

const isBlankRow = (row) => row.length === 1 && row[0] === '';

/**
 * Streams a CSV file as rows without loading it into memory.
 * The first non-empty row is treated as the header.
 */
function createCsvSource({ filePath, name, delimiter = ',', encoding = 'utf8' }) {
  return {
    kind: 'file',
    format: 'csv',
    name: name || filePath,
    async open() {
      const stream = fs.createReadStream(filePath, { encoding, highWaterMark: DEFAULT_HIGH_WATER_MARK });
      const parser = createCsvRowParser({ delimiter });
      const iterator = stream[Symbol.asyncIterator]();
      let headers = null;
      let buffered = [];

      const takeHeaders = (rows) => {
        while (!headers && rows.length) {
          const candidate = rows.shift();
          if (candidate.some((cell) => String(cell).trim() !== '')) headers = candidate.map((h) => String(h).trim());
        }
        return rows;
      };

      while (!headers) {
        const { value, done } = await iterator.next();
        if (done) {
          takeHeaders(parser.finish());
          break;
        }
        buffered = takeHeaders(parser.push(value));
      }
      if (!headers) {
        stream.destroy();
        return { headers: [], rows: (async function* empty() {})() };
      }

      const initial = buffered;
      async function* rows() {
        try {
          for (const row of initial) if (!isBlankRow(row)) yield row;
          for (;;) {
            const { value, done } = await iterator.next();
            if (done) break;
            for (const row of parser.push(value)) if (!isBlankRow(row)) yield row;
          }
          for (const row of parser.finish()) if (!isBlankRow(row)) yield row;
        } finally {
          stream.destroy();
        }
      }

      return { headers, rows: rows() };
    },
  };
}

module.exports = { createCsvRowParser, createCsvSource };
