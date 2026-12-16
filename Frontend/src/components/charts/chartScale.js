export const PALETTE = [
  '#4d9fff',
  '#2fbf8f',
  '#ffb14d',
  '#ff6f8e',
  '#4dd4ff',
  '#a3b1c6',
  '#c8e04a',
  '#e08a4d',
]

export const toNumeric = (val) => {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  const parsed = Number(String(val ?? 0).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

export const formatCompact = (num) => {
  const n = Number(num)
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(abs >= 1e10 ? 1 : 2).replace(/\.0+$/, '')}B`
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2).replace(/\.0+$/, '')}M`
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 1e4 ? 1 : 2).replace(/\.0+$/, '')}K`
  if (abs > 0 && abs < 1) return `${sign}${abs.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}`
  return `${sign}${Math.round(abs * 100) / 100}`
}

export const formatFull = (num) => {
  const n = Number(num)
  if (!Number.isFinite(n)) return '0'
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

export const truncateLabel = (text, max = 14) => {
  const s = String(text ?? '')
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

/**
 * Computes human-readable rounded axis bounds and tick values (Heckbert algorithm).
 * Pass `anchorZero = false` for tight auto-fit around clustered values.
 */
export const computeNiceScale = (rawMin, rawMax, desiredTicks = 5, anchorZero = true) => {
  let min = Number.isFinite(rawMin) ? rawMin : 0
  let max = Number.isFinite(rawMax) ? rawMax : 0
  if (anchorZero) {
    if (min > 0) min = 0
    if (max < 0) max = 0
  } else if (min !== max) {
    const pad = (max - min) * 0.1
    min -= pad
    max += pad
    if (rawMin >= 0 && min < 0) min = 0
  }
  if (min === max) {
    max = min === 0 ? 10 : min * 1.2 || 10
  }

  const niceNum = (range, round) => {
    const exp = Math.floor(Math.log10(range))
    const f = range / Math.pow(10, exp)
    let nf
    if (round) {
      if (f < 1.5) nf = 1
      else if (f < 3) nf = 2
      else if (f < 7) nf = 5
      else nf = 10
    } else {
      if (f <= 1) nf = 1
      else if (f <= 2) nf = 2
      else if (f <= 5) nf = 5
      else nf = 10
    }
    return nf * Math.pow(10, exp)
  }

  const range = niceNum(max - min || 1, false)
  const step = niceNum(range / Math.max(2, desiredTicks - 1), true)
  const niceMin = Math.floor(min / step) * step
  const niceMax = Math.ceil(max / step) * step

  const ticks = []
  const count = Math.min(12, Math.round((niceMax - niceMin) / step) + 1)
  for (let i = 0; i < count; i++) {
    const val = Number((niceMin + i * step).toPrecision(12))
    ticks.push(Object.is(val, -0) ? 0 : val)
  }
  return { min: niceMin, max: niceMax, step, ticks }
}

export const polarToCartesian = (cx, cy, r, angleDeg) => {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }
}

export const buildCircularSlices = (data, startAt = 0, totalSpan = 360) => {
  const sum = data.reduce((s, d) => s + Math.abs(d.value), 0) || 1
  const slices = []
  let angle = startAt
  for (let i = 0; i < data.length; i++) {
    const d = data[i]
    const absV = Math.abs(d.value)
    const sweep = (absV / sum) * totalSpan
    const startAngle = angle
    const endAngle = angle + sweep
    const midAngle = startAngle + sweep / 2
    angle = endAngle
    slices.push({
      ...d,
      i,
      color: PALETTE[i % PALETTE.length],
      startAngle,
      endAngle,
      midAngle,
      pct: (absV / sum) * 100,
    })
  }
  return slices
}

export const describeArcSector = (cx, cy, rOuter, rInner, startAngle, endAngle) => {
  const span = Math.min(359.99, Math.max(0.01, endAngle - startAngle))
  const end = startAngle + span
  const largeArc = span > 180 ? 1 : 0
  const p1 = polarToCartesian(cx, cy, rOuter, startAngle)
  const p2 = polarToCartesian(cx, cy, rOuter, end)
  if (rInner <= 0.5) {
    return `M ${cx} ${cy} L ${p1.x} ${p1.y} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x} ${p2.y} Z`
  }
  const p3 = polarToCartesian(cx, cy, rInner, end)
  const p4 = polarToCartesian(cx, cy, rInner, startAngle)
  return [
    `M ${p1.x} ${p1.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x} ${p2.y}`,
    `L ${p3.x} ${p3.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x} ${p4.y}`,
    'Z',
  ].join(' ')
}

/**
 * Simple squarified / slice-and-dice proportional treemap layout.
 */
export const computeTreemapRects = (items, x, y, width, height) => {
  const clean = items
    .map((item, idx) => ({ ...item, absValue: Math.max(0.0001, Math.abs(item.value)), origIdx: idx }))
    .sort((a, b) => b.absValue - a.absValue)

  const total = clean.reduce((s, d) => s + d.absValue, 0) || 1
  const rects = []

  const layoutSlice = (slice, rx, ry, rw, rh) => {
    if (!slice.length) return
    if (slice.length === 1) {
      rects.push({ ...slice[0], x: rx, y: ry, w: rw, h: rh })
      return
    }
    const sliceSum = slice.reduce((s, d) => s + d.absValue, 0) || 1
    let acc = 0
    let splitIdx = 1
    for (let i = 0; i < slice.length - 1; i++) {
      acc += slice[i].absValue
      splitIdx = i + 1
      if (acc >= sliceSum * 0.45) break
    }
    const first = slice.slice(0, splitIdx)
    const rest = slice.slice(splitIdx)
    const ratio = first.reduce((s, d) => s + d.absValue, 0) / sliceSum

    if (rw >= rh) {
      const w1 = rw * ratio
      layoutSlice(first, rx, ry, w1, rh)
      layoutSlice(rest, rx + w1, ry, rw - w1, rh)
    } else {
      const h1 = rh * ratio
      layoutSlice(first, rx, ry, rw, h1)
      layoutSlice(rest, rx, ry + h1, rw, rh - h1)
    }
  }

  layoutSlice(clean, x, y, width, height)
  return rects.map(r => ({ ...r, pct: (r.absValue / total) * 100 }))
}

/**
 * Determines whether an X-axis label at `idx` should render to prevent overlap on dense datasets.
 */
export const shouldShowXLabel = (idx, count, maxLabels = 8) => {
  if (count <= maxLabels) return true
  const step = Math.ceil(count / maxLabels)
  return idx % step === 0 || idx === count - 1
}

/**
 * Generates a smooth monotone-like cubic Bezier SVG path through points [{x, y}].
 */
export const buildSmoothPath = (pts) => {
  if (!pts.length) return ''
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[Math.min(pts.length - 1, i + 2)]
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`
  }
  return d
}

export const buildSmoothAreaPath = (pts, baseY) => {
  if (!pts.length) return ''
  const line = buildSmoothPath(pts)
  return `${line} L ${pts[pts.length - 1].x} ${baseY} L ${pts[0].x} ${baseY} Z`
}

export const computeQuartiles = (values) => {
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return { min: 0, q1: 0, median: 0, q3: 0, max: 0, mean: 0 }
  const at = (p) => {
    const pos = (sorted.length - 1) * p
    const lo = Math.floor(pos)
    const hi = Math.ceil(pos)
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
  }
  const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length
  return { min: sorted[0], q1: at(0.25), median: at(0.5), q3: at(0.75), max: sorted[sorted.length - 1], mean }
}

/**
 * Largest-Triangle-Three-Buckets (LTTB) downsampling for large time-series/point arrays.
 * Preserves visual peaks and troughs in O(n) time.
 */
export const downsampleLTTB = (data, threshold = 240) => {
  if (!Array.isArray(data) || data.length <= threshold || threshold < 3) return data
  const sampled = [data[0]]
  const bucketSize = (data.length - 2) / (threshold - 2)
  let a = 0

  for (let i = 0; i < threshold - 2; i++) {
    const avgStart = Math.floor((i + 1) * bucketSize) + 1
    const avgEnd = Math.min(data.length, Math.floor((i + 2) * bucketSize) + 1)
    let avgX = 0
    let avgY = 0
    const avgLen = Math.max(1, avgEnd - avgStart)
    for (let j = avgStart; j < avgEnd; j++) {
      avgX += j
      avgY += data[j].value
    }
    avgX /= avgLen
    avgY /= avgLen

    const rangeStart = Math.floor(i * bucketSize) + 1
    const rangeEnd = Math.min(data.length - 1, Math.floor((i + 1) * bucketSize) + 1)
    const pointAX = a
    const pointAY = data[a].value

    let maxArea = -1
    let nextA = rangeStart
    for (let j = rangeStart; j < rangeEnd; j++) {
      const area = Math.abs((pointAX - avgX) * (data[j].value - pointAY) - (pointAX - j) * (avgY - pointAY)) * 0.5
      if (area > maxArea) {
        maxArea = area
        nextA = j
      }
    }
    sampled.push(data[nextA])
    a = nextA
  }

  sampled.push(data[data.length - 1])
  return sampled
}
