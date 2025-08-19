import { useEffect, useMemo, useRef, useState } from 'react'
import { computeNiceScale, downsampleLTTB, formatCompact, formatFull, truncateLabel } from './chartScale'

export default function HighDensityCanvasChart({
  data,
  chartType = 'line',
  color = '#3b82f6',
  total,
  avg,
  anchorZero = true,
  onHover,
  onLeave,
}) {
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)
  const [hoverIdx, setHoverIdx] = useState(null)
  const [size, setSize] = useState({ width: 560, height: 272 })
  const [themeTick, setThemeTick] = useState(0)

  const sampled = useMemo(
    () => (data.length > 400 ? downsampleLTTB(data, 400) : data),
    [data]
  )

  const scale = useMemo(() => {
    const vals = sampled.map(d => d.value)
    return computeNiceScale(Math.min(...vals), Math.max(...vals), 5, anchorZero)
  }, [sampled, anchorZero])

  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick(t => t + 1))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 40) {
        const nextH = rect.height > 290 ? Math.min(680, Math.round(rect.height)) : 272
        setSize({ width: Math.round(rect.width), height: nextH })
      }
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !sampled.length) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const { width: W, height: H } = size
    canvas.width = W * dpr
    canvas.height = H * dpr
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    const cs = getComputedStyle(document.documentElement)
    const borderCol = cs.getPropertyValue('--border').trim() || 'rgba(255,255,255,0.1)'
    const strongCol = cs.getPropertyValue('--border-strong').trim() || 'rgba(255,255,255,0.2)'
    const mutedCol = cs.getPropertyValue('--text-muted').trim() || '#71717a'
    const labelCol = cs.getPropertyValue('--text-secondary').trim() || '#a1a1aa'
    const bgCol = cs.getPropertyValue('--bg-elevated').trim() || '#111113'

    const maxLen = Math.max(...scale.ticks.map(t => formatCompact(t).length), 3)
    const padL = Math.min(82, Math.max(46, maxLen * 7.2 + 14))
    const padR = 18
    const padT = 18
    const padB = 38
    const cw = W - padL - padR
    const ch = H - padT - padB
    const span = scale.max - scale.min || 1
    const toY = v => padT + ((scale.max - v) / span) * ch
    const toX = i => (sampled.length <= 1 ? padL + cw / 2 : padL + (i / (sampled.length - 1)) * cw)
    const zeroY = toY(Math.max(scale.min, Math.min(scale.max, 0)))

    // Grid & Y ticks
    ctx.font = '500 10.5px Inter, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    for (const t of scale.ticks) {
      const y = toY(t)
      ctx.beginPath()
      ctx.setLineDash(t === 0 ? [] : [3, 3])
      ctx.strokeStyle = t === 0 ? strongCol : borderCol
      ctx.lineWidth = t === 0 ? 1.2 : 1
      ctx.moveTo(padL, y)
      ctx.lineTo(W - padR, y)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = mutedCol
      ctx.textAlign = 'end'
      ctx.fillText(formatCompact(t), padL - 8, y)
    }

    // X ticks (max 6)
    const xCount = Math.min(6, sampled.length)
    ctx.fillStyle = labelCol
    ctx.textAlign = 'center'
    for (let k = 0; k < xCount; k++) {
      const idx = xCount === 1 ? 0 : Math.round((k / (xCount - 1)) * (sampled.length - 1))
      ctx.fillText(truncateLabel(sampled[idx].label, 11), toX(idx), H - 14)
    }

    // Data series
    if (chartType === 'bar') {
      const slotW = cw / Math.max(1, sampled.length)
      const bw = Math.max(1.5, slotW * 0.72)
      ctx.fillStyle = color
      for (let i = 0; i < sampled.length; i++) {
        const vx = padL + i * slotW + (slotW - bw) / 2
        const vy = toY(sampled[i].value)
        const y = sampled[i].value >= 0 ? vy : zeroY
        const bh = Math.max(1.5, Math.abs(zeroY - vy))
        ctx.globalAlpha = hoverIdx === null || hoverIdx === i ? 0.9 : 0.45
        ctx.fillRect(vx, y, bw, bh)
      }
      ctx.globalAlpha = 1
    } else if (chartType === 'scatter') {
      for (let i = 0; i < sampled.length; i++) {
        ctx.beginPath()
        ctx.arc(toX(i), toY(sampled[i].value), hoverIdx === i ? 5 : 2.6, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.globalAlpha = hoverIdx === null || hoverIdx === i ? 0.85 : 0.4
        ctx.fill()
      }
      ctx.globalAlpha = 1
    } else {
      if (chartType === 'area') {
        ctx.beginPath()
        ctx.moveTo(toX(0), zeroY)
        for (let i = 0; i < sampled.length; i++) ctx.lineTo(toX(i), toY(sampled[i].value))
        ctx.lineTo(toX(sampled.length - 1), zeroY)
        ctx.closePath()
        const grad = ctx.createLinearGradient(0, padT, 0, H - padB)
        grad.addColorStop(0, `${color}55`)
        grad.addColorStop(1, `${color}05`)
        ctx.fillStyle = grad
        ctx.fill()
      }
      ctx.beginPath()
      ctx.strokeStyle = color
      ctx.lineWidth = 2
      for (let i = 0; i < sampled.length; i++) {
        const px = toX(i)
        const py = toY(sampled[i].value)
        if (i === 0) ctx.moveTo(px, py)
        else if (chartType === 'step_line') {
          ctx.lineTo(px, toY(sampled[i - 1].value))
          ctx.lineTo(px, py)
        } else ctx.lineTo(px, py)
      }
      ctx.stroke()
    }

    // Hover crosshair
    if (hoverIdx !== null && sampled[hoverIdx]) {
      const hx = toX(hoverIdx)
      const hy = toY(sampled[hoverIdx].value)
      ctx.beginPath()
      ctx.setLineDash([3, 3])
      ctx.strokeStyle = color
      ctx.lineWidth = 1.2
      ctx.moveTo(hx, padT)
      ctx.lineTo(hx, H - padB)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.beginPath()
      ctx.arc(hx, hy, 5, 0, Math.PI * 2)
      ctx.fillStyle = bgCol
      ctx.fill()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = color
      ctx.stroke()
    }
  }, [sampled, scale, size, chartType, color, hoverIdx, themeTick])

  const handleMove = (e) => {
    const canvas = canvasRef.current
    if (!canvas || !sampled.length) return
    const rect = canvas.getBoundingClientRect()
    const maxLen = Math.max(...scale.ticks.map(t => formatCompact(t).length), 3)
    const padL = Math.min(82, Math.max(46, maxLen * 7.2 + 14))
    const padR = 18
    const cw = Math.max(1, rect.width - padL - padR)
    const relX = Math.min(cw, Math.max(0, e.clientX - rect.left - padL))
    const idx = Math.min(sampled.length - 1, Math.max(0, Math.round((relX / cw) * (sampled.length - 1))))
    setHoverIdx(idx)
    const item = sampled[idx]
    const share = total > 0 ? ((Math.abs(item.value) / total) * 100).toFixed(1) : '0.0'
    const vsAvg = avg !== 0 ? (((item.value - avg) / Math.abs(avg)) * 100).toFixed(1) : '0.0'
    onHover(e, {
      title: item.label,
      rows: [
        { label: 'Value', value: formatFull(item.value), color },
        { label: 'Share', value: `${share}%` },
        { label: 'vs Avg', value: `${Number(vsAvg) >= 0 ? '+' : ''}${vsAvg}%` },
      ],
    })
  }

  return (
    <div ref={wrapRef} style={{ width: '100%', height: 272 }}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: 272, display: 'block', cursor: 'crosshair' }}
        onMouseMove={handleMove}
        onMouseLeave={() => { setHoverIdx(null); onLeave() }}
      />
    </div>
  )
}
