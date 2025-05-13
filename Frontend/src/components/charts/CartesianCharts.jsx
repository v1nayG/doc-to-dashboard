import { useMemo, useState } from 'react'
import {
  PALETTE,
  buildSmoothAreaPath,
  buildSmoothPath,
  computeNiceScale,
  computeQuartiles,
  formatCompact,
  formatFull,
  shouldShowXLabel,
  truncateLabel,
} from './chartScale'

const W = 560
const H = 280

const measureLeftPad = (ticks) => {
  const maxLen = Math.max(...ticks.map(t => formatCompact(t).length), 3)
  return Math.min(82, Math.max(46, maxLen * 7.2 + 14))
}

const showPointDetails = (item, total, avg) => {
  const share = total > 0 ? ((Math.abs(item.value) / total) * 100).toFixed(1) : '0.0'
  const vsAvg = avg !== 0 ? (((item.value - avg) / Math.abs(avg)) * 100).toFixed(1) : '0.0'
  return {
    title: item.label,
    rows: [
      { label: 'Value', value: formatFull(item.value), color: item.color },
      { label: 'Share', value: `${share}%` },
      { label: 'vs Avg', value: `${Number(vsAvg) >= 0 ? '+' : ''}${vsAvg}%` },
    ],
  }
}

export function CustomColumnChart({ data, color, total, avg, anchorZero = true, uid = 'col', onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals), Math.max(...vals), 5, anchorZero)
  }, [data, anchorZero])

  const padL = measureLeftPad(scale.ticks)
  const padR = 16
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const zeroY = toY(Math.max(scale.min, Math.min(scale.max, 0)))
  const slotW = cw / Math.max(1, data.length)
  const barW = Math.min(44, Math.max(10, slotW * 0.62))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Clustered column chart">
      <defs>
        <linearGradient id={`colGrad_${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={1} />
          <stop offset="100%" stopColor={color} stopOpacity={0.76} />
        </linearGradient>
      </defs>
      <line x1={padL} y1={padT} x2={padL} y2={H - padB} className="chart-axis-zero" />
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const cx = padL + i * slotW + slotW / 2
        const x = cx - barW / 2
        const valY = toY(d.value)
        const y = d.value >= 0 ? valY : zeroY
        const barH = Math.max(2, Math.abs(zeroY - valY))
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => {
              setHovered(i)
              onHover(e, showPointDetails({ ...d, color }, total, avg))
            }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={padL + i * slotW} y={padT} width={slotW} height={ch} fill={isHot ? 'var(--bg-hover)' : 'transparent'} rx={4} />
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={4}
              fill={`url(#colGrad_${uid})`}
              stroke={color}
              strokeWidth={isHot ? 1.5 : 0.75}
              opacity={hovered === null || isHot ? 1 : 0.45}
            />
            {(data.length <= 9 || isHot) && (
              <text
                x={cx}
                y={d.value >= 0 ? Math.max(padT - 5, y - 5) : y + barH + 12}
                textAnchor="middle"
                className="chart-value-label"
              >
                {formatCompact(d.value)}
              </text>
            )}
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={cx} y={H - 16} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(d.label, data.length > 7 ? 8 : 13)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomHorizontalBarChart({ data, color, total, avg, uid = 'hbar', onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(0, ...vals), Math.max(0, ...vals), 5)
  }, [data])

  const padL = 112
  const padR = 54
  const padT = 12
  const padB = 30
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toX = v => padL + ((v - scale.min) / span) * cw
  const zeroX = toX(0)
  const rowH = ch / Math.max(1, data.length)
  const barH = Math.min(26, Math.max(8, rowH * 0.62))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Clustered bar chart">
      <defs>
        <linearGradient id={`hbarGrad_${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={color} stopOpacity={0.78} />
          <stop offset="100%" stopColor={color} stopOpacity={1} />
        </linearGradient>
      </defs>
      <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} className="chart-axis-zero" />
      {scale.ticks.map(t => {
        const x = toX(t)
        return (
          <g key={t}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={x} y={H - 10} textAnchor="middle" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const cy = padT + i * rowH + rowH / 2
        const vx = toX(d.value)
        const x = d.value >= 0 ? zeroX : vx
        const bw = Math.max(2, Math.abs(vx - zeroX))
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => {
              setHovered(i)
              onHover(e, showPointDetails({ ...d, color }, total, avg))
            }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={padL} y={padT + i * rowH} width={cw} height={rowH} fill={isHot ? 'var(--bg-hover)' : 'transparent'} rx={4} />
            <text x={padL - 8} y={cy + 4} textAnchor="end" className="chart-axis-label">{truncateLabel(d.label, 15)}</text>
            <rect x={x} y={cy - barH / 2} width={bw} height={barH} rx={4} fill={`url(#hbarGrad_${uid})`} stroke={color} strokeWidth={isHot ? 1.5 : 0.75} opacity={hovered === null || isHot ? 1 : 0.45} />
            <text x={d.value >= 0 ? x + bw + 6 : x - 6} y={cy + 4} textAnchor={d.value >= 0 ? 'start' : 'end'} className="chart-value-label">
              {formatCompact(d.value)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomLineChart({ data, color, total, avg, isArea = false, anchorZero = true, uid = '0', onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals), Math.max(...vals), 5, anchorZero)
  }, [data, anchorZero])

  const padL = measureLeftPad(scale.ticks)
  const padR = 20
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const toX = i => (data.length <= 1 ? padL + cw / 2 : padL + (i / (data.length - 1)) * cw)
  const baseY = toY(Math.max(scale.min, Math.min(scale.max, 0)))

  const pts = data.map((d, i) => ({ x: toX(i), y: toY(d.value), d, i }))
  const smoothPath = buildSmoothPath(pts)
  const areaPath = buildSmoothAreaPath(pts, baseY)
  const avgY = toY(avg)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label={isArea ? 'Area chart' : 'Line chart'}>
      {isArea && (
        <defs>
          <linearGradient id={`customArea_${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.36} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
      )}
      <line x1={padL} y1={padT} x2={padL} y2={H - padB} className="chart-axis-zero" />
      <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} className="chart-axis-zero" />
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.length > 1 && avgY >= padT && avgY <= H - padB && (
        <line x1={padL} y1={avgY} x2={W - padR} y2={avgY} stroke="var(--text-muted)" strokeWidth={1} strokeDasharray="4 4" opacity={0.5} />
      )}
      {isArea && areaPath && <path d={areaPath} fill={`url(#customArea_${uid})`} />}
      {pts.length > 1 && (
        <path fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" d={smoothPath} />
      )}
      {hovered !== null && pts[hovered] && (
        <g pointerEvents="none">
          <line x1={pts[hovered].x} y1={padT} x2={pts[hovered].x} y2={H - padB} stroke={color} strokeWidth={1.1} strokeDasharray="3 3" opacity={0.7} />
          <line x1={padL} y1={pts[hovered].y} x2={W - padR} y2={pts[hovered].y} stroke={color} strokeWidth={1.1} strokeDasharray="3 3" opacity={0.55} />
        </g>
      )}
      {pts.map(({ x, y, d, i }) => {
        const isHot = hovered === i
        const slotW = cw / Math.max(1, data.length)
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => {
              setHovered(i)
              onHover(e, showPointDetails({ ...d, color }, total, avg))
            }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={x - slotW / 2} y={padT} width={slotW} height={ch} fill="transparent" />
            <circle cx={x} cy={y} r={isHot ? 6 : 3.5} fill={isHot ? 'var(--bg-elevated)' : color} stroke={color} strokeWidth={isHot ? 2.5 : 1.5} />
            {(data.length <= 8 || isHot) && (
              <text x={x} y={Math.max(padT - 5, y - 9)} textAnchor="middle" className="chart-value-label">{formatCompact(d.value)}</text>
            )}
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={x} y={H - 16} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(d.label, data.length > 7 ? 8 : 13)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomComboChart({ data, color, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(0, ...vals), Math.max(0, ...vals), 5)
  }, [data])

  const padL = measureLeftPad(scale.ticks)
  const padR = 16
  const padT = 26
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const zeroY = toY(0)
  const slotW = cw / Math.max(1, data.length)
  const barW = Math.min(38, Math.max(10, slotW * 0.56))
  const avgY = toY(avg)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Line and clustered column combo chart">
      <g transform={`translate(${padL}, 8)`}>
        <rect x={0} y={0} width={10} height={10} rx={2} fill={color} />
        <text x={14} y={8.5} className="chart-axis-tick">Value</text>
        <line x1={58} y1={5} x2={74} y2={5} stroke="#f59e0b" strokeWidth={2.5} />
        <text x={78} y={8.5} className="chart-axis-tick">Mean ({formatCompact(avg)})</text>
      </g>
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const cx = padL + i * slotW + slotW / 2
        const valY = toY(d.value)
        const y = d.value >= 0 ? valY : zeroY
        const barH = Math.max(2, Math.abs(zeroY - valY))
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={cx - barW / 2} y={y} width={barW} height={barH} rx={4} fill={color} opacity={hovered === null || isHot ? 0.9 : 0.45} />
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={cx} y={H - 16} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(d.label, data.length > 7 ? 8 : 12)}
              </text>
            )}
          </g>
        )
      })}
      <line x1={padL} y1={avgY} x2={W - padR} y2={avgY} stroke="#f59e0b" strokeWidth={2.2} />
      {data.map((d, i) => {
        const cx = padL + i * slotW + slotW / 2
        return <circle key={i} cx={cx} cy={avgY} r={hovered === i ? 4.5 : 2.5} fill="#f59e0b" />
      })}
    </svg>
  )
}

export function CustomWaterfallChart({ data, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const steps = useMemo(() => {
    let run = 0
    const list = []
    for (const d of data) {
      const start = run
      const end = run + d.value
      run = end
      list.push({ label: d.label, value: d.value, start, end, isTotal: false })
    }
    list.push({ label: 'Net Total', value: run, start: 0, end: run, isTotal: true })
    return list
  }, [data])

  const scale = useMemo(() => {
    const allPts = steps.flatMap(s => [s.start, s.end, 0])
    return computeNiceScale(Math.min(...allPts), Math.max(...allPts), 5)
  }, [steps])

  const padL = measureLeftPad(scale.ticks)
  const padR = 16
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const slotW = cw / Math.max(1, steps.length)
  const barW = Math.min(40, Math.max(10, slotW * 0.6))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Waterfall chart">
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {steps.map((s, i) => {
        const cx = padL + i * slotW + slotW / 2
        const y1 = toY(Math.max(s.start, s.end))
        const y2 = toY(Math.min(s.start, s.end))
        const barH = Math.max(2, y2 - y1)
        const fill = s.isTotal ? '#3b82f6' : s.value >= 0 ? '#10b981' : '#ef4444'
        const isHot = hovered === i
        const prev = i > 0 ? steps[i - 1] : null
        const prevX = padL + (i - 1) * slotW + slotW / 2 + barW / 2
        const connY = prev ? toY(prev.end) : null
        const tip = {
          title: s.label,
          rows: [
            { label: s.isTotal ? 'Total' : 'Delta', value: `${!s.isTotal && s.value > 0 ? '+' : ''}${formatFull(s.value)}`, color: fill },
            { label: 'Running', value: formatFull(s.end) },
          ],
        }
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, tip) }}
            onMouseMove={e => onHover(e, tip)}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            {prev && !s.isTotal && (
              <line x1={prevX} y1={connY} x2={cx - barW / 2} y2={connY} stroke="var(--text-muted)" strokeDasharray="3 3" strokeWidth={1} opacity={0.6} />
            )}
            <rect x={cx - barW / 2} y={y1} width={barW} height={barH} rx={4} fill={fill} opacity={hovered === null || isHot ? 0.94 : 0.48} />
            {(steps.length <= 9 || isHot) && (
              <text x={cx} y={Math.max(padT - 5, y1 - 5)} textAnchor="middle" className="chart-value-label">
                {`${!s.isTotal && s.value > 0 ? '+' : ''}${formatCompact(s.value)}`}
              </text>
            )}
            {shouldShowXLabel(i, steps.length, 8) && (
              <text x={cx} y={H - 16} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(s.label, steps.length > 7 ? 8 : 12)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomScatterChart({ data, color, total, avg, anchorZero = true, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals), Math.max(...vals), 5, anchorZero)
  }, [data, anchorZero])
  const maxAbs = Math.max(...data.map(d => Math.abs(d.value)), 1)

  const padL = measureLeftPad(scale.ticks)
  const padR = 24
  const padT = 20
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const toX = i => (data.length <= 1 ? padL + cw / 2 : padL + (i / (data.length - 1)) * cw)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Scatter bubble chart">
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const cx = toX(i)
        const cy = toY(d.value)
        const r = 6 + (Math.abs(d.value) / maxAbs) * 14
        const isHot = hovered === i
        const dotColor = PALETTE[i % PALETTE.length] || color
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color: dotColor }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color: dotColor }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <line x1={cx} y1={padT} x2={cx} y2={H - padB} className="chart-grid-line" opacity={0.45} />
            {isHot && (
              <line x1={padL} y1={cy} x2={W - padR} y2={cy} stroke={dotColor} strokeDasharray="3 3" strokeWidth={1.2} />
            )}
            <circle cx={cx} cy={cy} r={isHot ? r + 2 : r} fill={dotColor} fillOpacity={isHot ? 0.85 : 0.55} stroke={dotColor} strokeWidth={2} />
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={cx} y={H - 16} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(d.label, data.length > 7 ? 8 : 12)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomLollipopChart({ data, color, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(0, ...vals), Math.max(0, ...vals), 5)
  }, [data])

  const padL = measureLeftPad(scale.ticks)
  const padR = 16
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const zeroY = toY(0)
  const slotW = cw / Math.max(1, data.length)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Lollipop chart">
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const cx = padL + i * slotW + slotW / 2
        const vy = toY(d.value)
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={padL + i * slotW} y={padT} width={slotW} height={ch} fill={isHot ? 'var(--bg-hover)' : 'transparent'} rx={4} />
            <line x1={cx} y1={zeroY} x2={cx} y2={vy} stroke={color} strokeWidth={3} strokeLinecap="round" opacity={hovered === null || isHot ? 0.9 : 0.45} />
            <circle cx={cx} cy={vy} r={isHot ? 8 : 6.5} fill={color} stroke="var(--bg-elevated)" strokeWidth={2} />
            {(data.length <= 9 || isHot) && (
              <text x={cx} y={d.value >= 0 ? Math.max(padT - 6, vy - 11) : vy + 18} textAnchor="middle" className="chart-value-label">
                {formatCompact(d.value)}
              </text>
            )}
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={cx} y={H - 16} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(d.label, data.length > 7 ? 8 : 12)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomBulletChart({ data, color, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(0, Math.max(0, ...vals, avg * 1.15), 5)
  }, [data, avg])

  const padL = 112
  const padR = 54
  const padT = 14
  const padB = 30
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toX = v => padL + ((Math.max(0, v) - scale.min) / span) * cw
  const rowH = ch / Math.max(1, data.length)
  const bandH = Math.min(24, Math.max(10, rowH * 0.65))
  const targetX = toX(avg)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Bullet chart">
      {scale.ticks.map(t => {
        const x = toX(t)
        return (
          <g key={t}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} className="chart-grid-line" />
            <text x={x} y={H - 10} textAnchor="middle" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const cy = padT + i * rowH + rowH / 2
        const vx = toX(Math.max(0, d.value))
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <text x={padL - 8} y={cy + 4} textAnchor="end" className="chart-axis-label">{truncateLabel(d.label, 15)}</text>
            <rect x={padL} y={cy - bandH / 2} width={cw} height={bandH} rx={4} fill="var(--bg-hover)" />
            <rect x={padL} y={cy - bandH / 2} width={cw * 0.72} height={bandH} rx={4} fill="var(--border)" opacity={0.55} />
            <rect x={padL} y={cy - bandH * 0.28} width={Math.max(2, vx - padL)} height={bandH * 0.56} rx={3} fill={color} opacity={hovered === null || isHot ? 0.96 : 0.55} />
            <line x1={targetX} y1={cy - bandH * 0.45} x2={targetX} y2={cy + bandH * 0.45} stroke="var(--text-primary)" strokeWidth={2.2} />
            <text x={W - padR + 8} y={cy + 4} textAnchor="start" className="chart-value-label">{formatCompact(d.value)}</text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomButterflyChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const diffs = useMemo(() => data.map(d => ({ ...d, diff: d.value - avg })), [data, avg])
  const maxAbsDiff = Math.max(...diffs.map(d => Math.abs(d.diff)), 1)
  const scale = useMemo(() => computeNiceScale(-maxAbsDiff, maxAbsDiff, 5), [maxAbsDiff])

  const padL = 112
  const padR = 54
  const padT = 22
  const padB = 30
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toX = v => padL + ((v - scale.min) / span) * cw
  const zeroX = toX(0)
  const rowH = ch / Math.max(1, diffs.length)
  const barH = Math.min(24, Math.max(8, rowH * 0.6))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Butterfly diverging chart">
      <text x={zeroX} y={13} textAnchor="middle" className="chart-axis-tick">Baseline Avg: {formatCompact(avg)}</text>
      {scale.ticks.map(t => {
        const x = toX(t)
        return (
          <g key={t}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={x} y={H - 10} textAnchor="middle" className="chart-axis-tick">{t > 0 ? `+${formatCompact(t)}` : formatCompact(t)}</text>
          </g>
        )
      })}
      {diffs.map((d, i) => {
        const cy = padT + i * rowH + rowH / 2
        const vx = toX(d.diff)
        const x = d.diff >= 0 ? zeroX : vx
        const bw = Math.max(2, Math.abs(vx - zeroX))
        const fill = d.diff >= 0 ? '#10b981' : '#ef4444'
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color: fill }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color: fill }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <text x={padL - 8} y={cy + 4} textAnchor="end" className="chart-axis-label">{truncateLabel(d.label, 15)}</text>
            <rect x={x} y={cy - barH / 2} width={bw} height={barH} rx={4} fill={fill} opacity={hovered === null || isHot ? 0.92 : 0.45} />
            <text x={d.diff >= 0 ? x + bw + 5 : x - 5} y={cy + 4} textAnchor={d.diff >= 0 ? 'start' : 'end'} className="chart-value-label">
              {d.diff >= 0 ? `+${formatCompact(d.diff)}` : formatCompact(d.diff)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomParetoChart({ data, color, total, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const sorted = useMemo(() => {
    const list = [...data].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    const sum = list.reduce((s, d) => s + Math.abs(d.value), 0) || 1
    let run = 0
    const out = []
    for (const d of list) {
      run += Math.abs(d.value)
      out.push({ ...d, cumPct: (run / sum) * 100 })
    }
    return out
  }, [data])

  const scale = useMemo(() => {
    const vals = sorted.map(d => Math.abs(d.value))
    return computeNiceScale(0, Math.max(0, ...vals), 5)
  }, [sorted])

  const padL = measureLeftPad(scale.ticks)
  const padR = 42
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const toPctY = pct => padT + ((100 - pct) / 100) * ch
  const slotW = cw / Math.max(1, sorted.length)
  const barW = Math.min(38, Math.max(10, slotW * 0.58))
  const linePts = sorted.map((d, i) => `${padL + i * slotW + slotW / 2},${toPctY(d.cumPct)}`).join(' ')

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Pareto 80/20 chart">
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {[0, 25, 50, 75, 100].map(pct => (
        <text key={pct} x={W - padR + 6} y={toPctY(pct) + 3.5} textAnchor="start" className="chart-axis-tick">{pct}%</text>
      ))}
      <line x1={padL} y1={toPctY(80)} x2={W - padR} y2={toPctY(80)} stroke="#f59e0b" strokeDasharray="3 3" strokeWidth={1} opacity={0.55} />
      {sorted.map((d, i) => {
        const cx = padL + i * slotW + slotW / 2
        const valY = toY(Math.abs(d.value))
        const barH = Math.max(2, toY(0) - valY)
        const isHot = hovered === i
        const tip = {
          title: d.label,
          rows: [
            { label: 'Value', value: formatFull(d.value), color },
            { label: 'Share', value: `${total > 0 ? ((Math.abs(d.value) / total) * 100).toFixed(1) : '0.0'}%` },
            { label: 'Cumulative', value: `${d.cumPct.toFixed(1)}%`, color: '#f59e0b' },
          ],
        }
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, tip) }}
            onMouseMove={e => onHover(e, tip)}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={cx - barW / 2} y={valY} width={barW} height={barH} rx={4} fill={color} opacity={hovered === null || isHot ? 0.9 : 0.45} />
            {shouldShowXLabel(i, sorted.length, 8) && (
              <text x={cx} y={H - 16} textAnchor="middle" className="chart-axis-label">
                {truncateLabel(d.label, sorted.length > 7 ? 8 : 12)}
              </text>
            )}
          </g>
        )
      })}
      {sorted.length > 1 && <polyline fill="none" stroke="#f59e0b" strokeWidth={2.2} points={linePts} />}
      {sorted.map((d, i) => (
        <circle key={i} cx={padL + i * slotW + slotW / 2} cy={toPctY(d.cumPct)} r={hovered === i ? 5 : 3} fill="#f59e0b" />
      ))}
    </svg>
  )
}

export function CustomHistogramChart({ data, color, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const bins = useMemo(() => {
    const vals = data.map(d => d.value)
    const minV = Math.min(...vals)
    const maxV = Math.max(...vals)
    const binCount = Math.min(6, Math.max(3, Math.ceil(Math.sqrt(vals.length))))
    if (minV === maxV) {
      return [{ label: formatCompact(minV), count: vals.length, items: data.map(d => d.label) }]
    }
    const width = (maxV - minV) / binCount
    const list = Array.from({ length: binCount }, (_, idx) => {
      const lo = minV + idx * width
      const hi = lo + width
      return { lo, hi, label: `${formatCompact(lo)}–${formatCompact(hi)}`, count: 0, items: [] }
    })
    data.forEach(d => {
      const idx = Math.min(binCount - 1, Math.floor((d.value - minV) / width))
      list[idx].count += 1
      list[idx].items.push(d.label)
    })
    return list
  }, [data])

  const scale = useMemo(() => computeNiceScale(0, Math.max(...bins.map(b => b.count), 1), 4), [bins])
  const padL = 44
  const padR = 16
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const slotW = cw / Math.max(1, bins.length)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Histogram distribution chart">
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{t}</text>
          </g>
        )
      })}
      {bins.map((b, i) => {
        const x = padL + i * slotW + 2
        const bw = Math.max(8, slotW - 4)
        const vy = toY(b.count)
        const bh = Math.max(2, toY(0) - vy)
        const isHot = hovered === i
        const tip = {
          title: `Range: ${b.label}`,
          rows: [
            { label: 'Count', value: `${b.count} items`, color },
            ...(b.items.length ? [{ label: 'Items', value: b.items.slice(0, 3).join(', ') + (b.items.length > 3 ? '…' : '') }] : []),
          ],
        }
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, tip) }}
            onMouseMove={e => onHover(e, tip)}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={x} y={vy} width={bw} height={bh} rx={3} fill={color} opacity={hovered === null || isHot ? 0.9 : 0.45} />
            <text x={x + bw / 2} y={Math.max(padT - 5, vy - 5)} textAnchor="middle" className="chart-value-label">{b.count}</text>
            <text x={x + bw / 2} y={H - 16} textAnchor="middle" className="chart-axis-label">{b.label}</text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomRibbonChart({ data, color, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => Math.abs(d.value))
    return computeNiceScale(0, Math.max(0, ...vals), 5, true)
  }, [data])

  const padL = measureLeftPad(scale.ticks)
  const padR = 20
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const baseY = toY(0)
  const slotW = cw / Math.max(1, data.length)
  const colW = Math.min(34, Math.max(12, slotW * 0.44))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Power BI ribbon chart">
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        if (i === data.length - 1) return null
        const next = data[i + 1]
        const x1 = padL + i * slotW + slotW / 2 + colW / 2
        const x2 = padL + (i + 1) * slotW + slotW / 2 - colW / 2
        const y1 = toY(Math.abs(d.value))
        const y2 = toY(Math.abs(next.value))
        const mx = (x1 + x2) / 2
        const ribbonPath = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2} L ${x2} ${baseY} C ${mx} ${baseY}, ${mx} ${baseY}, ${x1} ${baseY} Z`
        return (
          <path key={`rib_${i}`} d={ribbonPath} fill={PALETTE[i % PALETTE.length] || color} opacity={hovered === null || hovered === i || hovered === i + 1 ? 0.25 : 0.08} />
        )
      })}
      {data.map((d, i) => {
        const cx = padL + i * slotW + slotW / 2
        const vy = toY(Math.abs(d.value))
        const bh = Math.max(2, baseY - vy)
        const fill = PALETTE[i % PALETTE.length] || color
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color: fill }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color: fill }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={cx - colW / 2} y={vy} width={colW} height={bh} rx={4} fill={fill} opacity={hovered === null || isHot ? 0.95 : 0.45} />
            {(data.length <= 9 || isHot) && (
              <text x={cx} y={Math.max(padT - 5, vy - 5)} textAnchor="middle" className="chart-value-label">{formatCompact(d.value)}</text>
            )}
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={cx} y={H - 16} textAnchor="middle" className="chart-axis-label">{truncateLabel(d.label, 11)}</text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomStacked100Chart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const segments = useMemo(() => {
    const sum = data.reduce((s, d) => s + Math.abs(d.value), 0) || 1
    let acc = 0
    const out = []
    for (let i = 0; i < data.length; i++) {
      const d = data[i]
      const pct = (Math.abs(d.value) / sum) * 100
      const start = acc
      acc += pct
      out.push({ ...d, i, pct, start, color: PALETTE[i % PALETTE.length] })
    }
    return out
  }, [data])

  const padL = 20
  const padR = 20
  const cw = W - padL - padR
  const barY = 54
  const barH = 54

  return (
    <div className="custom-stacked100-wrap">
      <svg viewBox={`0 0 ${W} 145`} className="custom-chart-svg" style={{ height: 145 }} role="img" aria-label="100% stacked composition bar">
        {[0, 25, 50, 75, 100].map(pct => {
          const x = padL + (pct / 100) * cw
          return (
            <g key={pct}>
              <line x1={x} y1={34} x2={x} y2={122} className="chart-grid-line" />
              <text x={x} y={24} textAnchor="middle" className="chart-axis-tick">{pct}%</text>
            </g>
          )
        })}
        {segments.map(s => {
          const x = padL + (s.start / 100) * cw
          const w = Math.max(2, (s.pct / 100) * cw)
          const isHot = hovered === s.i
          return (
            <g
              key={s.i}
              className="chart-interactive-group"
              onMouseEnter={e => { setHovered(s.i); onHover(e, showPointDetails(s, total, avg)) }}
              onMouseMove={e => onHover(e, showPointDetails(s, total, avg))}
              onMouseLeave={() => { setHovered(null); onLeave() }}
            >
              <rect x={x} y={barY} width={w} height={barH} fill={s.color} stroke="var(--bg-elevated)" strokeWidth={1.5} opacity={hovered === null || isHot ? 0.94 : 0.45} rx={3} />
              {w > 34 && (
                <text x={x + w / 2} y={barY + barH / 2 + 4} textAnchor="middle" className="chart-slice-pct">{Math.round(s.pct)}%</text>
              )}
            </g>
          )
        })}
      </svg>
      <div className="custom-legend-list" style={{ maxHeight: 118, overflowY: 'auto' }}>
        {segments.map(s => (
          <div
            key={s.i}
            className={`custom-legend-row${hovered === s.i ? ' active' : ''}`}
            onMouseEnter={e => { setHovered(s.i); onHover(e, showPointDetails(s, total, avg)) }}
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

export function CustomStepLineChart({ data, color, total, avg, anchorZero = true, uid = 'step', onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals), Math.max(...vals), 5, anchorZero)
  }, [data, anchorZero])

  const padL = measureLeftPad(scale.ticks)
  const padR = 20
  const padT = 22
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const toX = i => (data.length <= 1 ? padL + cw / 2 : padL + (i / (data.length - 1)) * cw)
  const baseY = toY(Math.max(scale.min, Math.min(scale.max, 0)))

  const pts = data.map((d, i) => ({ x: toX(i), y: toY(d.value), d, i }))
  const stepPath = pts.length
    ? pts.reduce((acc, p, idx) => (idx === 0 ? `M ${p.x} ${p.y}` : `${acc} H ${p.x} V ${p.y}`), '')
    : ''
  const areaPath = pts.length ? `${stepPath} L ${pts[pts.length - 1].x} ${baseY} L ${pts[0].x} ${baseY} Z` : ''

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Step area line chart">
      <defs>
        <linearGradient id={`stepArea_${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {areaPath && <path d={areaPath} fill={`url(#stepArea_${uid})`} />}
      {stepPath && <path d={stepPath} fill="none" stroke={color} strokeWidth={2.4} />}
      {hovered !== null && pts[hovered] && (
        <line x1={pts[hovered].x} y1={padT} x2={pts[hovered].x} y2={H - padB} stroke={color} strokeDasharray="3 3" strokeWidth={1.1} />
      )}
      {pts.map(({ x, y, d, i }) => {
        const isHot = hovered === i
        const slotW = cw / Math.max(1, data.length)
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={x - slotW / 2} y={padT} width={slotW} height={ch} fill="transparent" />
            <circle cx={x} cy={y} r={isHot ? 5.5 : 3.5} fill={isHot ? 'var(--bg-elevated)' : color} stroke={color} strokeWidth={2} />
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={x} y={H - 16} textAnchor="middle" className="chart-axis-label">{truncateLabel(d.label, 11)}</text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomBoxPlotChart({ data, color, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const stats = useMemo(() => computeQuartiles(data.map(d => d.value)), [data])
  const scale = useMemo(() => computeNiceScale(stats.min, stats.max, 5, false), [stats])

  const padL = 44
  const padR = 24
  const padT = 26
  const padB = 34
  const cw = W - padL - padR
  const span = scale.max - scale.min || 1
  const toX = v => padL + ((v - scale.min) / span) * cw

  const yBox = 86
  const boxH = 54
  const xMin = toX(stats.min)
  const xQ1 = toX(stats.q1)
  const xMed = toX(stats.median)
  const xMean = toX(stats.mean)
  const xQ3 = toX(stats.q3)
  const xMax = toX(stats.max)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Box and whisker distribution plot">
      {scale.ticks.map(t => {
        const x = toX(t)
        return (
          <g key={t}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} className="chart-grid-line" />
            <text x={x} y={H - 12} textAnchor="middle" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      <line x1={xMin} y1={yBox + boxH / 2} x2={xMax} y2={yBox + boxH / 2} stroke="var(--text-secondary)" strokeWidth={2} />
      <line x1={xMin} y1={yBox + 12} x2={xMin} y2={yBox + boxH - 12} stroke="var(--text-secondary)" strokeWidth={2.2} />
      <line x1={xMax} y1={yBox + 12} x2={xMax} y2={yBox + boxH - 12} stroke="var(--text-secondary)" strokeWidth={2.2} />
      <rect x={xQ1} y={yBox} width={Math.max(4, xQ3 - xQ1)} height={boxH} rx={6} fill={color} fillOpacity={0.28} stroke={color} strokeWidth={2.2} />
      <line x1={xMed} y1={yBox} x2={xMed} y2={yBox + boxH} stroke="var(--text-primary)" strokeWidth={2.8} />
      <polygon points={`${xMean},${yBox + boxH / 2 - 7} ${xMean + 7},${yBox + boxH / 2} ${xMean},${yBox + boxH / 2 + 7} ${xMean - 7},${yBox + boxH / 2}`} fill="#f59e0b" />

      <text x={xMin} y={yBox - 10} textAnchor="middle" className="chart-axis-tick">Min {formatCompact(stats.min)}</text>
      <text x={xMed} y={yBox - 10} textAnchor="middle" className="chart-value-label">Med {formatCompact(stats.median)}</text>
      <text x={xMax} y={yBox - 10} textAnchor="middle" className="chart-axis-tick">Max {formatCompact(stats.max)}</text>
      <text x={xQ1} y={yBox + boxH + 18} textAnchor="middle" className="chart-axis-tick">Q1 {formatCompact(stats.q1)}</text>
      <text x={xQ3} y={yBox + boxH + 18} textAnchor="middle" className="chart-axis-tick">Q3 {formatCompact(stats.q3)}</text>

      {data.map((d, i) => {
        const px = toX(d.value)
        const py = 192 + ((i % 3) - 1) * 14
        const isHot = hovered === i
        return (
          <circle
            key={i}
            cx={px}
            cy={py}
            r={isHot ? 7 : 5}
            fill={PALETTE[i % PALETTE.length]}
            stroke="var(--bg-elevated)"
            strokeWidth={1.5}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color: PALETTE[i % PALETTE.length] }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color: PALETTE[i % PALETTE.length] }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          />
        )
      })}
    </svg>
  )
}

export function CustomGanttChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const spans = useMemo(() => {
    let run = 0
    const out = []
    for (let i = 0; i < data.length; i++) {
      const d = data[i]
      const mag = Math.abs(d.value)
      const start = run
      const end = run + mag
      run = end
      out.push({ ...d, i, start, end, color: PALETTE[i % PALETTE.length] })
    }
    return { items: out, maxEnd: Math.max(run, 1) }
  }, [data])

  const scale = useMemo(() => computeNiceScale(0, spans.maxEnd, 5, true), [spans.maxEnd])
  const padL = 112
  const padR = 42
  const padT = 14
  const padB = 30
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toX = v => padL + ((v - scale.min) / span) * cw
  const rowH = ch / Math.max(1, spans.items.length)
  const barH = Math.min(22, Math.max(8, rowH * 0.58))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Gantt cumulative span timeline">
      {scale.ticks.map(t => {
        const x = toX(t)
        return (
          <g key={t}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} className="chart-grid-line" />
            <text x={x} y={H - 10} textAnchor="middle" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {spans.items.map(s => {
        const cy = padT + s.i * rowH + rowH / 2
        const x1 = toX(s.start)
        const x2 = toX(s.end)
        const bw = Math.max(4, x2 - x1)
        const isHot = hovered === s.i
        return (
          <g
            key={s.i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(s.i); onHover(e, showPointDetails(s, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails(s, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <line x1={padL} y1={cy} x2={W - padR} y2={cy} stroke="var(--border)" strokeWidth={1} opacity={0.45} />
            <text x={padL - 8} y={cy + 4} textAnchor="end" className="chart-axis-label">{truncateLabel(s.label, 15)}</text>
            <rect x={x1} y={cy - barH / 2} width={bw} height={barH} rx={4} fill={s.color} opacity={hovered === null || isHot ? 0.94 : 0.45} />
            <text x={x2 + 5} y={cy + 4} textAnchor="start" className="chart-value-label">{formatCompact(s.value)}</text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomDumbbellChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals, avg), Math.max(...vals, avg), 5, true)
  }, [data, avg])

  const padL = 112
  const padR = 56
  const padT = 24
  const padB = 30
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toX = v => padL + ((v - scale.min) / span) * cw
  const avgX = toX(avg)
  const rowH = ch / Math.max(1, data.length)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Dumbbell gap vs baseline chart">
      <text x={avgX} y={13} textAnchor="middle" className="chart-axis-tick">Avg: {formatCompact(avg)}</text>
      {scale.ticks.map(t => {
        const x = toX(t)
        return (
          <g key={t}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} className="chart-grid-line" />
            <text x={x} y={H - 10} textAnchor="middle" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      <line x1={avgX} y1={padT} x2={avgX} y2={H - padB} stroke="var(--text-muted)" strokeWidth={1.4} strokeDasharray="4 3" />
      {data.map((d, i) => {
        const cy = padT + i * rowH + rowH / 2
        const vx = toX(d.value)
        const diff = d.value - avg
        const lineColor = diff >= 0 ? '#10b981' : '#ef4444'
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color: lineColor }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color: lineColor }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <text x={padL - 8} y={cy + 4} textAnchor="end" className="chart-axis-label">{truncateLabel(d.label, 15)}</text>
            <line x1={avgX} y1={cy} x2={vx} y2={cy} stroke={lineColor} strokeWidth={3} opacity={hovered === null || isHot ? 0.85 : 0.35} />
            <circle cx={avgX} cy={cy} r={4} fill="var(--bg-elevated)" stroke="var(--text-muted)" strokeWidth={1.8} />
            <circle cx={vx} cy={cy} r={isHot ? 7 : 5.5} fill={lineColor} stroke="var(--bg-elevated)" strokeWidth={1.8} />
            <text x={Math.max(vx, avgX) + 8} y={cy + 4} textAnchor="start" className="chart-value-label">
              {diff >= 0 ? `+${formatCompact(diff)}` : formatCompact(diff)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomDotPlotChart({ data, color, total, avg, anchorZero = true, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals), Math.max(...vals), 5, anchorZero)
  }, [data, anchorZero])

  const padL = 112
  const padR = 54
  const padT = 14
  const padB = 30
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toX = v => padL + ((v - scale.min) / span) * cw
  const rowH = ch / Math.max(1, data.length)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Cleveland dot plot">
      {scale.ticks.map(t => {
        const x = toX(t)
        return (
          <g key={t}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} className={t === 0 ? 'chart-axis-zero' : 'chart-grid-line'} />
            <text x={x} y={H - 10} textAnchor="middle" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const cy = padT + i * rowH + rowH / 2
        const vx = toX(d.value)
        const isHot = hovered === i
        const dotColor = PALETTE[i % PALETTE.length] || color
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color: dotColor }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color: dotColor }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <line x1={padL} y1={cy} x2={W - padR} y2={cy} stroke="var(--border)" strokeWidth={1} strokeDasharray="2 3" />
            <text x={padL - 8} y={cy + 4} textAnchor="end" className="chart-axis-label">{truncateLabel(d.label, 15)}</text>
            <circle cx={vx} cy={cy} r={isHot ? 7.5 : 5.5} fill={dotColor} stroke="var(--bg-elevated)" strokeWidth={2} />
            <text x={vx + 10} y={cy + 4} textAnchor="start" className="chart-value-label">{formatCompact(d.value)}</text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomSlopeChart({ data, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals, avg), Math.max(...vals, avg), 5, false)
  }, [data, avg])

  const padL = 135
  const padR = 145
  const padT = 28
  const padB = 22
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const xLeft = padL
  const xRight = W - padR
  const avgY = toY(avg)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Slope comparison against mean">
      <text x={xLeft} y={14} textAnchor="middle" className="chart-axis-tick">Baseline ({formatCompact(avg)})</text>
      <text x={xRight} y={14} textAnchor="middle" className="chart-axis-tick">Actual Value</text>
      <line x1={xLeft} y1={padT} x2={xLeft} y2={H - padB} stroke="var(--border-strong)" strokeWidth={1.5} />
      <line x1={xRight} y1={padT} x2={xRight} y2={H - padB} stroke="var(--border-strong)" strokeWidth={1.5} />
      <circle cx={xLeft} cy={avgY} r={5} fill="var(--text-muted)" />
      {data.slice(0, 9).map((d, i) => {
        const yEnd = toY(d.value)
        const isUp = d.value >= avg
        const color = isUp ? '#10b981' : '#ef4444'
        const isHot = hovered === i
        const pct = avg !== 0 ? (((d.value - avg) / Math.abs(avg)) * 100).toFixed(1) : '0.0'
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <line x1={xLeft} y1={avgY} x2={xRight} y2={yEnd} stroke={color} strokeWidth={isHot ? 3 : 1.8} opacity={hovered === null || isHot ? 0.88 : 0.28} />
            <circle cx={xRight} cy={yEnd} r={isHot ? 6 : 4.2} fill={color} />
            <text x={xRight + 10} y={yEnd + 3.5} textAnchor="start" className="chart-axis-label">
              {truncateLabel(d.label, 12)} · {formatCompact(d.value)} ({Number(pct) >= 0 ? '+' : ''}{pct}%)
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function CustomControlBandChart({ data, color, total, avg, onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const stats = useMemo(() => {
    const variance = data.length
      ? data.reduce((s, d) => s + Math.pow(d.value - avg, 2), 0) / data.length
      : 0
    const sd = Math.sqrt(variance)
    return { ucl: avg + sd, lcl: avg - sd, sd }
  }, [data, avg])

  const scale = useMemo(() => {
    const vals = data.map(d => d.value)
    return computeNiceScale(Math.min(...vals, stats.lcl), Math.max(...vals, stats.ucl), 5, false)
  }, [data, stats])

  const padL = measureLeftPad(scale.ticks)
  const padR = 20
  const padT = 26
  const padB = 42
  const cw = W - padL - padR
  const ch = H - padT - padB
  const span = scale.max - scale.min || 1
  const toY = v => padT + ((scale.max - v) / span) * ch
  const toX = i => (data.length <= 1 ? padL + cw / 2 : padL + (i / (data.length - 1)) * cw)
  const yUcl = toY(stats.ucl)
  const yLcl = toY(stats.lcl)
  const yAvg = toY(avg)
  const pts = data.map((d, i) => ({ x: toX(i), y: toY(d.value), d, i, outlier: d.value > stats.ucl || d.value < stats.lcl }))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Statistical control band chart">
      <text x={padL} y={13} className="chart-axis-tick">
        Mean: {formatCompact(avg)} · Band (±1σ): {formatCompact(stats.lcl)} to {formatCompact(stats.ucl)}
      </text>
      {scale.ticks.map(t => {
        const y = toY(t)
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} className="chart-grid-line" />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-tick">{formatCompact(t)}</text>
          </g>
        )
      })}
      <rect x={padL} y={yUcl} width={cw} height={Math.max(2, yLcl - yUcl)} fill={color} fillOpacity={0.12} />
      <line x1={padL} y1={yUcl} x2={W - padR} y2={yUcl} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1.2} />
      <line x1={padL} y1={yAvg} x2={W - padR} y2={yAvg} stroke="var(--text-secondary)" strokeDasharray="3 3" strokeWidth={1.4} />
      <line x1={padL} y1={yLcl} x2={W - padR} y2={yLcl} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1.2} />
      {pts.length > 1 && <path d={buildSmoothPath(pts)} fill="none" stroke={color} strokeWidth={2.2} />}
      {pts.map(({ x, y, d, i, outlier }) => {
        const dotCol = outlier ? '#ef4444' : color
        const isHot = hovered === i
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color: dotCol }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color: dotCol }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <circle cx={x} cy={y} r={isHot ? 6.5 : outlier ? 5 : 3.8} fill={dotCol} stroke="var(--bg-elevated)" strokeWidth={1.8} />
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={x} y={H - 16} textAnchor="middle" className="chart-axis-label">{truncateLabel(d.label, 11)}</text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function CustomStreamChart({ data, color, total, avg, uid = 'stream', onHover, onLeave }) {
  const [hovered, setHovered] = useState(null)
  const maxAbs = Math.max(...data.map(d => Math.abs(d.value)), 1)
  const padL = 24
  const padR = 24
  const padT = 26
  const padB = 40
  const cw = W - padL - padR
  const cyMid = padT + (H - padT - padB) / 2
  const halfH = (H - padT - padB) * 0.45
  const toX = i => (data.length <= 1 ? padL + cw / 2 : padL + (i / (data.length - 1)) * cw)

  const topPts = data.map((d, i) => ({ x: toX(i), y: cyMid - (Math.abs(d.value) / maxAbs) * halfH }))
  const botPts = [...data].reverse().map((d, revI) => {
    const i = data.length - 1 - revI
    return { x: toX(i), y: cyMid + (Math.abs(d.value) / maxAbs) * halfH }
  })

  const topD = buildSmoothPath(topPts)
  const botD = buildSmoothPath(botPts).replace(/^M/, 'L')
  const streamPath = topPts.length > 1 ? `${topD} ${botD} Z` : ''

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="custom-chart-svg" role="img" aria-label="Symmetric stream flow chart">
      <defs>
        <linearGradient id={`streamGrad_${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={PALETTE[0]} stopOpacity={0.78} />
          <stop offset="50%" stopColor={color || PALETTE[1]} stopOpacity={0.85} />
          <stop offset="100%" stopColor={PALETTE[3]} stopOpacity={0.78} />
        </linearGradient>
      </defs>
      <line x1={padL} y1={cyMid} x2={W - padR} y2={cyMid} className="chart-grid-line" />
      {streamPath && <path d={streamPath} fill={`url(#streamGrad_${uid})`} />}
      {data.map((d, i) => {
        const x = toX(i)
        const h = (Math.abs(d.value) / maxAbs) * halfH
        const isHot = hovered === i
        const slotW = cw / Math.max(1, data.length)
        return (
          <g
            key={i}
            className="chart-interactive-group"
            onMouseEnter={e => { setHovered(i); onHover(e, showPointDetails({ ...d, color }, total, avg)) }}
            onMouseMove={e => onHover(e, showPointDetails({ ...d, color }, total, avg))}
            onMouseLeave={() => { setHovered(null); onLeave() }}
          >
            <rect x={x - slotW / 2} y={padT} width={slotW} height={H - padT - padB} fill="transparent" />
            {isHot && <line x1={x} y1={cyMid - h} x2={x} y2={cyMid + h} stroke="var(--text-primary)" strokeWidth={2} />}
            {(data.length <= 8 || isHot) && (
              <text x={x} y={Math.max(16, cyMid - h - 7)} textAnchor="middle" className="chart-value-label">{formatCompact(d.value)}</text>
            )}
            {shouldShowXLabel(i, data.length, 8) && (
              <text x={x} y={H - 14} textAnchor="middle" className="chart-axis-label">{truncateLabel(d.label, 11)}</text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

