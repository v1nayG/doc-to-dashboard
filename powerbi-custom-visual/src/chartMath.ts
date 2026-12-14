import type powerbi from "powerbi-visuals-api";

export const PALETTE = [
  "#2563EB",
  "#10B981",
  "#F59E0B",
  "#06B6D4",
  "#EF4444",
  "#8B5CF6",
  "#14B8A6",
  "#F97316",
];

export interface DataPoint {
  index: number;
  label: string;
  value: number;
  target?: number;
  highlight?: number;
  color: string;
  selectionId?: powerbi.visuals.ISelectionId;
}

export interface NiceScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

export interface CircularSlice extends DataPoint {
  startAngle: number;
  endAngle: number;
  midAngle: number;
  pct: number;
}

export interface TreemapRect extends DataPoint {
  absValue: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | undefined> = {},
  text?: string
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined) {
      node.setAttribute(k, String(v));
    }
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function toNumeric(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  const parsed = Number(String(val ?? 0).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatCompact(num: number): string {
  const n = Number(num);
  if (!Number.isFinite(n)) return "0";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(abs >= 1e10 ? 1 : 2).replace(/\.0+$/, "")}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2).replace(/\.0+$/, "")}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 1e4 ? 1 : 2).replace(/\.0+$/, "")}K`;
  if (abs > 0 && abs < 1) return `${sign}${abs.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}`;
  return `${sign}${Math.round(abs * 100) / 100}`;
}

export function truncateLabel(text: string, max = 14): string {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, Math.max(1, max - 1))}…` : s;
}

export function computeNiceScale(
  rawMin: number,
  rawMax: number,
  desiredTicks = 5,
  anchorZero = true
): NiceScale {
  let min = Number.isFinite(rawMin) ? rawMin : 0;
  let max = Number.isFinite(rawMax) ? rawMax : 0;
  if (anchorZero) {
    if (min > 0) min = 0;
    if (max < 0) max = 0;
  } else if (min !== max) {
    const pad = (max - min) * 0.1;
    min -= pad;
    max += pad;
    if (rawMin >= 0 && min < 0) min = 0;
  }
  if (min === max) {
    max = min === 0 ? 10 : min * 1.2 || 10;
  }

  const niceNum = (range: number, round: boolean): number => {
    const exp = Math.floor(Math.log10(range || 1));
    const f = range / Math.pow(10, exp);
    let nf: number;
    if (round) {
      if (f < 1.5) nf = 1;
      else if (f < 3) nf = 2;
      else if (f < 7) nf = 5;
      else nf = 10;
    } else {
      if (f <= 1) nf = 1;
      else if (f <= 2) nf = 2;
      else if (f <= 5) nf = 5;
      else nf = 10;
    }
    return nf * Math.pow(10, exp);
  };

  const range = niceNum(max - min || 1, false);
  const step = niceNum(range / Math.max(2, desiredTicks - 1), true);
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;

  const ticks: number[] = [];
  const count = Math.min(12, Math.round((niceMax - niceMin) / step) + 1);
  for (let i = 0; i < count; i++) {
    const val = Number((niceMin + i * step).toPrecision(12));
    ticks.push(Object.is(val, -0) ? 0 : val);
  }
  return { min: niceMin, max: niceMax, step, ticks };
}

export function polarToCartesian(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number
): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

export function buildCircularSlices(
  data: DataPoint[],
  startAt = 0,
  totalSpan = 360
): CircularSlice[] {
  const sum = data.reduce((s, d) => s + Math.abs(d.value), 0) || 1;
  const slices: CircularSlice[] = [];
  let angle = startAt;
  for (let i = 0; i < data.length; i++) {
    const d = data[i];
    const absV = Math.abs(d.value);
    const sweep = (absV / sum) * totalSpan;
    const startAngle = angle;
    const endAngle = angle + sweep;
    const midAngle = startAngle + sweep / 2;
    angle = endAngle;
    slices.push({
      ...d,
      startAngle,
      endAngle,
      midAngle,
      pct: (absV / sum) * 100,
    });
  }
  return slices;
}

export function describeArcSector(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startAngle: number,
  endAngle: number
): string {
  const span = Math.min(359.99, Math.max(0.01, endAngle - startAngle));
  const end = startAngle + span;
  const largeArc = span > 180 ? 1 : 0;
  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, end);
  if (rInner <= 0.5) {
    return `M ${cx} ${cy} L ${p1.x} ${p1.y} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x} ${p2.y} Z`;
  }
  const p3 = polarToCartesian(cx, cy, rInner, end);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);
  return [
    `M ${p1.x} ${p1.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x} ${p2.y}`,
    `L ${p3.x} ${p3.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x} ${p4.y}`,
    "Z",
  ].join(" ");
}

export function buildSmoothPath(pts: { x: number; y: number }[]): string {
  if (!pts.length) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

export function computeTreemapRects(
  items: DataPoint[],
  x: number,
  y: number,
  width: number,
  height: number
): TreemapRect[] {
  const clean = items
    .map((item) => ({ ...item, absValue: Math.max(0.0001, Math.abs(item.value)) }))
    .sort((a, b) => b.absValue - a.absValue);

  const rects: TreemapRect[] = [];
  const layoutSlice = (
    slice: (DataPoint & { absValue: number })[],
    rx: number,
    ry: number,
    rw: number,
    rh: number
  ): void => {
    if (!slice.length) return;
    if (slice.length === 1) {
      rects.push({ ...slice[0], x: rx, y: ry, w: rw, h: rh });
      return;
    }
    const sliceSum = slice.reduce((s, d) => s + d.absValue, 0) || 1;
    let running = 0;
    let splitIdx = 1;
    for (let i = 0; i < slice.length - 1; i++) {
      running += slice[i].absValue;
      splitIdx = i + 1;
      if (running >= sliceSum * 0.45) break;
    }
    const left = slice.slice(0, splitIdx);
    const right = slice.slice(splitIdx);
    const ratio = left.reduce((s, d) => s + d.absValue, 0) / sliceSum;

    if (rw >= rh) {
      const lw = rw * ratio;
      layoutSlice(left, rx, ry, lw, rh);
      layoutSlice(right, rx + lw, ry, rw - lw, rh);
    } else {
      const lh = rh * ratio;
      layoutSlice(left, rx, ry, rw, lh);
      layoutSlice(right, rx, ry + lh, rw, rh - lh);
    }
  };

  layoutSlice(clean, x, y, width, height);
  return rects;
}

export function computeStats(values: number[]): { mean: number; stdDev: number; min: number; max: number } {
  if (!values.length) return { mean: 0, stdDev: 0, min: 0, max: 0 };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return {
    mean,
    stdDev: Math.sqrt(variance),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}
