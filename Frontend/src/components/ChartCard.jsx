import { useState } from 'react'
import { motion } from 'framer-motion'
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  ResponsiveContainer,
} from 'recharts'
import { COLORS } from './KPICard'

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    return (
      <div className="custom-tooltip">
        {label && <div className="custom-tooltip-label">{label}</div>}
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

const CHART_TYPES = ['bar', 'line', 'area', 'pie']

const ICONS = {
  bar:  <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="6" width="3" height="7" rx="1" fill="currentColor"/><rect x="5.5" y="3" width="3" height="10" rx="1" fill="currentColor" opacity=".75"/><rect x="10" y="1" width="3" height="12" rx="1" fill="currentColor" opacity=".45"/></svg>,
  line: <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><polyline points="1,12 5,6 8,9 13,2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  area: <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1 12 L5 6 L8 9 L13 2 L13 12 Z" fill="currentColor" opacity=".3"/><polyline points="1,12 5,6 8,9 13,2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>,
  pie:  <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 7 L7 1 A6 6 0 0 1 13 7 Z" fill="currentColor"/><circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.8" fill="none"/></svg>,
}

export default function ChartCard({ chart, index }) {
  const [chartType, setChartType] = useState(chart.type || 'bar')
  const data = chart.data || []
  const lineColor = COLORS[index % COLORS.length]
  const commonProps = { data, margin: { top: 10, right: 10, left: -20, bottom: 0 } }

  const renderChart = () => {
    switch (chartType) {
      case 'bar':
        return (
          <BarChart {...commonProps}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} dy={8} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dx={-6} />
            <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--bg-hover)' }} />
            <Bar dataKey="value" fill={lineColor} radius={[5, 5, 0, 0]} maxBarSize={36} />
          </BarChart>
        )
      case 'line':
        return (
          <LineChart {...commonProps}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} dy={8} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dx={-6} />
            <Tooltip content={<CustomTooltip />} />
            <Line
              type="monotone"
              dataKey="value"
              stroke={lineColor}
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--bg-elevated)', fill: lineColor }}
            />
          </LineChart>
        )
      case 'area':
        return (
          <AreaChart {...commonProps}>
            <defs>
              <linearGradient id={`areaGrad_${index}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={lineColor} stopOpacity={0.26} />
                <stop offset="100%" stopColor={lineColor} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" axisLine={{ stroke: 'var(--border)' }} tickLine={false} tick={{ fontSize: 11 }} dy={8} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dx={-6} />
            <Tooltip content={<CustomTooltip />} />
            <Area
              type="monotone"
              dataKey="value"
              stroke={lineColor}
              strokeWidth={2.2}
              fill={`url(#areaGrad_${index})`}
            />
          </AreaChart>
        )
      case 'pie':
        return (
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              outerRadius={95}
              innerRadius={62}
              paddingAngle={3}
              stroke="var(--bg-elevated)"
              strokeWidth={2}
            >
              {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
            </Pie>
            <Tooltip content={<CustomTooltip />} />
          </PieChart>
        )
      default:
        return null
    }
  }

  return (
    <motion.div
      className="chart-card"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 + 0.08, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="chart-header">
        <div>
          <div className="chart-title">{chart.title}</div>
          {chart.description && <div className="chart-desc">{chart.description}</div>}
        </div>
        <div className="chart-header-right">
          {data.length > 0 && (
            <span className="chart-stat-pill">{data.length} pts</span>
          )}
          <div className="chart-type-switcher">
            {CHART_TYPES.map(type => (
              <button
                key={type}
                type="button"
                className={`chart-type-btn ${chartType === type ? 'active' : ''}`}
                onClick={() => setChartType(type)}
                title={`Switch to ${type} chart`}
                aria-label={`${type} chart`}
              >
                {ICONS[type]}
              </button>
            ))}
          </div>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        {renderChart()}
      </ResponsiveContainer>
    </motion.div>
  )
}
