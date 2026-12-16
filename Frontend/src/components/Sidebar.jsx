import { useState, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Clock, FileText, Plus, Search, Trash2, LayoutDashboard, Bot, Workflow } from 'lucide-react'

const PRODUCTS = [
  { id: 'dashboards', label: 'Dashboards', icon: <LayoutDashboard size={15} strokeWidth={1.9} />, live: true },
  { id: 'analyst', label: 'Data Analyst', icon: <Bot size={15} strokeWidth={1.9} />, live: false },
  { id: 'powerbi', label: 'Power BI Automation', icon: <Workflow size={15} strokeWidth={1.9} />, live: false },
]

const getFileExt = (doc) => {
  if (doc?.fileType === 'multi' || doc?.dashboardData?.sourceFiles?.length > 1) return 'MULTI'
  const name = typeof doc === 'string' ? doc : (doc?.fileName || '')
  const ext = name.split('.').pop()?.toUpperCase()
  return ext || 'DOC'
}

const formatDate = (dateStr) => {
  const d = new Date(dateStr)
  const now = new Date()
  const diff = now - d
  if (diff < 60000) return 'Just now'
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`
  if (diff < 172800000) return 'Yesterday'
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export default function Sidebar({ history, activeId, onSelect, onDelete, onNew }) {
  const [query, setQuery] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  const filteredHistory = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return history
    return history.filter(doc =>
      (doc.fileName || '').toLowerCase().includes(q) ||
      (doc.dashboardData?.title || '').toLowerCase().includes(q) ||
      (doc.dashboardData?.document_type || '').toLowerCase().includes(q)
    )
  }, [history, query])

  return (
    <motion.div
      className="sidebar"
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: 260, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={{ type: 'spring', bounce: 0, duration: 0.35 }}
      style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}
    >
      {/* Product switcher */}
      <nav className="ws-products" aria-label="Products">
        {PRODUCTS.map(({ id, label, icon, live }) => (
          <button
            key={id}
            type="button"
            className={`ws-product${live ? ' active' : ''}`}
            disabled={!live}
            aria-current={live ? 'page' : undefined}
            title={live ? label : `${label} — coming soon`}
          >
            {icon}
            <span className="ws-product-label">{label}</span>
            {!live && <span className="ws-soon">Soon</span>}
          </button>
        ))}
      </nav>

      {/* Header */}
      <div className="sidebar-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="sidebar-header-icon">
            <Clock size={14} strokeWidth={2} />
          </div>
          <span className="sidebar-title">Documents</span>
        </div>
        {history.length > 0 && (
          <span className="sidebar-count">{history.length}</span>
        )}
      </div>

      {/* Quick Actions & Filter */}
      <div className="sidebar-controls">
        {onNew && (
          <button
            type="button"
            className="btn btn-primary sidebar-new-btn"
            onClick={onNew}
          >
            <Plus size={14} strokeWidth={2.2} />
            New analysis
          </button>
        )}
        {history.length > 2 && (
          <div className="sidebar-search-wrap">
            <Search size={13} className="sidebar-search-icon" />
            <input
              type="text"
              className="sidebar-search-input"
              placeholder="Filter files…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter saved documents"
            />
          </div>
        )}
      </div>

      {/* List */}
      <div className="history-list">
        {history.length === 0 ? (
          <div className="sidebar-empty">
            <div className="sidebar-empty-badge">
              <FileText size={18} strokeWidth={1.6} />
            </div>
            <p style={{ fontWeight: 500, marginBottom: 4, color: 'var(--text-primary)' }}>No documents yet</p>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.76rem' }}>Upload a file to generate a dashboard</p>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="sidebar-empty" style={{ paddingTop: '2rem' }}>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>No matching files</p>
          </div>
        ) : (
          <AnimatePresence>
            {filteredHistory.map((doc, i) => {
              const docId = doc._id?.toString()
              const isActive = activeId === (docId || i)
              const isConfirming = Boolean(docId && confirmDeleteId === docId)
              const docType = doc.dashboardData?.document_type

              return (
                <motion.div
                  key={doc._id || i}
                  className={`history-item ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setConfirmDeleteId(null)
                    onSelect(doc)
                  }}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ delay: i * 0.02, duration: 0.18 }}
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeBar"
                      style={{
                        position: 'absolute',
                        left: 0,
                        top: '22%',
                        bottom: '22%',
                        width: 3,
                        borderRadius: 4,
                        background: 'var(--accent)',
                      }}
                    />
                  )}

                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    <div className="history-ext-badge">
                      {getFileExt(doc)}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 500,
                          fontSize: '0.84rem',
                          color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={doc.fileName}
                      >
                        {doc.fileName}
                      </div>

                      {doc.createdAt && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          {formatDate(doc.createdAt)}
                        </div>
                      )}

                      {docType && (
                        <span className="history-doc-pill">
                          {docType}
                        </span>
                      )}
                    </div>

                    {onDelete && doc._id && (
                      <button
                        type="button"
                        className="history-del-btn"
                        onClick={(e) => {
                          e.stopPropagation()
                          setConfirmDeleteId(prev => (prev === docId ? null : docId))
                        }}
                        title="Delete"
                        aria-label={`Delete ${doc.fileName}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>

                  {isConfirming && (
                    <div className="history-confirm-row" onClick={(e) => e.stopPropagation()}>
                      <span className="history-confirm-text">Delete document?</span>
                      <div className="history-confirm-actions">
                        <button
                          type="button"
                          className="history-confirm-btn danger"
                          onClick={() => {
                            setConfirmDeleteId(null)
                            onDelete(doc._id)
                          }}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="history-confirm-btn"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </motion.div>
              )
            })}
          </AnimatePresence>
        )}
      </div>
    </motion.div>
  )
}
