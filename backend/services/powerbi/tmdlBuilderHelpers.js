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

function toNumericValue(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const str = String(val ?? '').trim();
  if (!str) return null;
  const suffixMatch = str.match(/^[-+$₹€£\s]*([0-9][0-9,]*\.?[0-9]*)\s*([KMBkmb])?%?\s*$/);
  if (suffixMatch) {
    let num = Number(suffixMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) return null;
    if (str.trim().startsWith('-')) num = -Math.abs(num);
    const mult = { k: 1e3, m: 1e6, b: 1e9 }[(suffixMatch[2] || '').toLowerCase()] || 1;
    return num * mult;
  }
  const stripped = Number(str.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(stripped) && /[0-9]/.test(str) ? stripped : null;
}

function formatDaxCell(rawValue, daxType) {
  if (daxType === 'INTEGER') {
    const n = toNumericValue(rawValue);
    return Number.isFinite(n) ? String(Math.round(n)) : '0';
  }
  if (daxType === 'DOUBLE') {
    const n = toNumericValue(rawValue);
    return Number.isFinite(n) ? String(Number(n.toFixed(6))) : '0.0';
  }
  if (daxType === 'BOOLEAN') {
    const s = String(rawValue ?? '').trim().toLowerCase();
    return s === 'true' ? 'TRUE()' : 'FALSE()';
  }
  if (daxType === 'DATETIME') {
    const iso = String(rawValue ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) {
      return `DATE(${Number(iso[1])}, ${Number(iso[2])}, ${Number(iso[3])})`;
    }
    return 'DATE(2025, 1, 1)';
  }
  return `"${escapeDaxString(rawValue ?? '')}"`;
}

module.exports = {
  sanitizeName,
  makeUniqueName,
  escapeDaxString,
  toNumericValue,
  formatDaxCell,
};
