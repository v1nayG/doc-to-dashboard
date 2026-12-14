function sanitizeName(raw, fallback = 'Item', maxLen = 40) {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9 _-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '_');
  const sliced = (cleaned || fallback).slice(0, maxLen).replace(/^_+|_+$/g, '');
  if (!sliced || /^[0-9]/.test(sliced)) {
    return `${fallback}_${sliced || '1'}`.slice(0, maxLen);
  }
  return sliced;
}

function makeUniqueName(candidate, usedSet) {
  let name = candidate;
  let n = 2;
  while (usedSet.has(name.toLowerCase())) {
    name = `${candidate.slice(0, 34)}_${n}`;
    n += 1;
  }
  usedSet.add(name.toLowerCase());
  return name;
}

function escapeDaxString(val) {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/"/g, '""')
    .slice(0, 500);
}

/**
 * Parses formatted numeric values cleanly:
 * - Accounting negatives: "(1,250.00)", "($450K)" -> -1250, -450000
 * - Currency/percent/suffixes: "$1.25M", "₹ 45.2K", "-12.4%" -> 1250000, 45200, -12.4
 * - Rejects malformed strings like phone numbers "123-456-7890"
 */
function toNumericValue(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  let str = String(val ?? '').trim();
  if (!str) return null;

  let negative = false;
  if (/^\(.*\)$/.test(str)) {
    negative = true;
    str = str.slice(1, -1).trim();
  }

  // Strip currency codes/symbols and spaces before sign check
  str = str.replace(/[$₹€£,\s]/g, '').replace(/^(USD|EUR|GBP|INR)/i, '');
  if (!str) return null;

  if (str.startsWith('-')) {
    negative = true;
    str = str.slice(1);
  } else if (str.startsWith('+')) {
    str = str.slice(1);
  }

  // Suffix K/M/B and optional trailing %
  const match = str.match(/^(\d+(?:\.\d+)?|\.\d+)([KMBkmb])?%?$/);
  if (match) {
    let num = Number(match[1]);
    if (!Number.isFinite(num)) return null;
    const mult = { k: 1e3, m: 1e6, b: 1e9 }[(match[2] || '').toLowerCase()] || 1;
    num *= mult;
    return negative ? -num : num;
  }

  // Standard JS numeric / scientific notation fallback (strict: no embedded hyphens)
  if (/^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?%?$/.test(str)) {
    const clean = str.endsWith('%') ? str.slice(0, -1) : str;
    const num = Number(clean);
    if (Number.isFinite(num)) return negative ? -num : num;
  }

  return null;
}

function inferUnitFromDisplay(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (s.includes('$')) return '$';
  if (s.includes('₹')) return '₹';
  if (s.includes('€')) return '€';
  if (s.includes('£')) return '£';
  if (s.endsWith('%')) return '%';
  return '';
}

function formatDaxCell(rawValue, daxType) {
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    if (daxType === 'INTEGER' || daxType === 'DOUBLE' || daxType === 'DATETIME' || daxType === 'BOOLEAN') {
      return 'BLANK()';
    }
    return '""';
  }
  if (daxType === 'INTEGER') {
    const n = toNumericValue(rawValue);
    return Number.isFinite(n) ? String(Math.round(n)) : 'BLANK()';
  }
  if (daxType === 'DOUBLE') {
    const n = toNumericValue(rawValue);
    return Number.isFinite(n) ? String(Number(n.toFixed(6))) : 'BLANK()';
  }
  if (daxType === 'BOOLEAN') {
    const s = String(rawValue).trim().toLowerCase();
    return s === 'true' ? 'TRUE()' : s === 'false' ? 'FALSE()' : 'BLANK()';
  }
  if (daxType === 'DATETIME') {
    const iso = String(rawValue).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) {
      return `DATE(${Number(iso[1])}, ${Number(iso[2])}, ${Number(iso[3])})`;
    }
    return 'BLANK()';
  }
  return `"${escapeDaxString(rawValue)}"`;
}

module.exports = {
  sanitizeName,
  makeUniqueName,
  escapeDaxString,
  toNumericValue,
  inferUnitFromDisplay,
  formatDaxCell,
};
