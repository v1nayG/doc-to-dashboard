import { useState, useEffect, useContext, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  User, LogOut, ChevronDown, Sun, Moon, ArrowUpRight,
  BarChart2, FileText, MessageSquareQuote, PanelLeft, Table2, TrendingUp
} from 'lucide-react'
import axios from 'axios'
import UploadZone from './components/UploadZone'
import Dashboard from './components/Dashboard'
import DocumentChat from './components/DocumentChat'
import { ThinkingOrb } from 'thinking-orbs'
import Loader, { AuthBootLoader, DashboardSkeleton, TopProgressBar } from './components/Loader'
import Sidebar from './components/Sidebar'
import AuthPage from './pages/AuthPage'
import LandingPage from './pages/LandingPage'
import UserProfile from './pages/UserProfile'
import ChartGallery from './pages/ChartGallery'
import AuthContext from './context/AuthContext'
import './index.css'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'

const LogoIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="1" y="9" width="3" height="6" rx="1" fill="white" />
    <rect x="6" y="5" width="3" height="10" rx="1" fill="white" opacity="0.7" />
    <rect x="11" y="1" width="3" height="14" rx="1" fill="white" opacity="0.5" />
  </svg>
)

// Page enum
const PAGE = {
  LANDING: 'landing',
  AUTH: 'auth',
  APP: 'app',
  PROFILE: 'profile',
}

export default function App() {
  const { user, loading: authLoading, error: authError, logout } = useContext(AuthContext)
  const [dashboardData, setDashboardData] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [loadingMode, setLoadingMode] = useState('upload')
  const [loadingFileName, setLoadingFileName] = useState('')
  const [routeLoading, setRouteLoading] = useState(false)
  const routeTimerRef = useRef(null)
  const [error, setError] = useState(null)
  const [history, setHistory] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [page, setPage] = useState(() => {
    if (window.location.pathname === '/gallery') return 'gallery';
    return PAGE.LANDING;
  })
  const [workspaceView, setWorkspaceView] = useState('dashboard')
  const [isSidebarOpen, setIsSidebarOpen] = useState(true)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuRef = useRef(null)

  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark')
  
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  const [passwordPromptOpen, setPasswordPromptOpen] = useState(false)
  const [passwordFile, setPasswordFile] = useState(null)
  const [passwordInput, setPasswordInput] = useState('')
  const [passwordError, setPasswordError] = useState(null)

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Navigate with browser history support
  const navigate = (nextPage) => {
    // always unlock scroll when leaving auth page
    document.body.style.overflow = ''
    window.scrollTo(0, 0)
    if (routeTimerRef.current) clearTimeout(routeTimerRef.current)
    setRouteLoading(true)
    window.history.pushState({ page: nextPage }, '', window.location.pathname)
    setPage(nextPage)
    routeTimerRef.current = setTimeout(() => setRouteLoading(false), 450)
  }

  // Handle browser back/forward buttons
  useEffect(() => {
    // Seed the initial history state while preserving query params (e.g. ?oauth_code=)
    window.history.replaceState({ page: PAGE.LANDING }, '', window.location.pathname + window.location.search)

    const onPop = (e) => {
      const target = e.state?.page || PAGE.LANDING
      document.body.style.overflow = ''
      window.scrollTo(0, 0)
      setPage(target)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Once auth resolves: if user is logged in, go straight to app; if OAuth returned an error, open AuthPage to show it
  useEffect(() => {
    if (!authLoading && user && page !== 'gallery' && page !== PAGE.PROFILE) {
      navigate(PAGE.APP)
    } else if (!authLoading && !user && authError && page === PAGE.LANDING) {
      navigate(PAGE.AUTH)
    }
  }, [authLoading, user, authError])

  useEffect(() => {
    if (user) fetchHistory()
  }, [user])

  const fetchHistory = async () => {
    try {
      const res = await axios.get(`${API_BASE}/history`)
      if (res.data.data) setHistory(res.data.data)
    } catch (_) {}
  }

  const handleUpload = async (inputFiles, password = '') => {
    const files = (Array.isArray(inputFiles) ? inputFiles : [inputFiles]).filter(Boolean)
    if (!files.length) return
    const isBatch = files.length > 1
    setLoadingMode('upload')
    setLoadingFileName(isBatch ? `${files.length} documents` : files[0].name)
    setIsLoading(true)
    setError(null)
    setDashboardData(null)

    const formData = new FormData()
    files.forEach(file => formData.append(isBatch ? 'documents' : 'document', file))
    if (password) {
      formData.append('password', password)
    }

    try {
      const res = await axios.post(`${API_BASE}/upload${isBatch ? '/batch' : ''}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: isBatch ? 600000 : 240000,
      })
      if (res.data.success) {
        const uploadedDocuments = isBatch ? res.data.documents : [res.data.data]
        const d = uploadedDocuments[0]
        const docId = d._id ? d._id.toString() : null;
        setDashboardData(d)
        setActiveId(docId)
        setWorkspaceView('dashboard')
        if (isBatch) {
          const addedHistory = uploadedDocuments.filter(document => document._id).map(document => ({
            _id: document._id,
            fileName: document.fileName,
            fileType: document.fileName?.split('.').pop()?.toLowerCase(),
            dashboardData: {
              title: document.title,
              document_type: document.document_type,
              summary: document.summary,
            },
          }))
          setHistory(previous => [...addedHistory, ...previous.filter(item => !addedHistory.some(added => added._id === item._id))])
          if (res.data.errors?.length) {
            setError(res.data.errors.map(item => `${item.fileName}: ${item.error}`).join(' '))
          }
        }
        fetchHistory()
        
        // Reset password prompt state
        setPasswordPromptOpen(false)
        setPasswordFile(null)
        setPasswordInput('')
        setPasswordError(null)
        setIsLoading(false)
      }
    } catch (err) {
      setIsLoading(false)
      if (err.response?.status === 401 && err.response?.data?.requiresPassword) {
        setPasswordPromptOpen(true)
        setPasswordFile(files[0])
        setPasswordError(password ? 'Incorrect password. Please try again.' : null)
      } else {
        const msg = err.response?.data?.error || err.message || 'Upload failed. Please try again.'
        setError(msg)
        setPasswordPromptOpen(false)
        setPasswordFile(null)
      }
    }
  }

  const handlePasswordSubmit = (e) => {
    e.preventDefault()
    if (passwordFile && passwordInput) {
      handleUpload(passwordFile, passwordInput)
    }
  }

  const handleCancelPassword = () => {
    setPasswordPromptOpen(false)
    setPasswordFile(null)
    setPasswordInput('')
    setPasswordError(null)
  }

  const handleSelectHistory = async (doc) => {
    const docId = doc._id ? doc._id.toString() : null;
    setActiveId(docId)
    setWorkspaceView('dashboard')
    console.log('[history] activeId set to:', docId);
    setLoadingMode('history')
    setIsLoading(true)
    setError(null)
    try {
      const res = await axios.get(`${API_BASE}/history/${docId}`)
      setDashboardData(res.data.data)
    } catch (err) {
      console.error(err)
      setError("Failed to load full document data.")
    } finally {
      setIsLoading(false)
    }
  }

  const handleDelete = async (id) => {
    try {
      await axios.delete(`${API_BASE}/history/${id}`)
      setHistory(prev => prev.filter(d => d._id !== id))
      if (activeId === id) { setDashboardData(null); setActiveId(null) }
    } catch (_) {}
  }

  const handleUpdateDocument = async (newData) => {
    // Read _id directly from the data — most reliable source
    const idToUse = newData._id
      ? newData._id.toString()
      : activeId
        ? activeId.toString()
        : null;

    if (!idToUse) {
      alert('SAVE FAILED: Could not find document ID. Please reload the document from the sidebar and try again.');
      return;
    }

    try {
      const res = await axios.put(`${API_BASE}/history/${idToUse}`, { dashboardData: newData });
      if (res.data.success) {
        setDashboardData(newData);
        setActiveId(idToUse);
        alert('✅ Saved to database! Refresh the page to verify.');
      } else {
        alert('SAVE FAILED: ' + JSON.stringify(res.data));
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      alert('SAVE ERROR: ' + msg);
      console.error(err);
    }
  }

  const handleReset = () => {
    setDashboardData(null)
    setWorkspaceView('dashboard')
    setError(null)
    setActiveId(null)
  }

  const handleLogout = () => {
    logout()
    setDashboardData(null)
    setWorkspaceView('dashboard')
    setHistory([])
    setActiveId(null)
    navigate(PAGE.LANDING)
  }

  // Auth loading state
  if (authLoading) {
    return <AuthBootLoader />
  }

  // ── User Profile Page ───────────────────────
  if (page === PAGE.PROFILE && user) {
    return (
      <>
        <TopProgressBar active={routeLoading} />
        <UserProfile user={user} onBack={() => navigate(PAGE.APP)} />
      </>
    )
  }

  // ── Landing Page ────────────────────────────
  if (page === PAGE.LANDING) {
    return (
      <>
        <TopProgressBar active={routeLoading} />
        <LandingPage
          onGetStarted={() => {
            if (user) {
              navigate(PAGE.APP)
            } else {
              navigate(PAGE.AUTH)
            }
          }}
        />
      </>
    )
  }

  // ── Chart Gallery ─────────────────────────────
  if (page === 'gallery') {
    return (
      <>
        <TopProgressBar active={routeLoading} />
        <ChartGallery onBack={() => navigate(PAGE.APP)} />
      </>
    )
  }

  // ── Auth Page ───────────────────────────────
  if (page === PAGE.AUTH || (!user && page !== PAGE.LANDING)) {
    return (
      <>
        <TopProgressBar active={routeLoading} />
        <AuthPage
          onSuccess={() => navigate(PAGE.APP)}
          onBack={() => navigate(PAGE.LANDING)}
        />
      </>
    )
  }

  // ── Main App ────────────────────────────────
  return (
    <div className="app">
      <TopProgressBar active={routeLoading} />
      {/* Navbar */}
      <nav className="navbar">
        <div className="navbar-logo">
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)} 
            className="btn btn-ghost nav-icon-btn" 
            style={{ marginRight: '4px' }}
            title="Toggle Sidebar"
            aria-label="Toggle Sidebar"
          >
            <PanelLeft size={16} />
          </button>
          <span
            onClick={() => navigate(PAGE.LANDING)}
            style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', userSelect: 'none', flexShrink: 0 }}
            title="Go to Home"
          >
            <img src="/logo.png" alt="DocDash" style={{ width: 24, height: 24, borderRadius: 6, objectFit: 'cover' }} />
            DocDash
          </span>
          <span className="nav-crumb-sep">/</span>
          <span className="nav-crumb-label" title={dashboardData?.title || 'New analysis'}>
            {dashboardData
              ? (workspaceView === 'chat'
                  ? `${dashboardData.title || dashboardData.fileName || 'Dashboard'} · Chat`
                  : (dashboardData.title || dashboardData.fileName || 'Dashboard'))
              : 'New analysis'}
          </span>
        </div>
        <div className="navbar-right">
          <button
            type="button"
            className="btn btn-ghost nav-gallery-btn"
            onClick={() => navigate('gallery')}
          >
            <BarChart2 size={14} />
            Gallery
          </button>
          
          <button 
            className="btn btn-ghost nav-icon-btn" 
            onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
            title="Toggle Theme"
            aria-label="Toggle Theme"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <div className="dropdown-container" ref={userMenuRef}>
            <button 
              className="btn btn-ghost nav-user-pill" 
              onClick={() => setUserMenuOpen(!userMenuOpen)}
            >
              <div className="nav-avatar">
                {(user?.username || user?.email || 'U')[0].toUpperCase()}
              </div>
              <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                {user?.username || user?.email?.split('@')[0] || 'User'}
              </span>
              <ChevronDown size={14} style={{ opacity: 0.55, transform: userMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
            </button>

            <AnimatePresence>
              {userMenuOpen && (
                <motion.div 
                  className="dropdown-menu"
                  initial={{ opacity: 0, y: -5, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -5, scale: 0.95 }}
                  transition={{ duration: 0.15 }}
                  style={{ minWidth: 200, padding: '8px' }}
                >
                  <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', marginBottom: '4px' }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>{user?.username || 'User Account'}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.email}</div>
                  </div>
                  
                  <button className="dropdown-item" onClick={() => { setUserMenuOpen(false); navigate(PAGE.PROFILE); }}>
                    <User size={14} />
                    Profile Settings
                  </button>

                  <button className="dropdown-item" onClick={() => { setUserMenuOpen(false); navigate('gallery'); }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>
                    Chart Gallery
                  </button>
                  
                  <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                  
                  <button className="dropdown-item" onClick={handleLogout} style={{ color: 'var(--red)' }}>
                    <LogOut size={14} />
                    Sign Out
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </nav>

      <div className="app-layout">
        <AnimatePresence initial={false}>
          {isSidebarOpen && (
            <Sidebar
              history={history}
              activeId={activeId}
              onSelect={handleSelectHistory}
              onDelete={handleDelete}
              onNew={handleReset}
            />
          )}
        </AnimatePresence>

        <div className="content-area">
          <AnimatePresence>
            {isLoading && loadingMode === 'upload' && !passwordPromptOpen && (
              <Loader fileName={loadingFileName} />
            )}
          </AnimatePresence>

          {/* Password Prompt Modal */}
          <AnimatePresence>
            {passwordPromptOpen && (
              <div className="loader-overlay" style={{ zIndex: 300 }}>
                <motion.div
                  className="loader-card"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }}
                  style={{ width: '360px', padding: '2rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1.25rem', color: 'var(--accent)' }}>
                    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                      <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                    </svg>
                  </div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                    Password Protected PDF
                  </h3>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
                    Enter the password to decrypt <strong>{passwordFile?.name}</strong>.
                  </p>

                  {passwordError && (
                    <div className="error-banner" style={{ fontSize: '0.78rem', padding: '8px 12px', marginBottom: '1rem', justifyContent: 'center' }}>
                      {passwordError}
                    </div>
                  )}

                  {isLoading ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '1.5rem 0', gap: '16px' }}>
                      <div className="thinking-orb-hero" style={{ width: 88, height: 88 }}>
                        <ThinkingOrb
                          state="solving"
                          size={64}
                          theme="auto"
                          aria-label="Decrypting and analyzing file"
                          style={{ transform: 'scale(1.25)' }}
                        />
                      </div>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Decrypting and analyzing file…</p>
                    </div>
                  ) : (
                    <form onSubmit={handlePasswordSubmit}>
                      <div className="input-group" style={{ marginBottom: '1.25rem', textAlign: 'left' }}>
                        <input
                          type="password"
                          className="input-field"
                          placeholder="Enter password..."
                          value={passwordInput}
                          onChange={(e) => setPasswordInput(e.target.value)}
                          required
                          autoFocus
                        />
                      </div>

                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ flex: 1 }}
                          onClick={handleCancelPassword}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn btn-primary"
                          style={{ flex: 1 }}
                        >
                          Decrypt & Upload
                        </button>
                      </div>
                    </form>
                  )}
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {isLoading && loadingMode === 'history' ? (
            <DashboardSkeleton />
          ) : !dashboardData ? (
            <div className="studio-shell">
              <div className="studio-header">
                <div>
                  <div className="studio-eyebrow">Workspace · New Analysis</div>
                  <h1 className="studio-title">Create a dashboard</h1>
                  <p className="studio-sub">
                    Upload reports, spreadsheets, or structured data to generate KPIs, switchable charts, tables, and cited answers.
                  </p>
                </div>
                <div className="studio-header-meta">
                  <span className="studio-meta-pill">
                    <FileText size={13} />
                    {history.length} saved {history.length === 1 ? 'dashboard' : 'dashboards'}
                  </span>
                </div>
              </div>

              {error && (
                <div className="error-banner" role="alert">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5"/>
                    <path d="M8 5v4M8 11v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                  {error}
                </div>
              )}

              <div className="studio-grid">
                <UploadZone onUpload={handleUpload} isLoading={isLoading} />

                <div className="studio-rail">
                  {history.length > 0 && (
                    <div className="studio-card">
                      <div className="studio-card-head">
                        <span className="studio-card-title">Recent dashboards</span>
                        <span className="studio-card-count">
                          {Math.min(3, history.length)} of {history.length}
                        </span>
                      </div>
                      <div className="recent-doc-list">
                        {history.slice(0, 3).map((doc, idx) => (
                          <button
                            key={doc._id || idx}
                            type="button"
                            className="recent-doc-row"
                            onClick={() => handleSelectHistory(doc)}
                          >
                            <span className="history-ext-badge" style={{ marginTop: 0 }}>
                              {(doc.fileName?.split('.').pop() || 'DOC').toUpperCase()}
                            </span>
                            <div className="recent-doc-info">
                              <div className="recent-doc-name">
                                {doc.dashboardData?.title || doc.fileName}
                              </div>
                              <div className="recent-doc-sub">
                                <span>{doc.fileName}</span>
                                {doc.dashboardData?.document_type && (
                                  <>
                                    <span>·</span>
                                    <span>{doc.dashboardData.document_type}</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <ArrowUpRight size={15} className="recent-doc-arrow" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="studio-card">
                    <div className="studio-card-head">
                      <span className="studio-card-title">Output modules</span>
                      <span className="studio-card-count">Auto-built</span>
                    </div>
                    <div className="blueprint-grid">
                      <div className="blueprint-item">
                        <TrendingUp size={15} className="blueprint-icon" />
                        <div className="blueprint-title">Key Metrics</div>
                        <div className="blueprint-desc">Extracted headline KPIs with trend direction.</div>
                      </div>
                      <div className="blueprint-item">
                        <BarChart2 size={15} className="blueprint-icon" />
                        <div className="blueprint-title">Charts & Switcher</div>
                        <div className="blueprint-desc">Bar, line, area, and pie views from data.</div>
                      </div>
                      <div className="blueprint-item">
                        <Table2 size={15} className="blueprint-icon" />
                        <div className="blueprint-title">Structured Tables</div>
                        <div className="blueprint-desc">Editable tables ready for CSV, JSON & PDF.</div>
                      </div>
                      <div className="blueprint-item">
                        <MessageSquareQuote size={15} className="blueprint-icon" />
                        <div className="blueprint-title">Document Chat</div>
                        <div className="blueprint-desc">Cited Q&A and comparisons across files.</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              {error && <div className="error-banner" role="alert">{error}</div>}
              {workspaceView === 'chat' ? (
                <DocumentChat
                  documents={history}
                  activeDocumentId={dashboardData._id ? String(dashboardData._id) : ''}
                  activeDocument={dashboardData}
                  onSwitchToDashboard={() => setWorkspaceView('dashboard')}
                />
              ) : (
                <Dashboard
                  data={dashboardData}
                  documents={history}
                  onReset={handleReset}
                  onUpdateDocument={handleUpdateDocument}
                  onSwitchToChat={() => setWorkspaceView('chat')}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
