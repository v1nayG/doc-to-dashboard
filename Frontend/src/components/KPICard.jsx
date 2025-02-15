import { motion } from 'framer-motion'

const COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
]

const TREND_LABELS = {
  up: 'Up',
  down: 'Down',
  neutral: 'Flat',
}

export default function KPICard({ kpi, index }) {
  const trend = kpi.trend || 'neutral'

  const renderTrendIcon = () => {
    if (trend === 'up') {
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
          <polyline points="17 6 23 6 23 12" />
        </svg>
      )
    }
    if (trend === 'down') {
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="23 18 13.5 8.5 8.5 13.5 1 6" />
          <polyline points="17 18 23 18 23 12" />
        </svg>
      )
    }
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    )
  }

  return (
    <motion.div
      className="kpi-card"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.04, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="kpi-top-row">
        <span className="kpi-label">{kpi.label}</span>
        <span className={`kpi-trend-pill ${trend}`} aria-label={`Trend: ${trend}`}>
          {renderTrendIcon()}
          <span>{TREND_LABELS[trend] || 'Flat'}</span>
        </span>
      </div>

      <div className="kpi-value">
        {kpi.unit && ['$', '₹', '€', '£'].includes(kpi.unit) ? (
          <span className="kpi-unit-prefix">{kpi.unit}</span>
        ) : null}
        <span>{kpi.value}</span>
        {kpi.unit && !['$', '₹', '€', '£'].includes(kpi.unit) ? (
          <span className="kpi-unit">{kpi.unit}</span>
        ) : null}
      </div>
    </motion.div>
  )
}

export { COLORS }
