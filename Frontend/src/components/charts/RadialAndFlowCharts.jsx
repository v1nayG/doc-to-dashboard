import { useMemo, useState } from 'react'
import {
  PALETTE,
  buildCircularSlices,
  buildSmoothAreaPath,
  buildSmoothPath,
  computeTreemapRects,
  describeArcSector,
  formatCompact,
  formatFull,
  polarToCartesian,
  truncateLabel,
} from './chartScale'

const makeTip = (item, total, avg, color) => {
  const share = total > 0 ? ((Math.abs(item.value) / total) * 100).toFixed(1) : '0.0'
  const vsAvg = avg !== 0 ? (((item.value - avg) / Math.abs(avg)) * 100).toFixed(1) : '0.0'
  return {
    title: item.label,
    rows: [
      { label: 'Value', value: formatFull(item.value), color },
      { label: 'Share', value: `${share}%` },
      { label: 'vs Avg', value: `${Number(vsAvg) >= 0 ? '+' : ''}${vsAvg}%` },
    ],
  }
}

export function CustomCircularChart({ data, total, avg, donut = false, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const [hiddenSet, setHiddenSet] = useState(() => new Set())

  const toggleHidden = (idx) => {
    setHiddenSet(prev => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else if (next.size < data.length - 1) next.add(idx)
      return next
    })
  }

  const visibleData = useMemo(() => data.filter((_, i) => !hiddenSet.has(i)), [data, hiddenSet])
  const visibleTotal = useMemo(() => visibleData.reduce((s, d) => s + Math.abs(d.value), 0), [visibleData])

  const slices = useMemo(() => {
    const sum = visibleTotal || 1
    let angle = 0
    const out = []
    for (let i = 0; i < data.length; i++) {
      if (hiddenSet.has(i)) continue
      const d = data[i]
      const absV = Math.abs(d.value)
      const sweep = (absV / sum) * 360
      const startAngle = angle
      const endAngle = angle + sweep
      const midAngle = startAngle + sweep / 2
      angle = endAngle
      out.push({ ...d, i, color: PALETTE[i % PALETTE.length], startAngle, endAngle, midAngle, pct: (absV / sum) * 100 })
    }
    return out
  }, [data, hiddenSet, visibleTotal])

  const cx = 128
  const cy = 128
  const rOuter = 104
  const rInner = donut ? 62 : 0
  const activeSlice = hovered !== null ? slices.find(s => s.i === hovered) : null

  return (
    <div className="custom-split-layout">
      <svg viewBox="0 0 256 256" className="custom-radial-svg" role="img" aria-label={donut ? 'Donut chart' : 'Pie chart'}>
        {slices.map(s => {
          const isHot = hovered === s.i
          const offset = isHot ? polarToCartesian(0, 0, 5, s.midAngle) : { x: 0, y: 0 }
          const labelPt = polarToCartesian(cx, cy, donut ? 83 : 66, s.midAngle)
          return (
            <g
              key={s.i}
              transform={`translate(${offset.x}, ${offset.y})`}
              className="chart-interactive-group"
              onMouseEnter={e => { setHovered(s.i); onHover(e, makeTip(s, visibleTotal || total, avg, s.color)) }}
              onMouseMove={e => onHover(e, makeTip(s, visibleTotal || total, avg, s.color))}
              onMouseLeave={() => { setHovered(null); onLeave() }}
            >
              <path
                d={describeArcSector(cx, cy, rOuter, rInner, s.startAngle, s.endAngle)}
                fill={s.color}
                stroke="var(--bg-elevated)"
                strokeWidth={2}
                opacity={hovered === null || isHot ? 0.94 : 0.48}
              />
              {s.pct >= 8 && (
                <text x={labelPt.x} y={labelPt.y + 4} textAnchor="middle" className="chart-slice-pct">
                  {Math.round(s.pct)}%
                </text>
              )}
            </g>
          )
        })}
        {donut && (
          <g pointerEvents="none">
            <text x={cx} y={cy - 6} textAnchor="middle" className="chart-donut-kicker">
              {activeSlice ? truncateLabel(activeSlice.label, 14) : 'TOTAL'}
            </text>
            <text x={cx} y={cy + 16} textAnchor="middle" className="chart-donut-total">
              {formatCompact(activeSlice ? activeSlice.value : visibleTotal)}
            </text>
          </g>
        )}
      </svg>
      <div className="custom-legend-list">
        {data.slice(0, 8).map((d, i) => {
          const isHidden = hiddenSet.has(i)
          const color = PALETTE[i % PALETTE.length]
          const pct = !isHidden && visibleTotal > 0 ? ((Math.abs(d.value) / visibleTotal) * 100).toFixed(1) : '0.0'
          return (
            <div
              key={i}
              className={`custom-legend-row${hovered === i ? ' active' : ''}${isHidden ? ' muted' : ''}`}
              onClick={e => { e.stopPropagation(); toggleHidden(i) }}
              onMouseEnter={e => { if (!isHidden) { setHovered(i); onHover(e, makeTip(d, visibleTotal || total, avg, color)) } }}
              onMouseLeave={() => { setHovered(null); onLeave() }}
              title="Click to toggle series"
            >
              <span className="custom-legend-dot" style={{ background: isHidden ? 'var(--border-strong)' : color }} />
              <span className="custom-legend-name">{d.label}</span>
              <span className="custom-legend-val">{formatCompact(d.value)}</span>
              <span className="custom-legend-pct">{isHidden ? 'off' : `${pct}%`}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function CustomSemiDonutChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const slices = useMemo(() => buildCircularSlices(data, -90, 180), [data])

  const cx = 180
  const cy = 165
  const activeSlice = hovered !== null ? slices[hovered] : null

  return (
    <div className="custom-split-layout">
      <svg viewBox="0 0 360 195" className="custom-semi-svg" role="img" aria-label="Semi-donut composition chart">
        {slices.map(s => {
          const isHot = hovered === s.i
          return (
            <path
              key={s.i}
              d={describeArcSector(cx, cy, 132, 78, s.startAngle, s.endAngle)}
              fill={s.color}
              stroke="var(--bg-elevated)"
              strokeWidth={2}
              opacity={hovered === null || isHot ? 0.94 : 0.45}
              className="chart-interactive-group"
              onMouseEnter={e => { setHovered(s.i); onHover(e, makeTip(s, total, avg, s.color)) }}
              onMouseMove={e => onHover(e, makeTip(s, total, avg, s.color))}
              onMouseLeave={() => { setHovered(null); onLeave() }}
            />
          )
        })}
        <text x={cx} y={cy - 26} textAnchor="middle" className="chart-donut-kicker">
          {activeSlice ? truncateLabel(activeSlice.label, 18) : 'COMBINED TOTAL'}
        </text>
        <text x={cx} y={cy - 2} textAnchor="middle" className="chart-donut-total">
          {formatCompact(activeSlice ? activeSlice.value : total)}
        </text>
      </svg>
      <div className="custom-legend-list">
        {slices.slice(0, 8).map(s => (
          <div
            key={s.i}
            className={`custom-legend-row${hovered === s.i ? ' active' : ''}`}
            onMouseEnter={e => { setHovered(s.i); onHover(e, makeTip(s, total, avg, s.color)) }}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <span className="custom-legend-dot" style={{ background: s.color }} />
            <span className="custom-legend-name">{s.label}</span>
            <span className="custom-legend-val">{formatCompact(s.value)}</span>
            <span className="custom-legend-pct">{s.pct.toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function CustomFunnelChart({ data, total, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const sorted = useMemo(
    () => [...data].map((d, i) => ({ ...d, i, absV: Math.abs(d.value) })).sort((a, b) => b.absV - a.absV).slice(0, 8),
    [data]
  )
  const topVal = sorted[0]?.absV || 1
  const W = 540
  const H = 265
  const padT = 10
  const padB = 10
  const maxBarW = 300
  const cx = 210
  const rowH = (H - padT - padB) / Math.max(1, sorted.length)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Funnel conversion chart">
      {sorted.map((d, idx) => {
        const nextV = sorted[idx + 1]?.absV ?? d.absV * 0.72
        const w1 = Math.max(44, (d.absV / topVal) * maxBarW)
        const w2 = Math.max(36, (nextV / topVal) * maxBarW)
        const y1 = padT + idx * rowH + 2
        const y2 = padT + (idx + 1) * rowH - 2
        const color = PALETTE[idx % PALETTE.length]
        const pctTop = ((d.absV / topVal) * 100).toFixed(1)
        const share = total > 0 ? ((d.absV / total) * 100).toFixed(1) : '0.0'
        const isHot = hovered === idx
        const points = `${cx - w1 / 2},${y1} ${cx + w1 / 2},${y1} ${cx + w2 / 2},${y2} ${cx - w2 / 2},${y2}`
        const tip = {
          title: d.label,
          rows: [
            { label: 'Value', value: formatFull(d.value), color },
            { label: '% of Top', value: `${pctTop}%` },
            { label: 'Share', value: `${share}%` },
          ],
        }
        return (
          <g
            key={idx}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(idx); onHover(e, tip) }}
            onMouseMove={e => onHover(e, tip)}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <polygon points={points} fill={color} opacity={hovered === null || isHot ? 0.92 : 0.45} stroke="var(--bg-elevated)" strokeWidth={1.5} />
            <text x={cx} y={(y1 + y2) / 2 + 4} textAnchor="middle" className="chart-slice-pct">
              {formatCompact(d.value)} ({pctTop}%)
            </text>
            <text x={cx + maxBarW / 2 + 18} y={(y1 + y2) / 2 + 4} textAnchor="start" className="chart-axis-label">
              {truncateLabel(d.label, 20)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomTreemapChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const rects = useMemo(() => computeTreemapRects(data, 0, 0, 560, 260), [data])

  return (
    <svg viewBox="0 0 560 260" className="custom-chart-svg" role="img" aria-label="Treemap visualization">
      {rects.map((r, i) => {
        const color = PALETTE[r.origIdx % PALETTE.length]
        const isHot = hovered === i
        const canShowTitle = r.w > 64 && r.h > 36
        const canShowSub = r.w > 78 && r.h > 52
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, makeTip(r, total, avg, color)) }}
            onMouseMove={e => onHover(e, makeTip(r, total, avg, color))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect
              x={r.x + 1.5}
              y={r.y + 1.5}
              width={Math.max(2, r.w - 3)}
              height={Math.max(2, r.h - 3)}
              rx={6}
              fill={color}
              opacity={hovered === null || isHot ? 0.9 : 0.48}
              stroke={isHot ? 'var(--text-primary)' : 'var(--bg-elevated)'}
              strokeWidth={isHot ? 2 : 1}
            />
            {canShowTitle && (
              <text x={r.x + 10} y={r.y + 20} className="chart-treemap-title">
                {truncateLabel(r.label, Math.max(6, Math.floor((r.w - 16) / 7)))}
              </text>
            )}
            {canShowSub && (
              <text x={r.x + 10} y={r.y + 36} className="chart-treemap-sub">
                {formatCompact(r.value)} · {r.pct.toFixed(1)}%
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomSunburstChart({ data, title, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const slices = useMemo(() => buildCircularSlices(data, 0, 360), [data])

  const cx = 132
  const cy = 132
  const activeSlice = hovered !== null ? slices[hovered] : null

  return (
    <div className="custom-split-layout">
      <svg viewBox="0 0 264 264" className="custom-radial-svg" role="img" aria-label="Sunburst hierarchical chart">
        <circle cx={cx} cy={cy} r={44} fill="var(--bg-hover)" stroke="var(--border-strong)" strokeWidth={1.5} />
        <text x={cx} y={cy - 4} textAnchor="middle" className="chart-donut-kicker">
          {activeSlice ? truncateLabel(activeSlice.label, 12) : truncateLabel(title || 'TOTAL', 12)}
        </text>
        <text x={cx} y={cy + 14} textAnchor="middle" className="chart-donut-total" style={{ fontSize: 14 }}>
          {formatCompact(activeSlice ? activeSlice.value : total)}
        </text>
        {slices.map(s => {
          const isHot = hovered === s.i
          const midPt = polarToCartesian(cx, cy, 98, s.midAngle)
          return (
            <g
              key={s.i}
              className="chart-interactive-group"
              onMouseEnter={e => { setHovered(s.i); onHover(e, makeTip(s, total, avg, s.color)) }}
              onMouseMove={e => onHover(e, makeTip(s, total, avg, s.color))}
              onMouseLeave={() => { setHovered(null); onLeave() }}
            >
              <path
                d={describeArcSector(cx, cy, 74, 48, s.startAngle, s.endAngle)}
                fill={s.color}
                opacity={hovered === null || isHot ? 0.72 : 0.35}
                stroke="var(--bg-elevated)"
                strokeWidth={1.5}
              />
              <path
                d={describeArcSector(cx, cy, 118, 76, s.startAngle, s.endAngle)}
                fill={s.color}
                opacity={hovered === null || isHot ? 0.96 : 0.42}
                stroke="var(--bg-elevated)"
                strokeWidth={1.5}
              />
              {s.pct >= 8 && (
                <text x={midPt.x} y={midPt.y + 3.5} textAnchor="middle" className="chart-slice-pct">
                  {Math.round(s.pct)}%
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <div className="custom-legend-list">
        {slices.slice(0, 8).map(s => (
          <div
            key={s.i}
            className={`custom-legend-row${hovered === s.i ? ' active' : ''}`}
            onMouseEnter={e => { setHovered(s.i); onHover(e, makeTip(s, total, avg, s.color)) }}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <span className="custom-legend-dot" style={{ background: s.color }} />
            <span className="custom-legend-name">{s.label}</span>
            <span className="custom-legend-val">{formatCompact(s.value)}</span>
            <span className="custom-legend-pct">{s.pct.toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function CustomNightingaleChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const maxVal = Math.max(...data.map(d => Math.abs(d.value)), 1)
  const cx = 132
  const cy = 132
  const minR = 24
  const maxR = 110
  const stepAngle = 360 / Math.max(1, data.length)

  return (
    <div className="custom-split-layout">
      <svg viewBox="0 0 264 264" className="custom-radial-svg" role="img" aria-label="Nightingale polar rose chart">
        {[0.25, 0.5, 0.75, 1].map(ratio => {
          const r = minR + ratio * (maxR - minR)
          return (
            <g key={ratio}>
              <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--border)" strokeDasharray="3 3" />
              <text x={cx + 3} y={cy - r + 10} className="chart-axis-tick" style={{ fontSize: 9 }}>
                {formatCompact(maxVal * ratio)}
              </text>
            </g>
          )
        })}
        {data.map((d, i) => {
          const r = minR + (Math.abs(d.value) / maxVal) * (maxR - minR)
          const start = i * stepAngle
          const end = start + stepAngle
          const color = PALETTE[i % PALETTE.length]
          const isHot = hovered === i
          return (
            <path
              key={i}
              d={describeArcSector(cx, cy, r, minR, start, end)}
              fill={color}
              opacity={hovered === null || isHot ? 0.88 : 0.42}
              stroke="var(--bg-elevated)"
              strokeWidth={1.5}
              className="chart-interactive-group"
              onMouseEnter={e => { setHovered(i); onHover(e, makeTip(d, total, avg, color)) }}
              onMouseMove={e => onHover(e, makeTip(d, total, avg, color))}
              onMouseLeave={() => { setHovered(null); onLeave() }}
            />
          )
        })}
      </svg>
      <div className="custom-legend-list">
        {data.slice(0, 8).map((d, i) => {
          const pct = total > 0 ? ((Math.abs(d.value) / total) * 100).toFixed(1) : '0.0'
          const color = PALETTE[i % PALETTE.length]
          return (
            <div
              key={i}
              className={`custom-legend-row${hovered === i ? ' active' : ''}`}
              onMouseEnter={e => { setHovered(i); onHover(e, makeTip(d, total, avg, color)) }}
              onMouseLeave={() => { setHovered(null); onLeave() }}
            >
              <span className="custom-legend-dot" style={{ background: color }} />
              <span className="custom-legend-name">{d.label}</span>
              <span className="custom-legend-val">{formatCompact(d.value)}</span>
              <span className="custom-legend-pct">{pct}%</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function CustomRadarChart({ data, color, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const items = data.slice(0, 12)
  const n = Math.max(3, items.length)
  const maxVal = Math.max(...items.map(d => Math.abs(d.value)), 1)
  const cx = 270
  const cy = 140
  const maxR = 96

  const polygonAt = (ratio) =>
    items
      .map((_, i) => {
        const pt = polarToCartesian(cx, cy, maxR * ratio, (i / n) * 360)
        return `${pt.x},${pt.y}`
      })
      .join(' ')

  const dataPts = items.map((d, i) => {
    const ratio = Math.abs(d.value) / maxVal
    const pt = polarToCartesian(cx, cy, maxR * ratio, (i / n) * 360)
    const lblPt = polarToCartesian(cx, cy, maxR + 20, (i / n) * 360)
    return { ...pt, lblPt, d, i }
  })

  return (
    <svg viewBox="0 0 540 280" className="custom-chart-svg" role="img" aria-label="Radar web chart">
      {[0.25, 0.5, 0.75, 1].map(r => (
        <g key={r}>
          <polygon points={polygonAt(r)} fill="none" stroke="var(--border)" strokeWidth={1} />
          <text x={cx + 5} y={cy - maxR * r + 3} className="chart-axis-tick" style={{ fontSize: 9 }}>
            {formatCompact(maxVal * r)}
          </text>
        </g>
      ))}
      {dataPts.map(p => (
        <line key={p.i} x1={cx} y1={cy} x2={polarToCartesian(cx, cy, maxR, (p.i / n) * 360).x} y2={polarToCartesian(cx, cy, maxR, (p.i / n) * 360).y} stroke="var(--border)" />
      ))}
      {items.length >= 3 && (
        <polygon points={dataPts.map(p => `${p.x},${p.y}`).join(' ')} fill={color} fillOpacity={0.28} stroke={color} strokeWidth={2.2} />
      )}
      {dataPts.map(p => {
        const isHot = hovered === p.i
        const anchor = Math.abs(p.lblPt.x - cx) < 12 ? 'middle' : p.lblPt.x > cx ? 'start' : 'end'
        return (
          <g
            key={p.i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(p.i); onHover(e, makeTip(p.d, total, avg, color)) }}
            onMouseMove={e => onHover(e, makeTip(p.d, total, avg, color))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <circle cx={p.x} cy={p.y} r={isHot ? 6.5 : 4} fill={isHot ? 'var(--bg-elevated)' : color} stroke={color} strokeWidth={2} />
            <text x={p.lblPt.x} y={p.lblPt.y + 3} textAnchor={anchor} className="chart-axis-label">
              {truncateLabel(p.d.label, 14)} ({formatCompact(p.d.value)})
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomGaugeChart({ data, color, total }) {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const safeIdx = selectedIdx < data.length ? selectedIdx : 0
  const item = data[safeIdx] || { label: 'Metric', value: 0 }
  const maxRef = total > 0 ? total : Math.max(...data.map(d => Math.abs(d.value)), 100)
  const ratio = Math.min(1, Math.max(0, Math.abs(item.value) / (maxRef || 1)))
  const startDeg = -110
  const endDeg = 110
  const valueDeg = startDeg + ratio * (endDeg - startDeg)
  const cx = 190
  const cy = 158
  const r = 112
  const needleTip = polarToCartesian(cx, cy, r - 22, valueDeg)

  return (
    <div className="custom-gauge-wrap">
      <svg viewBox="0 0 380 206" className="custom-gauge-svg" role="img" aria-label="Gauge dial">
        <path d={describeArcSector(cx, cy, r, r - 18, startDeg, endDeg)} fill="var(--bg-hover)" />
        <path d={describeArcSector(cx, cy, r, r - 18, startDeg, valueDeg)} fill={color} />
        {[0, 0.25, 0.5, 0.75, 1].map(tick => {
          const deg = startDeg + tick * (endDeg - startDeg)
          const pOut = polarToCartesian(cx, cy, r + 4, deg)
          const pIn = polarToCartesian(cx, cy, r - 20, deg)
          const pTxt = polarToCartesian(cx, cy, r + 18, deg)
          return (
            <g key={tick}>
              <line x1={pIn.x} y1={pIn.y} x2={pOut.x} y2={pOut.y} stroke="var(--text-muted)" strokeWidth={1.3} />
              <text x={pTxt.x} y={pTxt.y + 3} textAnchor="middle" className="chart-axis-tick" style={{ fontSize: 9.5 }}>
                {formatCompact(maxRef * tick)}
              </text>
            </g>
          )
        })}
        <line x1={cx} y1={cy} x2={needleTip.x} y2={needleTip.y} stroke="var(--text-primary)" strokeWidth={3} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={7} fill="var(--text-primary)" />
        <text x={cx} y={cy + 28} textAnchor="middle" className="chart-donut-total" style={{ fontSize: 19 }}>
          {formatFull(item.value)}
        </text>
        <text x={cx} y={cy + 44} textAnchor="middle" className="chart-donut-kicker">
          {item.label} · {(ratio * 100).toFixed(1)}% of {formatCompact(maxRef)}
        </text>
      </svg>
      {data.length > 1 && (
        <div className="custom-gauge-pills">
          {data.slice(0, 6).map((d, i) => (
            <button
              key={i}
              type="button"
              className={`custom-gauge-pill${i === safeIdx ? ' active' : ''}`}
              onClick={e => { e.stopPropagation(); setSelectedIdx(i) }}
            >
              {truncateLabel(d.label, 12)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function CustomHeatmapChart({ data, total, avg, onHover, onLeave }) {
  const maxAbs = Math.max(...data.map(d => Math.abs(d.value)), 1)
  return (
    <div className="custom-heatmap-wrap">
      <div className="custom-heatmap-scale">
        <span>Low (0)</span>
        <div className="custom-heatmap-bar" />
        <span>Peak ({formatCompact(maxAbs)})</span>
      </div>
      <div className="custom-heatmap-grid">
        {data.map((d, i) => {
          const intensity = Math.max(0.14, Math.abs(d.value) / maxAbs)
          const share = total > 0 ? ((Math.abs(d.value) / total) * 100).toFixed(1) : '0.0'
          return (
            <div
              key={i}
              className="custom-heatmap-cell"
              style={{
                background: `rgba(59, 130, 246, ${(intensity * 0.72).toFixed(2)})`,
                borderColor: intensity > 0.65 ? 'rgba(59, 130, 246, 0.75)' : 'var(--border)',
              }}
              onMouseEnter={e => onHover(e, makeTip(d, total, avg, '#3b82f6'))}
              onMouseMove={e => onHover(e, makeTip(d, total, avg, '#3b82f6'))}
              onMouseLeave={onLeave}
            >
              <span className="custom-heatmap-label" title={d.label}>{d.label}</span>
              <strong className="custom-heatmap-val">{formatCompact(d.value)}</strong>
              <span className="custom-heatmap-pct">{share}%</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function CustomDecompositionTree({ data, title, total, avg, onHover, onLeave }) {
  const [expanded, setExpanded] = useState(true)
  const sorted = useMemo(
    () => [...data].map((d, i) => ({ ...d, i })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 7),
    [data]
  )
  const maxAbs = Math.max(...sorted.map(d => Math.abs(d.value)), 1)
  const rowH = 34
  const svgH = Math.max(120, sorted.length * rowH)

  return (
    <div className="custom-decomp-tree">
      <button
        type="button"
        className="custom-decomp-root"
        onClick={e => { e.stopPropagation(); setExpanded(v => !v) }}
        title="Click to expand or collapse branches"
      >
        <span className="custom-decomp-kicker">{expanded ? '▼' : '▶'} Root Metric</span>
        <strong>{truncateLabel(title || 'Total', 18)}</strong>
        <span className="custom-decomp-total">{formatFull(total)}</span>
      </button>

      {expanded && sorted.length > 0 && (
        <>
          <svg viewBox={`0 0 64 ${svgH}`} className="custom-decomp-connectors" preserveAspectRatio="none" aria-hidden="true">
            {sorted.map((_, idx) => {
              const yEnd = idx * rowH + rowH / 2
              const yStart = svgH / 2
              return (
                <path
                  key={idx}
                  d={`M 0 ${yStart} C 32 ${yStart}, 32 ${yEnd}, 64 ${yEnd}`}
                  fill="none"
                  stroke={PALETTE[idx % PALETTE.length]}
                  strokeWidth={2}
                  opacity={0.7}
                />
              )
            })}
          </svg>
          <div className="custom-decomp-branches">
            {sorted.map((d, idx) => {
              const color = PALETTE[idx % PALETTE.length]
              const pct = total > 0 ? ((Math.abs(d.value) / total) * 100).toFixed(1) : '0.0'
              const barPct = (Math.abs(d.value) / maxAbs) * 100
              return (
                <div
                  key={idx}
                  className="custom-decomp-node"
                  onMouseEnter={e => onHover(e, makeTip(d, total, avg, color))}
                  onMouseMove={e => onHover(e, makeTip(d, total, avg, color))}
                  onMouseLeave={onLeave}
                >
                  <div className="custom-decomp-node-top">
                    <span className="custom-decomp-node-label" title={d.label}>{d.label}</span>
                    <span className="custom-decomp-node-val">{formatCompact(d.value)} ({pct}%)</span>
                  </div>
                  <div className="custom-decomp-bar-track">
                    <div className="custom-decomp-bar-fill" style={{ width: `${barPct}%`, background: color }} />
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

export function CustomSankeyChart({ data, title, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const items = useMemo(
    () => [...data].map((d, i) => ({ ...d, i, absV: Math.max(0.01, Math.abs(d.value)) })).sort((a, b) => b.absV - a.absV).slice(0, 8),
    [data]
  )
  const sum = items.reduce((s, d) => s + d.absV, 0) || 1
  const W = 560
  const H = 268
  const x0 = 18
  const srcW = 16
  const x1 = 340
  const tgtW = 14
  const padT = 18
  const usableH = H - 36 - Math.max(0, items.length - 1) * 5

  const { bands, srcBottom } = useMemo(() => {
    let srcY = padT
    let tgtY = padT
    const list = []
    for (let idx = 0; idx < items.length; idx++) {
      const d = items[idx]
      const h = Math.max(10, (d.absV / sum) * usableH)
      const sy0 = srcY
      const ty0 = tgtY
      srcY += h
      tgtY += h + 5
      list.push({ ...d, idx, color: PALETTE[idx % PALETTE.length], sy0, sy1: sy0 + h, ty0, ty1: ty0 + h, h })
    }
    return { bands: list, srcBottom: srcY }
  }, [items, sum, usableH])

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Sankey flow diagram">
      <rect x={x0} y={padT} width={srcW} height={Math.max(20, srcBottom - padT)} rx={4} fill="var(--accent)" />
      <text x={x0} y={11} className="chart-axis-tick">{truncateLabel(title || 'Total', 18)}: {formatCompact(total)}</text>
      {bands.map(b => {
        const isHot = hovered === b.idx
        const mx = (x0 + srcW + x1) / 2
        const path = [
          `M ${x0 + srcW} ${b.sy0}`,
          `C ${mx} ${b.sy0}, ${mx} ${b.ty0}, ${x1} ${b.ty0}`,
          `L ${x1} ${b.ty1}`,
          `C ${mx} ${b.ty1}, ${mx} ${b.sy1}, ${x0 + srcW} ${b.sy1}`,
          'Z',
        ].join(' ')
        const pct = ((b.absV / sum) * 100).toFixed(1)
        return (
          <g
            key={b.idx}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(b.idx); onHover(e, makeTip(b, total, avg, b.color)) }}
            onMouseMove={e => onHover(e, makeTip(b, total, avg, b.color))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <path d={path} fill={b.color} opacity={hovered === null || isHot ? 0.52 : 0.16} />
            <rect x={x1} y={b.ty0} width={tgtW} height={b.h} rx={3} fill={b.color} />
            <text x={x1 + tgtW + 8} y={b.ty0 + b.h / 2 + 3.5} className="chart-axis-label">
              {truncateLabel(b.label, 16)} · {formatCompact(b.value)} ({pct}%)
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomNetworkChart({ data, title, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const items = data.slice(0, 10)
  const maxVal = Math.max(...items.map(d => Math.abs(d.value)), 1)
  const cx = 280
  const cy = 136
  const orbitR = 96

  return (
    <svg viewBox="0 0 560 272" className="custom-chart-svg" role="img" aria-label="Network relationship graph">
      {items.map((d, i) => {
        const angle = (i / Math.max(1, items.length)) * 360
        const pos = polarToCartesian(cx, cy, orbitR, angle)
        const r = 10 + (Math.abs(d.value) / maxVal) * 14
        const color = PALETTE[i % PALETTE.length]
        const isHot = hovered === i
        const anchor = Math.abs(pos.x - cx) < 16 ? 'middle' : pos.x > cx ? 'start' : 'end'
        const lblPos = polarToCartesian(cx, cy, orbitR + r + 10, angle)
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, makeTip(d, total, avg, color)) }}
            onMouseMove={e => onHover(e, makeTip(d, total, avg, color))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <line x1={cx} y1={cy} x2={pos.x} y2={pos.y} stroke={color} strokeWidth={isHot ? 2.6 : 1.5} opacity={hovered === null || isHot ? 0.72 : 0.22} />
            <circle cx={pos.x} cy={pos.y} r={isHot ? r + 2 : r} fill={color} opacity={hovered === null || isHot ? 0.92 : 0.45} stroke="var(--bg-elevated)" strokeWidth={2} />
            <text x={lblPos.x} y={lblPos.y + 3} textAnchor={anchor} className="chart-axis-label">
              {truncateLabel(d.label, 14)} ({formatCompact(d.value)})
            </text>
          </g>
        )
      })}
      <circle cx={cx} cy={cy} r={24} fill="var(--accent)" stroke="var(--bg-elevated)" strokeWidth={3} />
      <text x={cx} y={cy + 3.5} textAnchor="middle" fill="var(--accent-contrast)" fontSize="9.5" fontWeight="700">
        {truncateLabel(title || 'Hub', 8)}
      </text>
    </svg>
  )
}

export function CustomKPICardsGrid({ data, total, avg, onHover, onLeave }) {
  return (
    <div className="custom-kpi-mini-grid">
      {data.map((d, i) => {
        const color = PALETTE[i % PALETTE.length]
        const share = total > 0 ? ((Math.abs(d.value) / total) * 100).toFixed(1) : '0.0'
        const vsAvg = avg !== 0 ? (((d.value - avg) / Math.abs(avg)) * 100).toFixed(1) : '0.0'
        return (
          <div
            key={i}
            className="custom-kpi-mini-card"
            onMouseEnter={e => onHover(e, makeTip(d, total, avg, color))}
            onMouseMove={e => onHover(e, makeTip(d, total, avg, color))}
            onMouseLeave={onLeave}
          >
            <span className="custom-kpi-mini-label" title={d.label}>{d.label}</span>
            <strong className="custom-kpi-mini-val">{formatFull(d.value)}</strong>
            <div className="custom-kpi-mini-meta">
              <span>{share}% share</span>
              <span style={{ color: Number(vsAvg) >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {Number(vsAvg) >= 0 ? '+' : ''}{vsAvg}% vs avg
              </span>
            </div>
            <div className="custom-decomp-bar-track">
              <div className="custom-decomp-bar-fill" style={{ width: `${Math.min(100, Number(share))}%`, background: color }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function CustomWordCloud({ data, total, avg, onHover, onLeave }) {
  const maxAbs = Math.max(...data.map(d => Math.abs(d.value)), 1)
  const minAbs = Math.min(...data.map(d => Math.abs(d.value)), maxAbs)
  const span = maxAbs - minAbs || 1

  return (
    <div className="custom-word-cloud" role="img" aria-label="Word cloud weighted by value">
      {data.map((d, i) => {
        const weight = (Math.abs(d.value) - minAbs) / span
        const fontSize = Math.round(12 + weight * 16)
        const color = PALETTE[i % PALETTE.length]
        return (
          <button
            key={i}
            type="button"
            className="custom-word-tag"
            style={{
              fontSize: `${fontSize}px`,
              color,
              borderColor: 'var(--border)',
              background: 'var(--bg-hover)',
            }}
            onMouseEnter={e => onHover(e, makeTip(d, total, avg, color))}
            onMouseMove={e => onHover(e, makeTip(d, total, avg, color))}
            onMouseLeave={onLeave}
          >
            <span>{d.label}</span>
            <small>{formatCompact(d.value)}</small>
          </button>
        )
      })}
    </div>
  )
}

export function CustomKPISparkVisual({ data, color, title, total, avg }) {
  const maxVal = Math.max(...data.map(d => d.value), 1)
  const minVal = Math.min(...data.map(d => d.value), 0)
  const span = maxVal - minVal || 1
  const W = 420
  const H = 110
  const pts = data.map((d, i) => ({
    x: data.length <= 1 ? W / 2 : 12 + (i / (data.length - 1)) * (W - 24),
    y: H - 14 - ((d.value - minVal) / span) * (H - 28),
  }))
  const line = buildSmoothPath(pts)
  const area = buildSmoothAreaPath(pts, H - 10)
  const latest = data[data.length - 1] || { label: '', value: 0 }
  const first = data[0] || { value: 0 }
  const deltaPct = first.value !== 0 ? (((latest.value - first.value) / Math.abs(first.value)) * 100).toFixed(1) : '0.0'
  const topItem = [...data].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0]

  return (
    <div className="custom-kpi-spark-wrap">
      <div className="custom-kpi-spark-top">
        <div>
          <div className="custom-kpi-spark-kicker">{title || 'Total Magnitude'}</div>
          <div className="custom-kpi-spark-hero">{formatFull(total)}</div>
        </div>
        <div className="custom-kpi-spark-stats">
          <span className="custom-kpi-spark-pill">Avg: {formatCompact(avg)}</span>
          {topItem && <span className="custom-kpi-spark-pill">Peak: {truncateLabel(topItem.label, 12)} ({formatCompact(topItem.value)})</span>}
          <span className="custom-kpi-spark-pill" style={{ color: Number(deltaPct) >= 0 ? 'var(--green)' : 'var(--red)' }}>
            Span: {Number(deltaPct) >= 0 ? '+' : ''}{deltaPct}%
          </span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="custom-kpi-spark-svg" role="img" aria-label="Power BI KPI sparkline">
        <defs>
          <linearGradient id="kpiSparkGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.32} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {area && <path d={area} fill="url(#kpiSparkGrad)" />}
        {pts.length > 1 && <path d={line} fill="none" stroke={color} strokeWidth={2.5} />}
        {pts.map((p, idx) => (
          <circle key={idx} cx={p.x} cy={p.y} r={idx === pts.length - 1 ? 4.5 : 2.5} fill={color} />
        ))}
      </svg>
    </div>
  )
}

export function CustomWaffleChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const { tiles, legend } = useMemo(() => {
    const sum = data.reduce((s, d) => s + Math.abs(d.value), 0) || 1
    const items = data.slice(0, 8).map((d, i) => ({
      ...d,
      i,
      color: PALETTE[i % PALETTE.length],
      pct: (Math.abs(d.value) / sum) * 100,
    }))
    const rawCounts = items.map(it => Math.floor(it.pct))
    let used = rawCounts.reduce((s, c) => s + c, 0)
    const remainders = items
      .map((it, idx) => ({ idx, rem: it.pct - rawCounts[idx] }))
      .sort((a, b) => b.rem - a.rem)
    let r = 0
    while (used < 100 && remainders.length) {
      rawCounts[remainders[r % remainders.length].idx] += 1
      used += 1
      r += 1
    }
    const grid = []
    items.forEach((it, idx) => {
      for (let c = 0; c < rawCounts[idx]; c++) {
        if (grid.length < 100) grid.push({ idx, item: it })
      }
    })
    while (grid.length < 100) grid.push({ idx: -1, item: null })
    return { tiles: grid, legend: items }
  }, [data])

  return (
    <div className="custom-split-layout">
      <div className="custom-waffle-grid" role="img" aria-label="100-tile proportional waffle chart">
        {tiles.map((t, cellIdx) => {
          const isHot = hovered !== null && hovered === t.idx
          return (
            <div
              key={cellIdx}
              className="custom-waffle-cell"
              style={{
                background: t.item ? t.item.color : 'var(--bg-hover)',
                opacity: hovered === null || isHot ? 0.92 : 0.3,
              }}
              onMouseEnter={e => {
                if (!t.item) return
                setHovered(t.idx)
                onHover(e, makeTip(t.item, total, avg, t.item.color))
              }}
              onMouseLeave={() => { setHovered(null); onLeave() }}
            />
          )
        })}
      </div>
      <div className="custom-legend-list">
        {legend.map(it => (
          <div
            key={it.i}
            className={`custom-legend-row${hovered === it.i ? ' active' : ''}`}
            onMouseEnter={e => { setHovered(it.i); onHover(e, makeTip(it, total, avg, it.color)) }}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <span className="custom-legend-dot" style={{ background: it.color }} />
            <span className="custom-legend-name">{it.label}</span>
            <span className="custom-legend-val">{formatCompact(it.value)}</span>
            <span className="custom-legend-pct">{it.pct.toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function CustomMekkoChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const cols = useMemo(() => {
    const sum = data.reduce((s, d) => s + Math.abs(d.value), 0) || 1
    const maxV = Math.max(...data.map(d => Math.abs(d.value)), 1)
    let xAcc = 0
    const out = []
    for (let i = 0; i < data.length; i++) {
      const d = data[i]
      const absV = Math.abs(d.value)
      const wPct = (absV / sum) * 100
      const hPct = (absV / maxV) * 100
      const x = xAcc
      xAcc += wPct
      out.push({ ...d, i, x, wPct, hPct, color: PALETTE[i % PALETTE.length] })
    }
    return out
  }, [data])

  const W = 560
  const H = 260
  const padB = 26
  const ch = H - padB - 12

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Marimekko proportional mosaic chart">
      {cols.map(c => {
        const x = (c.x / 100) * (W - 16) + 8
        const w = Math.max(4, (c.wPct / 100) * (W - 16) - 2)
        const h = Math.max(12, (c.hPct / 100) * ch)
        const y = 12 + (ch - h)
        const isHot = hovered === c.i
        return (
          <g
            key={c.i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(c.i); onHover(e, makeTip(c, total, avg, c.color)) }}
            onMouseMove={e => onHover(e, makeTip(c, total, avg, c.color))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={x} y={y} width={w} height={h} rx={4} fill={c.color} opacity={hovered === null || isHot ? 0.92 : 0.45} />
            {w > 46 && h > 36 && (
              <text x={x + w / 2} y={y + h / 2 + 4} textAnchor="middle" className="chart-slice-pct">
                {Math.round(c.wPct)}%
              </text>
            )}
            {w > 38 && (
              <text x={x + w / 2} y={H - 8} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(c.label, Math.max(4, Math.floor(w / 7)))}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomBumpRankChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const ranked = useMemo(
    () => [...data].map((d, i) => ({ ...d, i })).sort((a, b) => b.value - a.value).slice(0, 8),
    [data]
  )
  const maxAbs = Math.max(...ranked.map(d => Math.abs(d.value)), 1)

  return (
    <div className="custom-rank-ladder" role="img" aria-label="Ranked leaderboard visual">
      {ranked.map((d, rankIdx) => {
        const color = PALETTE[rankIdx % PALETTE.length]
        const share = total > 0 ? ((Math.abs(d.value) / total) * 100).toFixed(1) : '0.0'
        const barW = (Math.abs(d.value) / maxAbs) * 100
        const isHot = hovered === rankIdx
        return (
          <div
            key={d.i}
            className={`custom-rank-row${isHot ? ' active' : ''}`}
            onMouseEnter={e => { setHovered(rankIdx); onHover(e, makeTip(d, total, avg, color)) }}
            onMouseMove={e => onHover(e, makeTip(d, total, avg, color))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <span className="custom-rank-badge" style={{ background: rankIdx === 0 ? color : 'var(--bg-hover)', color: rankIdx === 0 ? '#fff' : 'var(--text-primary)' }}>
              #{rankIdx + 1}
            </span>
            <span className="custom-rank-name" title={d.label}>{d.label}</span>
            <div className="custom-rank-bar-wrap">
              <div className="custom-decomp-bar-fill" style={{ width: `${barW}%`, background: color }} />
            </div>
            <span className="custom-rank-val">{formatFull(d.value)}</span>
            <span className="custom-rank-pct">{share}%</span>
          </div>
        )
      })}
    </div>
  )
}

export function CustomTableChart({ data, total, avg }) {
  const maxAbs = Math.max(...data.map(d => Math.abs(d.value)), 1)
  return (
    <div className="table-scroll" style={{ maxHeight: 270, overflowY: 'auto' }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Category</th>
            <th>Value</th>
            <th>Scale</th>
            <th>Share</th>
            <th>vs Avg</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => {
            const share = total > 0 ? ((Math.abs(d.value) / total) * 100).toFixed(1) : '0.0'
            const vsAvg = avg !== 0 ? (((d.value - avg) / Math.abs(avg)) * 100).toFixed(1) : '0.0'
            const barW = Math.round((Math.abs(d.value) / maxAbs) * 100)
            return (
              <tr key={i}>
                <td>{d.label}</td>
                <td>{formatFull(d.value)}</td>
                <td style={{ minWidth: 80 }}>
                  <div className="custom-decomp-bar-track">
                    <div className="custom-decomp-bar-fill" style={{ width: `${barW}%`, background: PALETTE[i % PALETTE.length] }} />
                  </div>
                </td>
                <td>{share}%</td>
                <td style={{ color: Number(vsAvg) >= 0 ? 'var(--green)' : 'var(--red)' }}>
                  {Number(vsAvg) >= 0 ? '+' : ''}{vsAvg}%
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
