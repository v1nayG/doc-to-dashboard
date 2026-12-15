import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import axios from 'axios'
import { Download, ChevronDown, Edit3, Plus, MessageSquare, SlidersHorizontal, X } from 'lucide-react'
import { FaFilePdf, FaFileCsv, FaMicrosoft } from 'react-icons/fa6'
import { BsFiletypePng, BsBarChartFill } from 'react-icons/bs'
import { SiJson } from 'react-icons/si'
import { TbPackageExport } from 'react-icons/tb'
import { ThinkingOrb } from 'thinking-orbs'
import jsPDF from 'jspdf'
import KPICard from './KPICard'
import ChartCard from './ChartCard'
import DataEditor from './DataEditor'
import PowerBIPipelineModal from './PowerBIPipelineModal'
import { POWERBI_VISUALS } from './visualCatalog'
import domtoimage from 'dom-to-image-more'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'

export default function Dashboard({ data, onReset, onUpdateDocument, onSwitchToChat }) {
  const [exporting, setExporting] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [currentData, setCurrentData] = useState(data)
  const [selectedChartIndex, setSelectedChartIndex] = useState(0)
  const [chartTypes, setChartTypes] = useState({})
  const [applyToAll, setApplyToAll] = useState(false)
  const [pbiNotice, setPbiNotice] = useState(null)
  const [pbiProgress, setPbiProgress] = useState(null)
  const [pbiStudioOpen, setPbiStudioOpen] = useState(false)

  useEffect(() => {
    setCurrentData(data)
    setSelectedChartIndex(0)
    setChartTypes({})
  }, [data])

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!e.target.closest('.dropdown-container')) {
        setExportMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleExportPNG = async () => {
    setExporting(true)
    try {
      const dashboardElement = document.getElementById('dashboard-content')
      if (!dashboardElement) return

      const isLight = document.documentElement.getAttribute('data-theme') === 'light'
      const dataUrl = await domtoimage.toPng(dashboardElement, {
        scale: 2,
        bgcolor: isLight ? '#f8fafc' : '#09090b',
        style: { fontFamily: 'inherit', padding: '16px' }
      })

      const link = document.createElement('a')
      link.href = dataUrl
      link.download = `${currentData.title || 'dashboard'}.png`
      link.click()
    } catch (err) {
      console.error('Failed to export PNG', err)
      alert('Failed to export PNG. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  const handleExportPDF = async () => {
    setExporting(true)
    try {
      const dashboardElement = document.getElementById('dashboard-content')
      if (!dashboardElement) return

      const isLight = document.documentElement.getAttribute('data-theme') === 'light'
      const dataUrl = await domtoimage.toPng(dashboardElement, {
        scale: 2,
        bgcolor: isLight ? '#f8fafc' : '#09090b',
        style: { fontFamily: 'inherit', padding: '16px' }
      })

      const img = new Image()
      img.src = dataUrl
      await new Promise(resolve => { img.onload = resolve })

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      })

      const pdfWidth = pdf.internal.pageSize.getWidth()
      const pdfHeight = (img.height * pdfWidth) / img.width

      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight)
      pdf.save(`${currentData.title || 'dashboard'}-report.pdf`)
    } catch (err) {
      console.error('Failed to export PDF', err)
      alert('Failed to export PDF. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(currentData, null, 2));
    const link = document.createElement('a');
    link.href = dataStr;
    link.download = `${currentData.title || 'dashboard'}_data.json`;
    link.click();
  }

  const handleExportCSV = () => {
    // Basic CSV export for tables
    let csvContent = "data:text/csv;charset=utf-8,";
    
    if (currentData.tables && currentData.tables.length > 0) {
      currentData.tables.forEach(table => {
        csvContent += `${table.title}\n`;
        csvContent += table.headers.join(",") + "\n";
        table.rows.forEach(row => {
          // Escape quotes and wrap in quotes to handle commas inside cells
          const csvRow = row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",");
          csvContent += csvRow + "\n";
        });
        csvContent += "\n";
      });
    } else {
      csvContent += "No table data available\n";
    }

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${currentData.title || 'dashboard'}_tables.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const triggerBlobDownload = (blob, filename) => {
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
  }

  const readFilenameHeader = (disposition, fallback) => {
    const match = typeof disposition === 'string' && disposition.match(/filename="?([^"]+)"?/i)
    return match ? match[1] : fallback
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  // Large exports stream through a background job; poll until the ZIP is ready, then download it.
  const runPowerBIExportJob = async (payload) => {
    const start = await axios.post(`${API_BASE}/insights/export/powerbi/jobs`, payload)
    const jobId = start.data?.jobId
    if (!jobId) throw new Error('Export job did not start.')
    const deadline = Date.now() + 30 * 60 * 1000
    let delay = 1000
    while (Date.now() < deadline) {
      await sleep(delay)
      delay = Math.min(delay * 1.5, 5000)
      const { data: job } = await axios.get(`${API_BASE}/insights/export/powerbi/jobs/${jobId}`)
      const phase = job?.progress?.phase
      const rows = job?.progress?.rows
      setPbiProgress(phase ? `${phase}${rows ? ` · ${Number(rows).toLocaleString()} rows` : ''}` : job?.status || 'queued')
      if (job?.status === 'completed') {
        return axios.get(`${API_BASE}/insights/export/powerbi/jobs/${jobId}/download`, { responseType: 'blob' })
      }
      if (job?.status === 'failed') throw new Error(job.error || 'Power BI export failed.')
    }
    throw new Error('Power BI export timed out.')
  }

  const handleExportPowerBI = async (mode = 'hybrid', pipelineConfig = {}) => {
    setExporting(true)
    setPbiNotice(null)
    setPbiProgress('queued')
    try {
      const payload = currentData?._id && !currentData?.isEdited
        ? { documentId: currentData._id, mode, chartTypes, pipelineConfig }
        : { dashboard: currentData, mode, chartTypes, pipelineConfig }
      let response
      try {
        response = await runPowerBIExportJob(payload)
      } catch (jobErr) {
        if (jobErr.response?.status !== 404) throw jobErr
        response = await axios.post(`${API_BASE}/insights/export/powerbi`, payload, { responseType: 'blob' })
      }
      const fallbackName = `${(currentData.title || 'DocDash_Report').replace(/[^a-zA-Z0-9_-]+/g, '_')}.pbip.zip`
      const filename = readFilenameHeader(response.headers?.['content-disposition'], fallbackName)
      const slug = response.headers?.['x-powerbi-project'] || filename.replace(/\.pbip\.zip$/i, '')
      const usesCustom = response.headers?.['x-powerbi-custom-visual'] === 'true'
      triggerBlobDownload(new Blob([response.data], { type: 'application/zip' }), filename)
      setPbiNotice({ filename, slug, mode, usesCustom })
    } catch (err) {
      let msg = err.message || 'Failed to export Power BI project.'
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text())
          if (parsed?.error) msg = parsed.error
        } catch (_) {}
      } else if (err.response?.data?.error) {
        msg = err.response.data.error
      }
      alert(msg)
    } finally {
      setExporting(false)
      setPbiProgress(null)
    }
  }

  const handleDownloadCustomVisual = async () => {
    setExporting(true)
    try {
      const response = await axios.get(`${API_BASE}/insights/export/powerbi/visual`, { responseType: 'blob' })
      const filename = readFilenameHeader(response.headers?.['content-disposition'], 'DocDashUniversal.1.0.0.0.pbiviz')
      triggerBlobDownload(new Blob([response.data], { type: 'application/octet-stream' }), filename)
    } catch (err) {
      alert(err.response?.data?.error || 'Could not download DocDash custom visual (.pbiviz).')
    } finally {
      setExporting(false)
    }
  }

  const handleSaveEdit = (newData) => {
    const updated = { ...newData, isEdited: true };
    setCurrentData(updated);
    setIsEditing(false);
    if (onUpdateDocument) {
      onUpdateDocument(updated);
    }
  }

  const kpis   = currentData.kpis   || []
  const charts = currentData.charts || []
  const tables = currentData.tables || []

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      {isEditing && (
        <DataEditor 
          data={currentData} 
          onSave={handleSaveEdit} 
          onClose={() => setIsEditing(false)} 
        />
      )}
      {pbiStudioOpen && (
        <PowerBIPipelineModal
          dashboard={currentData}
          onClose={() => setPbiStudioOpen(false)}
          onExport={(mode, cfg) => handleExportPowerBI(mode, cfg)}
        />
      )}

      {/* Header */}
      <div className="dashboard-header">
        <div className="dashboard-title-area">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
            {currentData.document_type && (
              <div className="doc-badge">{currentData.document_type}</div>
            )}
            <span className="studio-meta-pill" style={{ padding: '3px 10px', fontSize: '0.68rem' }}>
              {kpis.length} KPIs · {charts.length} Charts · {tables.length} Tables
            </span>
            {currentData.isEdited && (
              <div className="edited-badge" title="Manually edited for accuracy">
                <Edit3 size={11} />
                Edited
              </div>
            )}
          </div>
          <h2>{currentData.title || 'Generated Dashboard'}</h2>
          {currentData.sourceFiles?.length > 1 ? (
            <p title={currentData.sourceFiles.join(', ')}>
              Merged {currentData.sourceFiles.length} files: {currentData.sourceFiles.join(' · ')}
            </p>
          ) : currentData.fileName ? (
            <p>{currentData.fileName}</p>
          ) : null}
        </div>
        <div className="dashboard-actions">
          {onSwitchToChat && (
            <button type="button" className="btn btn-ghost" onClick={onSwitchToChat}>
              <MessageSquare size={14} />
              Switch to Chat
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => setIsEditing(true)}>
            <Edit3 size={14} />
            Edit data
          </button>
          
          <div className="dropdown-container">
            <button 
              className="btn btn-primary" 
              onClick={() => setExportMenuOpen(!exportMenuOpen)}
              disabled={exporting}
            >
              {exporting ? <ThinkingOrb state="shaping" size={20} theme="auto" aria-label="Exporting dashboard" /> : <Download size={15} strokeWidth={2} />}
              {exporting ? (pbiProgress ? `Exporting… ${pbiProgress}` : 'Exporting…') : 'Export'}
              <ChevronDown 
                size={14} 
                strokeWidth={2} 
                style={{ 
                  marginLeft: '4px', opacity: 0.7, 
                  transform: exportMenuOpen ? 'rotate(180deg)' : 'none', 
                  transition: 'transform 0.2s' 
                }} 
              />
            </button>
            
            <AnimatePresence>
              {exportMenuOpen && (
                <motion.div 
                  className="dropdown-menu"
                  initial={{ opacity: 0, y: -5, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -5, scale: 0.95 }}
                  transition={{ duration: 0.15 }}
                >
                  <button className="dropdown-item" onClick={() => { handleExportPDF(); setExportMenuOpen(false); }}>
                    <FaFilePdf className="format-logo" size={16} style={{ color: '#EF4444', flexShrink: 0 }} />
                    Download PDF Report
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportPNG(); setExportMenuOpen(false); }}>
                    <BsFiletypePng className="format-logo" size={17} style={{ color: '#3B82F6', flexShrink: 0 }} />
                    Download PNG Image
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportCSV(); setExportMenuOpen(false); }}>
                    <FaFileCsv className="format-logo" size={16} style={{ color: '#10B981', flexShrink: 0 }} />
                    Download CSV Tables
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportJSON(); setExportMenuOpen(false); }}>
                    <SiJson className="format-logo" size={16} style={{ color: '#F59E0B', flexShrink: 0 }} />
                    Download JSON Data
                  </button>
                  <div className="dropdown-divider" />
                  <button className="dropdown-item" onClick={() => { setPbiStudioOpen(true); setExportMenuOpen(false); }}>
                    <SlidersHorizontal className="format-logo" size={16} style={{ color: '#F2C811', flexShrink: 0 }} />
                    <span className="dropdown-item-stack">
                      <span>Power BI Pipeline Studio…</span>
                      <span className="dropdown-item-sub">Clean, relationships &amp; DAX</span>
                    </span>
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportPowerBI('hybrid'); setExportMenuOpen(false); }}>
                    <BsBarChartFill className="format-logo" size={16} style={{ color: '#F2C811', flexShrink: 0 }} />
                    <span className="dropdown-item-stack">
                      <span>Power BI Project (.pbip)</span>
                      <span className="dropdown-item-sub">TMDL model + custom visuals</span>
                    </span>
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportPowerBI('native'); setExportMenuOpen(false); }}>
                    <FaMicrosoft className="format-logo" size={15} style={{ color: '#00A4EF', flexShrink: 0 }} />
                    <span className="dropdown-item-stack">
                      <span>Power BI Native Only</span>
                      <span className="dropdown-item-sub">Built-in visuals, zero prompts</span>
                    </span>
                  </button>
                  <button className="dropdown-item" onClick={() => { handleDownloadCustomVisual(); setExportMenuOpen(false); }}>
                    <TbPackageExport className="format-logo" size={16} style={{ color: '#8B5CF6', flexShrink: 0 }} />
                    <span className="dropdown-item-stack">
                      <span>DocDash Visual (.pbiviz)</span>
                      <span className="dropdown-item-sub">TypeScript 42-chart plugin</span>
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button type="button" className="btn btn-ghost" onClick={onReset}>
            <Plus size={14} />
            New
          </button>
        </div>
      </div>

      <div className="dashboard-wrapper" id="dashboard-content">
        {pbiNotice && (
          <div className="pbi-export-notice" role="status">
            <div className="pbi-export-notice-body">
              <BsBarChartFill size={16} style={{ color: '#F2C811', flexShrink: 0 }} />
              <div>
                <strong>{pbiNotice.filename}</strong> downloaded with embedded TMDL data tables &amp; measures.
                {' '}Extract the ZIP, double-click <code>{pbiNotice.slug}.pbip</code> in Power BI Desktop
                {pbiNotice.usesCustom ? ' (click Enable if prompted for DocDash Custom Visual)' : ''}, and press <code>Ctrl+S</code> to save as <code>.pbix</code>.
              </div>
            </div>
            <button type="button" className="pbi-export-notice-close" onClick={() => setPbiNotice(null)} aria-label="Dismiss Power BI notice">
              <X size={14} />
            </button>
          </div>
        )}
        {/* Summary */}
        {currentData.summary && (
          <motion.div
            className="summary-card"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
          >
            <div className="summary-eyebrow">Executive Summary</div>
            <p className="summary-text">{currentData.summary}</p>
          </motion.div>
        )}

        {/* KPIs */}
        {kpis.length > 0 && (
          <>
            <div className="section-header-row">
              <div className="section-label">Key Metrics</div>
              <span className="section-count-pill">{kpis.length}</span>
            </div>
            <div className="kpi-grid">
              {kpis.map((kpi, i) => (
                <KPICard key={i} kpi={kpi} index={i} />
              ))}
            </div>
          </>
        )}

        {/* Charts */}
        {charts.length > 0 && (() => {
          const activeIndex = selectedChartIndex < charts.length ? selectedChartIndex : 0
          const activeChartType = chartTypes[activeIndex] || charts[activeIndex]?.type || 'bar'
          const handleSelectVisual = (visualId) => {
            if (applyToAll) {
              const next = {}
              charts.forEach((_, idx) => { next[idx] = visualId })
              setChartTypes(next)
            } else {
              setChartTypes(prev => ({ ...prev, [activeIndex]: visualId }))
            }
          }
          return (
            <>
              <div className="section-header-row">
                <div className="section-label">Visualizations</div>
                <span className="section-count-pill">{charts.length}</span>
              </div>

              <div className="pbi-visuals-pane" role="region" aria-label="Visualizations selector">
                <div className="pbi-visuals-bar-head">
                  <div className="pbi-visuals-target">
                    <span className="pbi-visuals-eyebrow">Visualizations</span>
                    <span className="pbi-visuals-selected-name">
                      {applyToAll
                        ? `All ${charts.length} charts`
                        : `Chart ${activeIndex + 1}: ${charts[activeIndex]?.title || 'Selected'}`}
                    </span>
                  </div>
                  <div className="pbi-visuals-controls">
                    {charts.length > 1 && (
                      <button
                        type="button"
                        className={`pbi-apply-all-btn${applyToAll ? ' active' : ''}`}
                        onClick={() => setApplyToAll(v => !v)}
                      >
                        Apply to all
                      </button>
                    )}
                  </div>
                </div>
                <div className="pbi-visuals-grid">
                  {POWERBI_VISUALS.map(v => {
                    const VIcon = v.Icon
                    const isActive = activeChartType === v.id
                    return (
                      <button
                        key={v.id}
                        type="button"
                        className={`pbi-viz-btn${isActive ? ' active' : ''}`}
                        onClick={() => handleSelectVisual(v.id)}
                        aria-label={v.name}
                        data-tooltip={v.name}
                      >
                        <VIcon size={18} />
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="charts-grid">
                {charts.map((chart, i) => (
                  <ChartCard
                    key={chart.id || i}
                    chart={chart}
                    index={i}
                    visualType={chartTypes[i] || chart.type || 'bar'}
                    isSelected={!applyToAll && i === activeIndex}
                    onSelect={() => {
                      setApplyToAll(false)
                      setSelectedChartIndex(i)
                    }}
                  />
                ))}
              </div>
            </>
          )
        })()}

        {/* Tables */}
        {tables.length > 0 && (
          <div className="tables-section">
            <div className="section-header-row">
              <div className="section-label">Data Tables</div>
              <span className="section-count-pill">{tables.length}</span>
            </div>
            {tables.map((table, ti) => (
              <div key={ti} className="table-wrapper">
                {table.title && <div className="table-heading">{table.title}</div>}
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>{(table.headers || []).map((h, i) => <th key={i}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {(table.rows || []).map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => <td key={ci}>{cell}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty */}
        {kpis.length === 0 && charts.length === 0 && tables.length === 0 && (
          <div className="empty-state">
            <div className="empty-icon">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>
              </svg>
            </div>
            <h3>Couldn't extract enough data</h3>
            <p>Try uploading a document with tables, numbers, or structured data.</p>
          </div>
        )}
      </div>
    </motion.div>
  )
}
