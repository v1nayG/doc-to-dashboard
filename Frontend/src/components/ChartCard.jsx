import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import ReactECharts from 'echarts-for-react'
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  AreaChart, Area, ComposedChart, ScatterChart, Scatter,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, ZAxis,
} from 'recharts'
import { COLORS } from './KPICard'
import { POWERBI_VISUALS, VISUAL_BY_ID } from './visualCatalog'

const PALETTE_HEX = ['#3b82f6', '#10b981', '#f59e0b', '#06b6d4', '#94a3b8', '#ef4444', '#14b8a6', '#f97316']

const toNumeric = val => {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  const parsed = Number(String(val ?? 0).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

const useIsLightTheme = () => {
  const [isLight, setIsLight] = useState(
    () => typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light'
  )
  useEffect(() => {
    const el = document.documentElement
    const observer = new MutationObserver(() => {
      setIsLight(el.getAttribute('data-theme') === 'light')
    })
    observer.observe(el, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  return isLight
}

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    return (
      <div className="custom-tooltip">
        {(label || payload[0]?.payload?.label) && (
          <div className="custom-tooltip-label">{label || payload[0]?.payload?.label}</div>
        )}
        {payload.map((p, i) => (
          <div key={i} className="custom-tooltip-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: i > 0 ? '4px' : '0' }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color || p.payload?.fill || 'var(--accent)', display: 'inline-block', flexShrink: 0 }} />
            <div className="custom-tooltip-value">
              {p.name ? `${p.name}: ` : ''}
              <strong style={{ color: 'var(--text-primary)', marginLeft: '2px', fontWeight: 600 }}>
                {typeof p.value === 'number' ? p.value.toLocaleString() : p.value}
              </strong>
            </div>
          </div>
        ))}
      </div>
    )
  }
  return null
}

export default function ChartCard({ chart, index, visualType, isSelected = false, onSelect }) {
  const [localType, setLocalType] = useState(chart.type || 'bar')
  const chartType = visualType || localType
  const isLight = useIsLightTheme()

  const data = useMemo(
    () => (chart.data || []).map((d, i) => ({
      ...d,
      label: String(d.label ?? `Item ${i + 1}`),
      value: toNumeric(d.value),
      index: i + 1,
    })),
    [chart.data]
  )

  const totalValue = useMemo(() => data.reduce((sum, d) => sum + Math.abs(d.value), 0), [data])
  const avgValue = useMemo(() => (data.length ? data.reduce((sum, d) => sum + d.value, 0) / data.length : 0), [data])
  const lineColor = COLORS[index % COLORS.length]
  const commonProps = { data, margin: { top: 10, right: 12, left: -16, bottom: 0 } }

  const textColor = isLight ? '#09090b' : '#fafafa'
  const mutedText = isLight ? '#52525b' : '#a1a1aa'
  const borderCol = isLight ? '#e4e4e7' : 'rgba(255,255,255,0.12)'
  const boxBg = isLight ? '#ffffff' : '#111113'

  const currentVisual = VISUAL_BY_ID[chartType] || VISUAL_BY_ID.bar
  const CurrentIcon = currentVisual.Icon

  const getWaterfallOption = () => {
    let running = 0
    const placeholders = []
    const positives = []
    const negatives = []
    const labels = [...data.map(d => d.label), 'Total']

    data.forEach(d => {
      if (d.value >= 0) {
        placeholders.push(running)
        positives.push(d.value)
        negatives.push('-')
      } else {
        placeholders.push(running + d.value)
        positives.push('-')
        negatives.push(Math.abs(d.value))
      }
      running += d.value
    })
    placeholders.push(0)
    positives.push(running >= 0 ? running : '-')
    negatives.push(running < 0 ? Math.abs(running) : '-')

    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { top: 20, right: 16, bottom: 32, left: 48 },
      xAxis: { type: 'category', data: labels, axisLabel: { color: mutedText, fontSize: 10 }, axisLine: { lineStyle: { color: borderCol } } },
      yAxis: { type: 'value', axisLabel: { color: mutedText, fontSize: 10 }, splitLine: { lineStyle: { color: borderCol, type: 'dashed' } } },
      series: [
        { name: 'Base', type: 'bar', stack: 'total', itemStyle: { borderColor: 'transparent', color: 'transparent' }, emphasis: { itemStyle: { borderColor: 'transparent', color: 'transparent' } }, data: placeholders },
        { name: 'Increase', type: 'bar', stack: 'total', itemStyle: { color: '#10b981', borderRadius: [4, 4, 0, 0] }, data: positives },
        { name: 'Decrease', type: 'bar', stack: 'total', itemStyle: { color: '#ef4444', borderRadius: [4, 4, 0, 0] }, data: negatives },
      ],
    }
  }

  const getFunnelOption = () => ({
    tooltip: { trigger: 'item', formatter: '{b}: {c}' },
    color: PALETTE_HEX,
    series: [{
      type: 'funnel',
      left: '10%',
      top: 16,
      bottom: 16,
      width: '80%',
      sort: 'descending',
      gap: 3,
      label: { show: true, position: 'inside', color: '#fff', fontSize: 11, fontWeight: 600 },
      itemStyle: { borderColor: boxBg, borderWidth: 1.5 },
      data: data.map(d => ({ name: d.label, value: Math.abs(d.value) })),
    }],
  })

  const getTreemapOption = () => ({
    tooltip: { formatter: info => `${info.name}: ${Number(info.value).toLocaleString()}` },
    color: PALETTE_HEX,
    series: [{
      type: 'treemap',
      roam: false,
      nodeClick: false,
      breadcrumb: { show: false },
      label: { show: true, formatter: '{b}\n{c}', fontSize: 11, color: '#fff', fontWeight: 600 },
      itemStyle: { borderColor: boxBg, borderWidth: 2, gapWidth: 2 },
      data: data.map((d, i) => ({
        name: d.label,
        value: Math.max(Math.abs(d.value), 0.01),
        itemStyle: { color: PALETTE_HEX[i % PALETTE_HEX.length] },
      })),
    }],
  })

  const getSunburstOption = () => ({
    tooltip: { trigger: 'item' },
    series: [{
      type: 'sunburst',
      radius: ['12%', '92%'],
      sort: undefined,
      label: { rotate: 'radial', fontSize: 10, color: '#fff', fontWeight: 600 },
      itemStyle: { borderRadius: 4, borderWidth: 2, borderColor: boxBg },
      data: [{
        name: chart.title || 'Total',
        itemStyle: { color: PALETTE_HEX[0] },
        children: data.map((d, i) => ({
          name: d.label,
          value: Math.max(Math.abs(d.value), 0.01),
          itemStyle: { color: PALETTE_HEX[(i + 1) % PALETTE_HEX.length] },
        })),
      }],
      levels: [
        {},
        { r0: '12%', r1: '44%', label: { rotate: 0, fontSize: 10 } },
        { r0: '46%', r1: '92%', label: { position: 'outside', padding: 3, color: textColor } },
      ],
    }],
  })

  const getGaugeOption = () => {
    const maxVal = Math.max(...data.map(d => Math.abs(d.value)), 100)
    const primary = data[0] || { label: chart.title || 'Metric', value: 0 }
    const pct = totalValue > 0 ? Math.round((Math.abs(primary.value) / totalValue) * 100) : 0
    return {
      tooltip: { formatter: `${primary.label}: ${primary.value.toLocaleString()} (${pct}% of total)` },
      series: [{
        type: 'gauge',
        startAngle: 195,
        endAngle: -15,
        min: 0,
        max: totalValue > 0 ? Math.ceil(totalValue) : maxVal,
        progress: { show: true, width: 14, itemStyle: { color: PALETTE_HEX[index % PALETTE_HEX.length] } },
        axisLine: { lineStyle: { width: 14, color: [[1, borderCol]] } },
        axisTick: { show: false },
        splitLine: { length: 8, lineStyle: { width: 1.5, color: mutedText } },
        axisLabel: { distance: 18, color: mutedText, fontSize: 9 },
        pointer: { length: '55%', width: 4, itemStyle: { color: textColor } },
        anchor: { show: true, size: 10, itemStyle: { color: textColor } },
        title: { offsetCenter: [0, '68%'], fontSize: 11, color: mutedText },
        detail: { valueAnimation: true, fontSize: 18, fontWeight: 700, offsetCenter: [0, '36%'], color: textColor, formatter: val => Number(val).toLocaleString() },
        data: [{ value: Math.abs(primary.value), name: `${primary.label} (${pct}%)` }],
      }],
    }
  }

  const getDecompositionTreeOption = () => ({
    tooltip: { trigger: 'item', triggerOn: 'mousemove' },
    series: [{
      type: 'tree',
      data: [{
        name: `${chart.title || 'Total'}\n${totalValue.toLocaleString()}`,
        itemStyle: { color: PALETTE_HEX[0], borderColor: PALETTE_HEX[0] },
        children: data.map((d, i) => {
          const share = totalValue > 0 ? ((Math.abs(d.value) / totalValue) * 100).toFixed(1) : '0'
          return {
            name: `${d.label}: ${d.value.toLocaleString()} (${share}%)`,
            itemStyle: { color: PALETTE_HEX[(i + 1) % PALETTE_HEX.length] },
          }
        }),
      }],
      top: '6%',
      left: '22%',
      bottom: '6%',
      right: '30%',
      symbol: 'roundRect',
      symbolSize: [14, 14],
      orient: 'LR',
      expandAndCollapse: true,
      initialTreeDepth: 2,
      lineStyle: { color: PALETTE_HEX[0], width: 2, curveness: 0.45 },
      label: {
        position: 'left',
        verticalAlign: 'middle',
        align: 'right',
        fontSize: 11,
        fontWeight: 600,
        color: textColor,
        backgroundColor: boxBg,
        borderColor: borderCol,
        borderWidth: 1,
        borderRadius: 6,
        padding: [5, 8],
      },
      leaves: {
        label: {
          position: 'right',
          verticalAlign: 'middle',
          align: 'left',
          color: textColor,
          fontSize: 11,
          backgroundColor: boxBg,
          borderColor: borderCol,
          borderWidth: 1,
          borderRadius: 6,
          padding: [4, 8],
        },
      },
      animationDurationUpdate: 500,
    }],
  })

  const getSankeyOption = () => {
    const rootName = chart.title || 'Total'
    const uniqueNames = new Set([rootName])
    const links = []
    data.forEach(d => {
      let nodeName = d.label
      if (uniqueNames.has(nodeName)) nodeName = `${nodeName} `
      uniqueNames.add(nodeName)
      links.push({ source: rootName, target: nodeName, value: Math.max(Math.abs(d.value), 0.01) })
    })
    return {
      tooltip: { trigger: 'item', triggerOn: 'mousemove' },
      color: PALETTE_HEX,
      series: [{
        type: 'sankey',
        left: 12,
        right: 110,
        top: 14,
        bottom: 14,
        data: [...uniqueNames].map((name, i) => ({ name, itemStyle: { color: PALETTE_HEX[i % PALETTE_HEX.length] } })),
        links,
        emphasis: { focus: 'adjacency' },
        lineStyle: { color: 'gradient', curveness: 0.5, opacity: 0.45 },
        label: { color: textColor, fontSize: 11, fontWeight: 500 },
      }],
    }
  }

  const getNetworkOption = () => {
    const maxVal = Math.max(...data.map(d => Math.abs(d.value)), 1)
    const nodes = [
      { id: 'root', name: chart.title || 'Overview', symbolSize: 40, itemStyle: { color: PALETTE_HEX[0] } },
      ...data.map((d, i) => ({
        id: `n_${i}`,
        name: `${d.label} (${d.value.toLocaleString()})`,
        symbolSize: 18 + Math.round((Math.abs(d.value) / maxVal) * 20),
        itemStyle: { color: PALETTE_HEX[(i + 1) % PALETTE_HEX.length] },
      })),
    ]
    const links = data.map((_, i) => ({ source: 'root', target: `n_${i}` }))
    return {
      tooltip: {},
      series: [{
        type: 'graph',
        layout: 'force',
        roam: true,
        data: nodes,
        links,
        label: { show: true, position: 'right', color: textColor, fontSize: 10 },
        force: { repulsion: 220, edgeLength: 85 },
        lineStyle: { color: PALETTE_HEX[0], width: 1.8, opacity: 0.65 },
      }],
    }
  }

  const renderVisual = () => {
    switch (chartType) {
      case 'bar':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <BarChart {...commonProps}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} dy={8} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dx={-4} />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--bg-hover)' }} />
              <Bar dataKey="value" fill={lineColor} radius={[5, 5, 0, 0]} maxBarSize={38} />
            </BarChart>
          </ResponsiveContainer>
        )
      case 'horizontal_bar':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <BarChart data={data} layout="vertical" margin={{ top: 8, right: 16, left: 12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
              <XAxis type="number" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="label" width={92} axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--bg-hover)' }} />
              <Bar dataKey="value" fill={lineColor} radius={[0, 5, 5, 0]} maxBarSize={26} />
            </BarChart>
          </ResponsiveContainer>
        )
      case 'line':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <LineChart {...commonProps}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} dy={8} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dx={-4} />
              <Tooltip content={<CustomTooltip />} />
              <Line
                type="monotone"
                dataKey="value"
                stroke={lineColor}
                strokeWidth={2.5}
                dot={{ r: 3, fill: lineColor }}
                activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--bg-elevated)', fill: lineColor }}
              />
            </LineChart>
          </ResponsiveContainer>
        )
      case 'area':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <AreaChart {...commonProps}>
              <defs>
                <linearGradient id={`areaGrad_${index}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={lineColor} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={lineColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} dy={8} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dx={-4} />
              <Tooltip content={<CustomTooltip />} />
              <Area type="monotone" dataKey="value" stroke={lineColor} strokeWidth={2.2} fill={`url(#areaGrad_${index})`} />
            </AreaChart>
          </ResponsiveContainer>
        )
      case 'combo': {
        const comboData = data.map(d => ({ ...d, avg: Number(avgValue.toFixed(2)) }))
        return (
          <ResponsiveContainer width="100%" height={270}>
            <ComposedChart data={comboData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} dy={8} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dx={-4} />
              <Tooltip content={<CustomTooltip />} />
              <Bar dataKey="value" name="Value" fill={lineColor} radius={[5, 5, 0, 0]} maxBarSize={34} />
              <Line type="monotone" dataKey="avg" name="Average" stroke="#f59e0b" strokeWidth={2.2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        )
      }
      case 'scatter':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <ScatterChart margin={{ top: 12, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis type="category" dataKey="label" allowDuplicatedCategory={false} tick={{ fontSize: 11 }} />
              <YAxis type="number" dataKey="value" tick={{ fontSize: 11 }} />
              <ZAxis type="number" dataKey="value" range={[60, 260]} />
              <Tooltip content={<CustomTooltip />} cursor={{ strokeDasharray: '3 3' }} />
              <Scatter name={chart.title || 'Points'} data={data} fill={lineColor} />
            </ScatterChart>
          </ResponsiveContainer>
        )
      case 'pie':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                outerRadius={98}
                innerRadius={0}
                paddingAngle={2}
                stroke="var(--bg-elevated)"
                strokeWidth={2}
              >
                {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip content={<CustomTooltip />} />
            </PieChart>
          </ResponsiveContainer>
        )
      case 'donut':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                outerRadius={98}
                innerRadius={60}
                paddingAngle={3}
                stroke="var(--bg-elevated)"
                strokeWidth={2}
              >
                {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip content={<CustomTooltip />} />
            </PieChart>
          </ResponsiveContainer>
        )
      case 'radar':
        return (
          <ResponsiveContainer width="100%" height={270}>
            <RadarChart cx="50%" cy="50%" outerRadius="74%" data={data}>
              <PolarGrid stroke="var(--border)" />
              <PolarAngleAxis dataKey="label" tick={{ fill: mutedText, fontSize: 11 }} />
              <PolarRadiusAxis tick={{ fill: mutedText, fontSize: 10 }} />
              <Tooltip content={<CustomTooltip />} />
              <Radar name={chart.title || 'Series'} dataKey="value" stroke={lineColor} fill={lineColor} fillOpacity={0.28} />
            </RadarChart>
          </ResponsiveContainer>
        )
      case 'waterfall':
        return <ReactECharts option={getWaterfallOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'funnel':
        return <ReactECharts option={getFunnelOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'treemap':
        return <ReactECharts option={getTreemapOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'sunburst':
        return <ReactECharts option={getSunburstOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'gauge':
        return <ReactECharts option={getGaugeOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'decomposition_tree':
        return <ReactECharts option={getDecompositionTreeOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'sankey':
        return <ReactECharts option={getSankeyOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'network':
        return <ReactECharts option={getNetworkOption()} style={{ height: 270, width: '100%' }} notMerge />
      case 'table':
        return (
          <div className="table-scroll" style={{ maxHeight: 270, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Value</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {data.map((d, i) => {
                  const share = totalValue > 0 ? ((Math.abs(d.value) / totalValue) * 100).toFixed(1) : '0.0'
                  return (
                    <tr key={i}>
                      <td>{d.label}</td>
                      <td>{d.value.toLocaleString()}</td>
                      <td>{share}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      default:
        return null
    }
  }

  return (
    <motion.div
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
            <span className="chart-stat-pill">{data.length} pts</span>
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
        </div>
      </div>
      {renderVisual()}
    </motion.div>
  )
}
