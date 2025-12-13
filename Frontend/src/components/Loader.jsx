import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { ThinkingOrb } from 'thinking-orbs'

// Uses thinking-orbs (MIT License, Copyright (c) 2026 Jakub Antalik)

const PIPELINE_STEPS = [
  { label: 'Parsing document & page locators', orb: 'searching', aria: 'Searching document structure' },
  { label: 'Chunking & Vector DB indexing', orb: 'weaving', aria: 'Weaving document chunks' },
  { label: 'Multi-model AI extraction', orb: 'solving', aria: 'Extracting metrics and insights' },
  { label: 'Assembling KPIs & charts', orb: 'shaping', aria: 'Shaping dashboard visuals' },
]
const STEP_DURATIONS = [900, 1400, 2400, 1200]

/**
 * 1. AuthBootLoader — Minimal monochrome brand mark & hairline track for session verification.
 * Never flashes a white screen or shows document-processing text.
 */
export function AuthBootLoader({ label = 'Verifying session' }) {
  return (
    <div className="auth-boot-screen">
      <motion.div
        className="auth-boot-inner"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="thinking-orb-hero" style={{ width: 96, height: 96 }}>
          <ThinkingOrb
            state="connecting"
            size={64}
            theme="auto"
            aria-label={label}
            style={{ transform: 'scale(1.35)' }}
          />
        </div>
        <span className="auth-boot-label">{label}</span>
      </motion.div>
    </div>
  )
}

/**
 * 2. TopProgressBar — Vercel/Linear-style 2px hairline progress bar for page transitions.
 */
export function TopProgressBar({ active }) {
  if (!active) return null
  return (
    <div className="top-progress-wrap" aria-hidden="true">
      <motion.div
        className="top-progress-bar"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: [0, 0.72, 0.94] }}
        transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  )
}

/**
 * 3. DashboardSkeleton — Layout-matched in-place skeleton when loading a saved dashboard from history.
 */
export function DashboardSkeleton() {
  return (
    <div className="dash-skeleton" aria-label="Loading saved dashboard">
      <div className="dash-skel-header">
        <div>
          <div className="skel-block skel-title" />
          <div className="skel-block skel-subtitle" />
        </div>
        <div className="dash-skel-actions">
          <div className="skel-block skel-btn" />
          <div className="skel-block skel-btn" />
        </div>
      </div>

      <div className="skel-block skel-summary" />

      <div className="dash-skel-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skel-card">
            <div className="skel-block skel-kpi-label" />
            <div className="skel-block skel-kpi-val" />
            <div className="skel-block skel-kpi-tag" />
          </div>
        ))}
      </div>

      <div className="dash-skel-charts">
        {[0, 1].map((i) => (
          <div key={i} className="skel-card skel-chart-card">
            <div className="skel-block skel-chart-title" />
            <div className="skel-chart-bars">
              {[42, 74, 56, 88, 63, 95, 50].map((h, bi) => (
                <div
                  key={bi}
                  className="skel-block skel-chart-bar"
                  style={{ height: `${h}%`, animationDelay: `${bi * 90}ms` }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * 4. Loader (Default) — Document-to-Dashboard scan & assembly pipeline animation for file uploads.
 */
export default function Loader({ fileName = '' }) {
  const [currentStep, setCurrentStep] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)

  useEffect(() => {
    let step = 0
    let timerId
    const advance = () => {
      if (step < PIPELINE_STEPS.length - 1) {
        step += 1
        setCurrentStep(step)
        timerId = setTimeout(advance, STEP_DURATIONS[step])
      }
    }
    timerId = setTimeout(advance, STEP_DURATIONS[0])
    const clock = setInterval(() => setElapsedMs((ms) => ms + 100), 100)
    return () => {
      clearTimeout(timerId)
      clearInterval(clock)
    }
  }, [])

  return (
    <div className="loader-overlay">
      <motion.div
        className="loader-card pipeline-loader-card"
        initial={{ opacity: 0, y: 8, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 6, scale: 0.97 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="pipeline-meta-row">
          <span className="pipeline-status-pill">
            PROCESSING
          </span>
          <span className="pipeline-timer">{(elapsedMs / 1000).toFixed(1)}s</span>
        </div>

        {/* Active ThinkingOrb synced to pipeline stage */}
        <div className="thinking-orb-hero" style={{ width: 104, height: 104, margin: '8px auto 16px' }}>
          <ThinkingOrb
            state={PIPELINE_STEPS[currentStep].orb}
            size={64}
            theme="auto"
            aria-label={PIPELINE_STEPS[currentStep].aria}
            style={{ transform: 'scale(1.4)' }}
          />
        </div>

        <div className="loader-label">
          {fileName ? `Analyzing ${fileName}` : 'Analyzing document'}
        </div>
        <div className="loader-sublabel">
          Extracting structured metrics and indexing passages
        </div>

        <div className="loader-steps">
          {PIPELINE_STEPS.map((step, i) => (
            <div
              key={step.label}
              className={`loader-step ${i < currentStep ? 'done' : i === currentStep ? 'active' : ''}`}
            >
              {i === currentStep ? (
                <ThinkingOrb state={step.orb} size={20} theme="auto" aria-hidden="true" />
              ) : (
                <span className="step-dot" />
              )}
              <span>{step.label}</span>
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  )
}
