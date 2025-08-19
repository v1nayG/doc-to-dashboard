import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronLeft, ChevronRight, Expand, Maximize2, Minimize2, Shrink, X } from 'lucide-react'
import { PALETTE, formatCompact, toNumeric } from './charts/chartScale'
import {
  CustomBoxPlotChart,
  CustomBulletChart,
  CustomButterflyChart,
  CustomColumnChart,
  CustomComboChart,
  CustomControlBandChart,
  CustomDotPlotChart,
  CustomDumbbellChart,
  CustomGanttChart,
  CustomHistogramChart,
  CustomHorizontalBarChart,
  CustomLineChart,
  CustomLollipopChart,
  CustomParetoChart,
  CustomRibbonChart,
  CustomScatterChart,
  CustomSlopeChart,
  CustomStacked100Chart,
  CustomStepLineChart,
  CustomStreamChart,
  CustomWaterfallChart,
} from './charts/CartesianCharts'
import {
  CustomBumpRankChart,
  CustomCircularChart,
  CustomDecompositionTree,
  CustomFunnelChart,
  CustomGaugeChart,
  CustomHeatmapChart,
  CustomKPICardsGrid,
  CustomKPISparkVisual,
  CustomMekkoChart,
  CustomNetworkChart,
  CustomNightingaleChart,
  CustomRadarChart,
  CustomSankeyChart,
  CustomSemiDonutChart,
  CustomSunburstChart,
  CustomTableChart,
  CustomTreemapChart,
  CustomWaffleChart,
  CustomWordCloud,
} from './charts/RadialAndFlowCharts'
import { POWERBI_VISUALS, VISUAL_BY_ID } from './visualCatalog'
import HighDensityCanvasChart from './charts/HighDensityCanvasChart'

const SCALE_TOGGLE_TYPES = new Set(['bar', 'line', 'area', 'step_line', 'scatter', 'dot_plot'])
const CANVAS_TYPES = new Set(['bar', 'line', 'area', 'step_line', 'scatter'])
const HIGH_DENSITY_THRESHOLD = 200
const WINDOW_SIZE = 8

export default function ChartCard({ chart, index, visualType, isSelected = false, onSelect }) {
  const [localType, setLocalType] = useState(chart.type || 'bar')
  const [sortMode, setSortMode] = useState('default')
  const [anchorZero, setAnchorZero] = useState(true)
  const [zoomed, setZoomed] = useState(false)
  const [windowStart, setWindowStart] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [tooltip, setTooltip] = useState(null)
  const cardRef = useRef(null)
  const fullscreenRef = useRef(null)
  const chartType = visualType || localType

  useEffect(() => {
    if (!fullscreen) return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setFullscreen(false)
        setTooltip(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [fullscreen])

  const baseData = useMemo(
    () => (chart.data || []).map((d, i) => ({
      ...d,
      label: String(d.label ?? `Item ${i + 1}`),
      value: toNumeric(d.value),
      index: i + 1,
    })),
    [chart.data]
  )

  const sortedData = useMemo(() => {
    if (sortMode === 'desc') return [...baseData].sort((a, b) => b.value - a.value)
    if (sortMode === 'asc') return [...baseData].sort((a, b) => a.value - b.value)
    return baseData
  }, [baseData, sortMode])

  const maxWindowStart = Math.max(0, sortedData.length - WINDOW_SIZE)
  const safeStart = Math.min(windowStart, maxWindowStart)
  const data = useMemo(
    () => (zoomed && sortedData.length > WINDOW_SIZE
      ? sortedData.slice(safeStart, safeStart + WINDOW_SIZE)
      : sortedData),
    [sortedData, zoomed, safeStart]
  )

  const total = useMemo(() => data.reduce((sum, d) => sum + Math.abs(d.value), 0), [data])
  const avg = useMemo(() => (data.length ? data.reduce((sum, d) => sum + d.value, 0) / data.length : 0), [data])
  const color = PALETTE[index % PALETTE.length]
  const currentVisual = VISUAL_BY_ID[chartType] || VISUAL_BY_ID.bar
  const CurrentIcon = currentVisual.Icon

  const handleHover = (event, payload) => {
    const hostEl = fullscreen ? fullscreenRef.current : cardRef.current
    if (!hostEl || !payload) return
    const rect = hostEl.getBoundingClientRect()
    const x = Math.min(rect.width - 170, Math.max(12, event.clientX - rect.left + 12))
    const y = Math.max(12, event.clientY - rect.top - 18)
    setTooltip({ x, y, ...payload })
  }

  const handleLeave = () => setTooltip(null)

  const cycleSort = (e) => {
    e.stopPropagation()
    setSortMode(m => (m === 'default' ? 'desc' : m === 'desc' ? 'asc' : 'default'))
    setWindowStart(0)
  }

  const common = {
    data,
    color,
    total,
    avg,
    anchorZero,
    title: chart.title,
    onHover: handleHover,
    onLeave: handleLeave,
  }

  const useCanvas = !zoomed && data.length >= HIGH_DENSITY_THRESHOLD && CANVAS_TYPES.has(chartType)

  const renderVisual = () => {
    if (!data.length) {
      return <div className="chart-empty-msg">No numeric points available for this chart.</div>
    }
    if (useCanvas) {
      return <HighDensityCanvasChart {...common} chartType={chartType} />
    }
    switch (chartType) {
      case 'bar': return <CustomColumnChart {...common} uid={`col_${index}`} />
      case 'horizontal_bar': return <CustomHorizontalBarChart {...common} uid={`hbar_${index}`} />
      case 'line': return <CustomLineChart {...common} isArea={false} uid={`line_${index}`} />
      case 'area': return <CustomLineChart {...common} isArea uid={`area_${index}`} />
      case 'step_line': return <CustomStepLineChart {...common} uid={`step_${index}`} />
      case 'combo': return <CustomComboChart {...common} />
      case 'ribbon': return <CustomRibbonChart {...common} />
      case 'stream': return <CustomStreamChart {...common} uid={`stream_${index}`} />
      case 'control_band': return <CustomControlBandChart {...common} />
      case 'stacked_100': return <CustomStacked100Chart {...common} />
      case 'waterfall': return <CustomWaterfallChart {...common} />
      case 'lollipop': return <CustomLollipopChart {...common} />
      case 'dot_plot': return <CustomDotPlotChart {...common} />
      case 'dumbbell': return <CustomDumbbellChart {...common} />
      case 'slope': return <CustomSlopeChart {...common} />
      case 'bullet': return <CustomBulletChart {...common} />
      case 'butterfly': return <CustomButterflyChart {...common} />
      case 'pareto': return <CustomParetoChart {...common} />
      case 'histogram': return <CustomHistogramChart {...common} />
      case 'box_plot': return <CustomBoxPlotChart {...common} />
      case 'scatter': return <CustomScatterChart {...common} />
      case 'gantt': return <CustomGanttChart {...common} />
      case 'pie': return <CustomCircularChart {...common} donut={false} />
      case 'donut': return <CustomCircularChart {...common} donut />
      case 'semi_donut': return <CustomSemiDonutChart {...common} />
      case 'nightingale': return <CustomNightingaleChart {...common} />
      case 'waffle': return <CustomWaffleChart {...common} />
      case 'mekko': return <CustomMekkoChart {...common} />
      case 'funnel': return <CustomFunnelChart {...common} />
      case 'treemap': return <CustomTreemapChart {...common} />
      case 'sunburst': return <CustomSunburstChart {...common} />
      case 'radar': return <CustomRadarChart {...common} />
      case 'gauge': return <CustomGaugeChart {...common} />
      case 'heatmap': return <CustomHeatmapChart {...common} />
      case 'word_cloud': return <CustomWordCloud {...common} />
      case 'bump': return <CustomBumpRankChart {...common} />
      case 'decomposition_tree': return <CustomDecompositionTree {...common} />
      case 'sankey': return <CustomSankeyChart {...common} />
      case 'network': return <CustomNetworkChart {...common} />
      case 'kpi_spark': return <CustomKPISparkVisual {...common} />
      case 'kpi_cards': return <CustomKPICardsGrid {...common} />
      case 'table': return <CustomTableChart {...common} />
      default: return <CustomColumnChart {...common} />
    }
  }

  const openFullscreen = (e) => {
    e.stopPropagation()
    setTooltip(null)
    setFullscreen(true)
  }

  const closeFullscreen = (e) => {
    if (e) e.stopPropagation()
    setTooltip(null)
    setFullscreen(false)
  }

  const renderToolbar = () => (
    baseData.length > 1 ? (
      <div className="chart-toolbar-row" onClick={e => e.stopPropagation()}>
        <button
          type="button"
          className={`chart-ctrl-btn${sortMode !== 'default' ? ' active' : ''}`}
          onClick={cycleSort}
          title="Cycle sort order (Original / High-to-Low / Low-to-High)"
        >
          {sortMode === 'asc' ? <ArrowUpNarrowWide size={12} /> : <ArrowDownWideNarrow size={12} />}
          <span>{sortMode === 'desc' ? 'Sorted ↓' : sortMode === 'asc' ? 'Sorted ↑' : 'Sort'}</span>
        </button>

        {SCALE_TOGGLE_TYPES.has(chartType) && (
          <button
            type="button"
            className={`chart-ctrl-btn${!anchorZero ? ' active' : ''}`}
            onClick={() => setAnchorZero(v => !v)}
            title="Toggle Y-axis scale between 0-baseline and auto-fit range"
          >
            <span>{anchorZero ? 'Scale: 0-base' : 'Scale: Auto-fit'}</span>
          </button>
        )}

        {sortedData.length > WINDOW_SIZE && (
          <div className="chart-zoom-controls">
            <button
              type="button"
              className={`chart-ctrl-btn${zoomed ? ' active' : ''}`}
              onClick={() => { setZoomed(v => !v); setWindowStart(0) }}
              title="Zoom into an 8-point slice or show all points"
            >
              {zoomed ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
              <span>{zoomed ? `${safeStart + 1}–${safeStart + data.length} of ${sortedData.length}` : 'Zoom slice'}</span>
            </button>
            {zoomed && (
              <>
                <button
                  type="button"
                  className="chart-ctrl-btn"
                  disabled={safeStart <= 0}
                  onClick={() => setWindowStart(s => Math.max(0, s - 2))}
                  aria-label="Pan left"
                >
                  <ChevronLeft size={12} />
                </button>
                <button
                  type="button"
                  className="chart-ctrl-btn"
                  disabled={safeStart >= maxWindowStart}
                  onClick={() => setWindowStart(s => Math.min(maxWindowStart, s + 2))}
                  aria-label="Pan right"
                >
                  <ChevronRight size={12} />
                </button>
              </>
            )}
          </div>
        )}
        {useCanvas && (
          <span className="chart-ctrl-btn active" title="Automatically switched to HTML5 Canvas + LTTB downsampling for large datasets">
            Canvas Hi-Density
          </span>
        )}
      </div>
    ) : null
  )

  const renderTooltip = () => (
    tooltip ? (
      <div className="custom-tooltip custom-floating-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
        {tooltip.title && <div className="custom-tooltip-label">{tooltip.title}</div>}
        {tooltip.rows?.map((row, idx) => (
          <div key={idx} className="custom-tooltip-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginTop: idx > 0 ? '4px' : '0' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
              {row.color && <span style={{ width: 7, height: 7, borderRadius: '50%', background: row.color, display: 'inline-block' }} />}
              {row.label}
            </span>
            <strong style={{ color: 'var(--text-primary)', fontSize: '0.78rem', fontWeight: 600 }}>
              {row.value}
            </strong>
          </div>
        ))}
      </div>
    ) : null
  )

  return (
    <>
      <motion.div
        ref={cardRef}
        className={`chart-card${isSelected ? ' selected' : ''}`}
        onClick={onSelect}
        style={onSelect ? { cursor: 'pointer' } : undefined}
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: index * 0.06 + 0.08, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="chart-header">
          <div>
            <div className="chart-title">{chart.title}</div>
            {chart.description && <div className="chart-desc">{chart.description}</div>}
          </div>
          <div className="chart-header-right" onClick={e => e.stopPropagation()}>
            {data.length > 0 && (
              <span className="chart-stat-pill" title={`Sum: ${total.toLocaleString()} · Avg: ${avg.toLocaleString()}`}>
                {data.length} pts · Σ {formatCompact(total)}
              </span>
            )}
            {!visualType ? (
              <div className="chart-type-switcher">
                {POWERBI_VISUALS.slice(0, 6).map(v => {
                  const VIcon = v.Icon
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={`chart-type-btn ${chartType === v.id ? 'active' : ''}`}
                      onClick={() => setLocalType(v.id)}
                      title={v.name}
                      aria-label={v.name}
                    >
                      <VIcon size={14} />
                    </button>
                  )
                })}
              </div>
            ) : (
              <span className="chart-visual-badge" title={currentVisual.name}>
                <CurrentIcon size={13} />
                <span>{currentVisual.name}</span>
              </span>
            )}
            <button
              type="button"
              className="chart-expand-btn"
              onClick={openFullscreen}
              title="Fullscreen view"
              aria-label={`Expand ${chart.title || 'chart'} to fullscreen`}
            >
              <Expand size={13} />
            </button>
          </div>
        </div>

        {renderToolbar()}

        <div className="custom-chart-stage">
          {renderVisual()}
        </div>

        {!fullscreen && renderTooltip()}
      </motion.div>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {fullscreen && (
            <motion.div
              className="chart-fullscreen-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={closeFullscreen}
              role="dialog"
              aria-modal="true"
              aria-label={`${chart.title || 'Chart'} fullscreen view`}
            >
              <motion.div
                ref={fullscreenRef}
                className="chart-fullscreen-modal"
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                onClick={e => e.stopPropagation()}
              >
                <div className="chart-header">
                  <div>
                    <div className="chart-title">{chart.title}</div>
                    {chart.description && <div className="chart-desc">{chart.description}</div>}
                  </div>
                  <div className="chart-header-right">
                    {data.length > 0 && (
                      <span className="chart-stat-pill" title={`Sum: ${total.toLocaleString()} · Avg: ${avg.toLocaleString()}`}>
                        {data.length} pts · Σ {formatCompact(total)}
                      </span>
                    )}
                    <span className="chart-visual-badge" title={currentVisual.name}>
                      <CurrentIcon size={13} />
                      <span>{currentVisual.name}</span>
                    </span>
                    <button
                      type="button"
                      className="chart-exit-fs-btn"
                      onClick={closeFullscreen}
                      title="Exit fullscreen (Esc)"
                      aria-label="Exit fullscreen"
                    >
                      <Shrink size={13} />
                      <span>Normal View</span>
                    </button>
                    <button
                      type="button"
                      className="chart-expand-btn"
                      onClick={closeFullscreen}
                      title="Close fullscreen (Esc)"
                      aria-label="Close fullscreen"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                {renderToolbar()}

                <div className="custom-chart-stage custom-chart-stage-fullscreen">
                  {renderVisual()}
                </div>

                {renderTooltip()}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  )
}
