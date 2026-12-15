import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { motion } from 'framer-motion'
import { Check, Copy, Database, GitBranch, RotateCcw, Sigma, Sparkles, X } from 'lucide-react'
import { BsBarChartFill } from 'react-icons/bs'
import { ThinkingOrb } from 'thinking-orbs'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'

const EMPTY_CLEANING_RULES = {
  renameColumns: [],
  fillNulls: [],
  filterRows: [],
  roundDecimals: [],
}

const EMPTY_AI_EXTRAS = {
  customCleaningRules: EMPTY_CLEANING_RULES,
  aiSuggestedLinks: [],
  aiMeasures: [],
}

function countCustomCleaningRules(rules = EMPTY_CLEANING_RULES) {
  return (
    (rules.renameColumns?.length || 0) +
    (rules.fillNulls?.length || 0) +
    (rules.filterRows?.length || 0) +
    (rules.roundDecimals?.length || 0)
  )
}

export default function PowerBIPipelineModal({ dashboard, onClose, onExport }) {
  const [activeTab, setActiveTab] = useState('clean')
  const [loading, setLoading] = useState(true)
  const [aiLoading, setAiLoading] = useState(false)
  const [error, setError] = useState(null)
  const [preview, setPreview] = useState(null)
  const [exportMode, setExportMode] = useState('hybrid')
  const [copiedKey, setCopiedKey] = useState(null)

  const [cleaningOptions, setCleaningOptions] = useState({
    stripCurrency: true,
    trimWhitespace: true,
    deduplicateRows: true,
    detectDates: true,
  })
  const [generateCalendar, setGenerateCalendar] = useState(true)
  const [disabledRelationships, setDisabledRelationships] = useState([])
  const [aiExtras, setAiExtras] = useState(EMPTY_AI_EXTRAS)
  const [stagePrompts, setStagePrompts] = useState({ clean: '', relationships: '', dax: '' })
  const reqSeqRef = useRef(0)
  const abortRef = useRef(null)

  const activeCustomCleaningCount = countCustomCleaningRules(aiExtras.customCleaningRules)
  const hasAiRules =
    activeCustomCleaningCount > 0 ||
    aiExtras.aiSuggestedLinks.length > 0 ||
    aiExtras.aiMeasures.length > 0

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      abortRef.current?.abort()
    }
  }, [onClose])

  const fetchPreview = async ({ useAI = false, aiStage = 'all', customExtras = null } = {}) => {
    const seq = ++reqSeqRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const extrasToSend = customExtras || aiExtras

    if (useAI) setAiLoading(true)
    else setLoading(true)
    setError(null)

    try {
      const targetPayload = dashboard?._id && !dashboard?.isEdited
        ? { documentId: dashboard._id }
        : { dashboard }
      const res = await axios.post(`${API_BASE}/insights/export/powerbi/preview`, {
        ...targetPayload,
        useAI,
        aiStage,
        stagePrompts: useAI ? stagePrompts : undefined,
        pipelineConfig: {
          cleaningOptions,
          generateCalendar,
          disabledRelationships,
          customCleaningRules: extrasToSend.customCleaningRules,
          aiSuggestedLinks: extrasToSend.aiSuggestedLinks,
          aiMeasures: extrasToSend.aiMeasures,
        },
      }, { signal: controller.signal })
      if (seq !== reqSeqRef.current) return
      setPreview(res.data)
      if (useAI && res.data?.resolvedPipelineConfig) {
        setAiExtras({
          customCleaningRules: res.data.resolvedPipelineConfig.customCleaningRules || EMPTY_CLEANING_RULES,
          aiSuggestedLinks: res.data.resolvedPipelineConfig.aiSuggestedLinks || [],
          aiMeasures: res.data.resolvedPipelineConfig.aiMeasures || [],
        })
      }
    } catch (err) {
      if (axios.isCancel(err) || err.name === 'CanceledError') return
      if (seq !== reqSeqRef.current) return
      setError(err.response?.data?.error || 'Could not run Power BI pipeline preview.')
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false)
        setAiLoading(false)
      }
    }
  }

  useEffect(() => {
    fetchPreview({ useAI: false })
  }, [cleaningOptions, generateCalendar, disabledRelationships])

  const relKey = (r) => `${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}`

  const toggleRelationship = (r) => {
    const k = relKey(r)
    setDisabledRelationships((prev) =>
      prev.includes(k) ? prev.filter((item) => item !== k) : [...prev, k]
    )
  }

  const copyText = (key, text) => {
    navigator.clipboard?.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 1500)
  }

  const resetAiCustomizations = () => {
    setAiExtras(EMPTY_AI_EXTRAS)
    setStagePrompts({ clean: '', relationships: '', dax: '' })
    fetchPreview({ useAI: false, customExtras: EMPTY_AI_EXTRAS })
  }

  const handleStagePromptSubmit = (stage) => {
    if (aiLoading || loading) return
    if (stage === 'clean' && !stagePrompts.clean.trim()) return
    fetchPreview({ useAI: true, aiStage: stage })
  }

  const handleConfirmExport = () => {
    const cfg = preview?.resolvedPipelineConfig || {
      cleaningOptions,
      generateCalendar,
      disabledRelationships,
      ...aiExtras,
    }
    onExport(exportMode, cfg)
    onClose()
  }

  return (
    <div className="pbi-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Power BI Pipeline Studio">
      <motion.div
        className="pbi-modal-panel"
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pbi-modal-head">
          <div className="pbi-modal-title-group">
            <BsBarChartFill size={18} style={{ color: '#F2C811', flexShrink: 0 }} />
            <div>
              <h3>Power BI Pipeline Studio</h3>
              <p>Review automated data cleaning, model relationships, and DAX before exporting `.pbip`</p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {hasAiRules && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={aiLoading || loading}
                onClick={resetAiCustomizations}
                title="Clear custom AI rules and revert to automated defaults"
              >
                <RotateCcw size={13} />
                Reset AI Rules
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              disabled={aiLoading || loading}
              onClick={() => fetchPreview({ useAI: true, aiStage: 'all' })}
              title="Run AI across cleaning, relationships, and DAX (uses any optional stage prompts)"
            >
              {aiLoading ? <ThinkingOrb state="thinking" size={16} theme="auto" /> : <Sparkles size={14} />}
              {aiLoading ? 'Analyzing…' : preview?.ai?.used ? 'Refresh AI' : 'Enhance with AI'}
            </button>
            <button type="button" className="chart-expand-btn" onClick={onClose} aria-label="Close">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="pbi-modal-tabs">
          <button
            type="button"
            className={`pbi-tab-btn${activeTab === 'clean' ? ' active' : ''}`}
            onClick={() => setActiveTab('clean')}
          >
            <Database size={14} />
            <span>1. Clean &amp; Transform ({preview?.tables?.length ?? 0})</span>
          </button>
          <button
            type="button"
            className={`pbi-tab-btn${activeTab === 'relationships' ? ' active' : ''}`}
            onClick={() => setActiveTab('relationships')}
          >
            <GitBranch size={14} />
            <span>2. Relationships ({preview?.relationships?.filter((r) => r.enabled !== false).length ?? 0})</span>
          </button>
          <button
            type="button"
            className={`pbi-tab-btn${activeTab === 'dax' ? ' active' : ''}`}
            onClick={() => setActiveTab('dax')}
          >
            <Sigma size={14} />
            <span>3. DAX Measures ({preview?.measures?.length ?? 0})</span>
          </button>
        </div>

        <div className="pbi-modal-body">
          {error && <div className="pbi-modal-error">{error}</div>}
          {loading && !preview ? (
            <div className="pbi-modal-loading">
              <ThinkingOrb state="shaping" size={28} theme="auto" />
              <span>Profiling tables, detecting keys, and synthesizing DAX…</span>
            </div>
          ) : preview ? (
            <>
              {activeTab === 'clean' && (
                <div className="pbi-tab-pane">
                  <div className="pbi-toggles-bar">
                    <label className="pbi-check-pill">
                      <input
                        type="checkbox"
                        checked={cleaningOptions.stripCurrency}
                        onChange={(e) => setCleaningOptions((o) => ({ ...o, stripCurrency: e.target.checked }))}
                      />
                      <span>Parse currency &amp; %</span>
                    </label>
                    <label className="pbi-check-pill">
                      <input
                        type="checkbox"
                        checked={cleaningOptions.trimWhitespace}
                        onChange={(e) => setCleaningOptions((o) => ({ ...o, trimWhitespace: e.target.checked }))}
                      />
                      <span>Trim whitespace</span>
                    </label>
                    <label className="pbi-check-pill">
                      <input
                        type="checkbox"
                        checked={cleaningOptions.deduplicateRows}
                        onChange={(e) => setCleaningOptions((o) => ({ ...o, deduplicateRows: e.target.checked }))}
                      />
                      <span>Deduplicate rows</span>
                    </label>
                    <label className="pbi-check-pill">
                      <input
                        type="checkbox"
                        checked={generateCalendar}
                        onChange={(e) => setGenerateCalendar(e.target.checked)}
                      />
                      <span>Auto Dim_Calendar</span>
                    </label>
                  </div>

                  <div className="pbi-prompt-bar">
                    <input
                      type="text"
                      className="pbi-prompt-input"
                      placeholder="Optional cleaning prompt (e.g. Fill null Revenue with 0, rename Col1 to Month, filter Status != Cancelled)"
                      value={stagePrompts.clean}
                      disabled={aiLoading || loading}
                      onChange={(e) => setStagePrompts((p) => ({ ...p, clean: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          handleStagePromptSubmit('clean')
                        }
                      }}
                    />
                    {activeCustomCleaningCount > 0 && (
                      <span className="pbi-prompt-badge">{activeCustomCleaningCount} custom rule{activeCustomCleaningCount > 1 ? 's' : ''}</span>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost pbi-prompt-btn"
                      disabled={aiLoading || loading || !stagePrompts.clean.trim()}
                      onClick={() => handleStagePromptSubmit('clean')}
                    >
                      <Sparkles size={13} />
                      <span>Apply Rule</span>
                    </button>
                  </div>

                  {preview.datasets?.skipped?.length > 0 && (
                    <div className="pbi-empty-note">
                      {preview.datasets.skipped.length} attached dataset(s) were skipped: {preview.datasets.skipped.map((s) => `${s.name || s.id || s.kind} — ${s.reason}`).join('; ')}
                    </div>
                  )}

                  {preview.tables.length === 0 ? (
                    <div className="pbi-empty-note">
                      No data tables were extracted in this document — charts and KPIs will still export into Power BI.
                    </div>
                  ) : (
                    preview.tables.map((t) => (
                      <div key={t.tableName} className="pbi-section-card">
                        <div className="pbi-section-head">
                          <div>
                            <strong>{t.tableName}</strong>
                            <span className="pbi-muted">
                              {' · '}{t.rowCountIsEstimate ? `${Number(t.rowCount).toLocaleString()}+ rows (sampled)` : `${Number(t.rowCount).toLocaleString()} rows`}
                              {' · '}{t.columns.length} columns
                              {t.sourceKind && t.sourceKind !== 'inline' ? ` · streamed from ${t.sourceKind === 'mcp' ? 'MCP' : 'uploaded file'}${t.sourceName ? ` (${t.sourceName})` : ''}` : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="chart-ctrl-btn"
                            onClick={() => copyText(`m-${t.tableName}`, t.powerQueryM)}
                          >
                            {copiedKey === `m-${t.tableName}` ? <Check size={12} /> : <Copy size={12} />}
                            <span>{copiedKey === `m-${t.tableName}` ? 'Copied M' : 'Copy Power Query M'}</span>
                          </button>
                        </div>
                        {t.cleaningLog.length > 0 && (
                          <div className="pbi-log-chips">
                            {t.cleaningLog.map((msg, i) => (
                              <span key={i} className="pbi-log-chip">{msg}</span>
                            ))}
                          </div>
                        )}
                        <div className="pbi-col-grid">
                          {t.columns.map((c) => (
                            <div key={c.colName} className="pbi-col-pill">
                              <span className="pbi-col-name">{c.colName}</span>
                              <span className="pbi-col-type">{c.daxType}</span>
                              {c.nullCount > 0 && <span className="pbi-col-null">{c.nullCount} nulls</span>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'relationships' && (
                <div className="pbi-tab-pane">
                  <div className="pbi-prompt-bar">
                    <input
                      type="text"
                      className="pbi-prompt-input"
                      placeholder="Optional relationship prompt (e.g. Link Sales[CustCode] to Customers[CustomerID], or leave blank to auto-discover)"
                      value={stagePrompts.relationships}
                      disabled={aiLoading || loading}
                      onChange={(e) => setStagePrompts((p) => ({ ...p, relationships: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          handleStagePromptSubmit('relationships')
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost pbi-prompt-btn"
                      disabled={aiLoading || loading}
                      onClick={() => handleStagePromptSubmit('relationships')}
                    >
                      <Sparkles size={13} />
                      <span>Link with AI</span>
                    </button>
                  </div>
                  {preview.dimCalendar && (
                    <div className="pbi-calendar-banner">
                      <strong>{preview.dimCalendar.tableName}</strong> generated automatically ({preview.dimCalendar.rowCount} date rows) for time-intelligence linking.
                    </div>
                  )}
                  {preview.relationships.length === 0 ? (
                    <div className="pbi-empty-note">
                      No cross-table foreign keys or date columns were detected to link automatically.
                    </div>
                  ) : (
                    preview.relationships.map((rel) => {
                      const active = rel.enabled !== false
                      const k = relKey(rel)
                      return (
                        <label key={k} className={`pbi-rel-row${active ? ' active' : ''}`}>
                          <input type="checkbox" checked={active} onChange={() => toggleRelationship(rel)} />
                          <div className="pbi-rel-expr">
                            <code>{rel.fromTable}[{rel.fromColumn}]</code>
                            <span className="pbi-rel-arrow">{rel.cardinality === 'oneToOne' ? '1 ── 1' : '* ── 1'}</span>
                            <code>{rel.toTable}[{rel.toColumn}]</code>
                          </div>
                          <span className="pbi-log-chip">{rel.source} · {Math.round((rel.confidence || 1) * 100)}%</span>
                        </label>
                      )
                    })
                  )}
                </div>
              )}

              {activeTab === 'dax' && (
                <div className="pbi-tab-pane">
                  <div className="pbi-prompt-bar">
                    <input
                      type="text"
                      className="pbi-prompt-input"
                      placeholder="Optional DAX prompt (e.g. Add Gross Margin % and YoY Growth %, or leave blank for auto-measures)"
                      value={stagePrompts.dax}
                      disabled={aiLoading || loading}
                      onChange={(e) => setStagePrompts((p) => ({ ...p, dax: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          handleStagePromptSubmit('dax')
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost pbi-prompt-btn"
                      disabled={aiLoading || loading}
                      onClick={() => handleStagePromptSubmit('dax')}
                    >
                      <Sparkles size={13} />
                      <span>Generate DAX</span>
                    </button>
                  </div>
                  {preview.measures.length === 0 ? (
                    <div className="pbi-empty-note">
                      KPI &amp; Chart DAX measures are included automatically; no extra table measures were synthesized.
                    </div>
                  ) : (
                    preview.measures.map((m) => (
                      <div key={m.name} className="pbi-dax-row">
                        <div className="pbi-section-head">
                          <div>
                            <strong>{m.name}</strong>
                            <span className="pbi-muted"> · {m.tableName} · {m.category}</span>
                          </div>
                          <button
                            type="button"
                            className="chart-ctrl-btn"
                            onClick={() => copyText(`dax-${m.name}`, `${m.name} = ${m.expression}`)}
                          >
                            {copiedKey === `dax-${m.name}` ? <Check size={12} /> : <Copy size={12} />}
                            <span>{copiedKey === `dax-${m.name}` ? 'Copied' : 'Copy DAX'}</span>
                          </button>
                        </div>
                        <code className="pbi-dax-code">{m.name} = {m.expression}</code>
                        {m.description && <div className="pbi-muted" style={{ marginTop: '4px' }}>{m.description}</div>}
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="pbi-modal-foot">
          <div className="pbi-mode-select">
            <label htmlFor="pbi-export-mode">Visual Mode:</label>
            <select id="pbi-export-mode" value={exportMode} onChange={(e) => setExportMode(e.target.value)}>
              <option value="hybrid">Hybrid (Native + TypeScript .pbiviz)</option>
              <option value="native">Native Power BI Visuals Only</option>
              <option value="custom">Custom TypeScript Visuals Only</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleConfirmExport}>
              <BsBarChartFill size={14} style={{ color: '#F2C811' }} />
              Export .pbip.zip
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
