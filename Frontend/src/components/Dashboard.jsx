import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Download, ChevronDown, Edit3, Plus, MessageSquare } from 'lucide-react'
import { ThinkingOrb } from 'thinking-orbs'
import jsPDF from 'jspdf'
import KPICard from './KPICard'
import ChartCard from './ChartCard'
import DataEditor from './DataEditor'
import domtoimage from 'dom-to-image-more'

const PdfLogo = () => (
  <svg className="format-logo" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M5 2.5A1.5 1.5 0 0 1 6.5 1h7.586a1.5 1.5 0 0 1 1.06.44l3.914 3.914A1.5 1.5 0 0 1 19.5 6.414V21.5A1.5 1.5 0 0 1 18 23H6.5A1.5 1.5 0 0 1 5 21.5v-19Z" fill="#DC2626" />
    <path d="M14 1v4a1.5 1.5 0 0 0 1.5 1.5h4" fill="#FCA5A5" />
    <rect x="2.5" y="12.5" width="15" height="7" rx="1.5" fill="#991B1B" />
    <text x="10" y="17.7" textAnchor="middle" fill="#FFFFFF" fontSize="5.4" fontWeight="800" fontFamily="Inter, system-ui, sans-serif" letterSpacing="0.4">PDF</text>
  </svg>
)

const PngLogo = () => (
  <svg className="format-logo" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
    <rect x="2" y="2" width="20" height="20" rx="4" fill="#2563EB" />
    <circle cx="8.5" cy="8.5" r="2" fill="#BFDBFE" />
    <path d="M4.5 16.5 9.5 11.5l3.5 3.5 2.5-2.5 4 4H4.5Z" fill="#EFF6FF" />
    <rect x="2" y="15.5" width="20" height="6.5" rx="2" fill="#1D4ED8" />
    <text x="12" y="20.4" textAnchor="middle" fill="#FFFFFF" fontSize="5.2" fontWeight="800" fontFamily="Inter, system-ui, sans-serif" letterSpacing="0.5">PNG</text>
  </svg>
)

const CsvLogo = () => (
  <svg className="format-logo" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M5 2.5A1.5 1.5 0 0 1 6.5 1h7.586a1.5 1.5 0 0 1 1.06.44l3.914 3.914A1.5 1.5 0 0 1 19.5 6.414V21.5A1.5 1.5 0 0 1 18 23H6.5A1.5 1.5 0 0 1 5 21.5v-19Z" fill="#16A34A" />
    <path d="M14 1v4a1.5 1.5 0 0 0 1.5 1.5h4" fill="#86EFAC" />
    <path d="M8 8.5h8M8 11h8M12 7v5.5" stroke="#DCFCE7" strokeWidth="1.2" strokeLinecap="round" />
    <rect x="2.5" y="13" width="15" height="7" rx="1.5" fill="#14532D" />
    <text x="10" y="18.2" textAnchor="middle" fill="#FFFFFF" fontSize="5.3" fontWeight="800" fontFamily="Inter, system-ui, sans-serif" letterSpacing="0.4">CSV</text>
  </svg>
)

const JsonLogo = () => (
  <svg className="format-logo" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
    <rect x="2" y="2" width="20" height="20" rx="4" fill="#D97706" />
    <path d="M9.2 6.5c-1.1 0-1.6.6-1.6 1.6v1.4c0 .7-.4 1.1-1.1 1.3.7.2 1.1.6 1.1 1.3v1.4c0 1 .5 1.6 1.6 1.6M14.8 6.5c1.1 0 1.6.6 1.6 1.6v1.4c0 .7.4 1.1 1.1 1.3-.7.2-1.1.6-1.1 1.3v1.4c0 1-.5 1.6-1.6 1.6" stroke="#FEF3C7" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="2" y="15.5" width="20" height="6.5" rx="2" fill="#92400E" />
    <text x="12" y="20.4" textAnchor="middle" fill="#FFFFFF" fontSize="4.9" fontWeight="800" fontFamily="Inter, system-ui, sans-serif" letterSpacing="0.3">JSON</text>
  </svg>
)

export default function Dashboard({ data, onReset, onUpdateDocument, onSwitchToChat }) {
  const [exporting, setExporting] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [currentData, setCurrentData] = useState(data)

  useEffect(() => {
    setCurrentData(data)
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
          {currentData.fileName && (
            <p>{currentData.fileName}</p>
          )}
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
              {exporting ? 'Exporting…' : 'Export'}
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
                    <PdfLogo />
                    Download PDF Report
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportPNG(); setExportMenuOpen(false); }}>
                    <PngLogo />
                    Download PNG Image
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportCSV(); setExportMenuOpen(false); }}>
                    <CsvLogo />
                    Download CSV Tables
                  </button>
                  <button className="dropdown-item" onClick={() => { handleExportJSON(); setExportMenuOpen(false); }}>
                    <JsonLogo />
                    Download JSON Data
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
        {charts.length > 0 && (
          <>
            <div className="section-header-row">
              <div className="section-label">Visualizations</div>
              <span className="section-count-pill">{charts.length}</span>
            </div>
            <div className="charts-grid">
              {charts.map((chart, i) => (
                <ChartCard key={chart.id || i} chart={chart} index={i} />
              ))}
            </div>
          </>
        )}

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
