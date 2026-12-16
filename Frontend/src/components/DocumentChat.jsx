import { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { ArrowLeft, Download, FileText, MessageSquare, Network, Pencil, Plus, Search, Send, Sparkles, Trash2 } from 'lucide-react'
import { ThinkingOrb } from 'thinking-orbs'
import ChartCard from './ChartCard'
import RelationshipGraph from './RelationshipGraph'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const STEP_LABELS = { plan: 'Planning', retrieve: 'Retrieving evidence', analyze: 'Computing facts', synthesize: 'Writing answer', verify: 'Verifying' }
const STEP_ORB_STATES = { plan: 'solving', retrieve: 'searching', analyze: 'weaving', synthesize: 'composing', verify: 'solving' }
const VERDICT_LABELS = { supported: 'Verified against documents', partially_supported: 'Partially verified', unsupported: 'Not supported by documents', unverified: 'Verification unavailable', skipped: 'Verification skipped' }

const authHeaders = () => {
  const token = localStorage.getItem('token')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

// Reads a server-sent event stream from fetch and dispatches each parsed event.
const consumeEventStream = async (response, onEvent) => {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let boundary = buffer.indexOf('\n\n')
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      const eventLine = frame.split('\n').find(line => line.startsWith('event:'))
      const dataLine = frame.split('\n').find(line => line.startsWith('data:'))
      if (eventLine && dataLine) onEvent(eventLine.slice(6).trim(), JSON.parse(dataLine.slice(5)))
      boundary = buffer.indexOf('\n\n')
    }
  }
}

const downloadBlob = (content, fileName, type) => {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

export default function DocumentChat({ documents = [], activeDocumentId, activeDocument = null, onSwitchToDashboard }) {
  const selectedIds = useMemo(() => (activeDocumentId ? [activeDocumentId] : []), [activeDocumentId])
  const resolvedDocument = useMemo(
    () => activeDocument || documents.find(doc => String(doc._id) === activeDocumentId) || null,
    [activeDocument, documents, activeDocumentId]
  )
  const documentTitle = resolvedDocument?.title || resolvedDocument?.dashboardData?.title || resolvedDocument?.fileName || 'Current Dashboard'
  const documentFileName = resolvedDocument?.fileName || ''
  const [conversations, setConversations] = useState([])
  const [conversationId, setConversationId] = useState('')
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [steps, setSteps] = useState([])
  const [error, setError] = useState('')
  const [panel, setPanel] = useState(null)
  const [panelLoading, setPanelLoading] = useState(false)
  const [graph, setGraph] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const messagesEndRef = useRef(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, sending, steps])

  const refreshConversations = () => axios.get(`${API_BASE}/chat`, { params: { limit: 30 } })
    .then(response => setConversations(response.data.data || []))
    .catch(() => setError('Conversation history is unavailable.'))

  useEffect(() => { refreshConversations() }, [])

  useEffect(() => {
    setConversationId('')
    setMessages([])
    setSteps([])
    setError('')
    setPanel(null)
    setGraph(null)
    setAnalysis(null)
    setSearchResults(null)
  }, [activeDocumentId])

  const scopedConversations = useMemo(() => (
    activeDocumentId
      ? conversations.filter(conversation => Array.isArray(conversation.documents) && conversation.documents.some(id => String(id) === activeDocumentId))
      : conversations
  ), [conversations, activeDocumentId])

  const startNewConversation = () => {
    setConversationId('')
    setMessages([])
    setError('')
    setSteps([])
  }

  const loadConversation = async id => {
    setConversationId(id)
    setError('')
    setSteps([])
    if (!id) { setMessages([]); return }
    try {
      const response = await axios.get(`${API_BASE}/chat/${id}`)
      setMessages(response.data.data.messages || [])
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not load this conversation.')
    }
  }

  const renameConversation = async () => {
    const current = conversations.find(conversation => conversation._id === conversationId)
    const title = window.prompt('Conversation name', current?.title || '')
    if (!title?.trim()) return
    try {
      await axios.patch(`${API_BASE}/chat/${conversationId}`, { title: title.trim() })
      refreshConversations()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not rename the conversation.')
    }
  }

  const deleteConversation = async () => {
    if (!window.confirm('Delete this conversation?')) return
    try {
      await axios.delete(`${API_BASE}/chat/${conversationId}`)
      startNewConversation()
      refreshConversations()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not delete the conversation.')
    }
  }

  const exportConversation = async () => {
    try {
      const response = await axios.get(`${API_BASE}/chat/${conversationId}/export`, { responseType: 'text' })
      downloadBlob(response.data, 'conversation.md', 'text/markdown')
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not export the conversation.')
    }
  }

  const sendMessage = async (event, overrideText = null) => {
    event?.preventDefault()
    const message = (overrideText !== null ? overrideText : input).trim()
    if (!message || sending) return
    if (!selectedIds.length) { setError('No active dashboard document is available for this conversation.'); return }

    setSending(true)
    setError('')
    setSteps([])
    if (overrideText === null) setInput('')
    setMessages(current => [...current, { role: 'user', content: message }])
    try {
      const response = await fetch(`${API_BASE}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ message, documentIds: selectedIds, conversationId: conversationId || undefined }),
      })
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || 'Could not get an answer. Please try again.')
      }
      let result = null
      let failure = null
      await consumeEventStream(response, (type, data) => {
        if (type === 'step') setSteps(current => [...current.filter(step => step.step !== data.step), data])
        if (type === 'result') result = data
        if (type === 'error') failure = data.error
      })
      if (failure || !result) throw new Error(failure || 'The answer stream ended unexpectedly.')
      setMessages(current => [...current, { role: 'assistant', ...result, content: result.answer }])
      setConversationId(String(result.conversationId))
      refreshConversations()
    } catch (requestError) {
      setError(requestError.message)
      if (overrideText === null) setInput(message)
      setMessages(current => current.slice(0, -1))
    } finally {
      setSending(false)
    }
  }

  const handleInputKeyDown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
      event.preventDefault()
      sendMessage(event)
    }
  }

  const openPanel = async name => {
    if (panel === name) { setPanel(null); return }
    setPanel(name)
    setError('')
    if (name === 'search') return
    if (!selectedIds.length) { setError('No active dashboard document is available.'); return }
    setPanelLoading(true)
    try {
      if (name === 'graph' && !graph) {
        const response = await axios.post(`${API_BASE}/insights/graph`, { documentIds: selectedIds }, { timeout: 120000 })
        setGraph(response.data)
      }
      if (name === 'insights' && !analysis) {
        const response = await axios.post(`${API_BASE}/insights/analysis`, { documentIds: selectedIds })
        setAnalysis(response.data)
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not load this view.')
    } finally {
      setPanelLoading(false)
    }
  }

  const runSearch = async event => {
    event.preventDefault()
    if (!searchQuery.trim() || searching) return
    setSearching(true)
    setError('')
    try {
      const response = await axios.get(`${API_BASE}/insights/search`, { params: { q: searchQuery.trim(), limit: 10 } })
      setSearchResults(response.data.results)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Search failed.')
    } finally {
      setSearching(false)
    }
  }

  return (
    <section className="document-chat" aria-labelledby="document-chat-title">
      <div className="document-chat-header">
        <div className="document-chat-title-row">
          {onSwitchToDashboard && (
            <button type="button" className="btn btn-ghost chat-back-btn" onClick={onSwitchToDashboard}>
              <ArrowLeft size={14} />
              Dashboard
            </button>
          )}
          <div className="chat-active-doc-bar" aria-label="Active dashboard document">
            <span className="ws-mono chat-kicker">Chat<i>/</i></span>
            <FileText size={13} />
            <strong className="chat-active-doc-name" id="document-chat-title">{documentTitle}</strong>
            {documentFileName && documentFileName !== documentTitle && (
              <span className="chat-active-doc-file">· {documentFileName}</span>
            )}
          </div>
        </div>
        <div className="document-chat-actions">
          <select className="input-field chat-conversation-select" value={conversationId} onChange={event => loadConversation(event.target.value)} aria-label="Saved conversations">
            <option value="">New conversation</option>
            {scopedConversations.map(conversation => <option key={conversation._id} value={conversation._id}>{conversation.title}</option>)}
          </select>
          <button type="button" className="btn btn-ghost chat-new-button" onClick={startNewConversation} title="Start a new conversation"><Plus size={15} /></button>
          {conversationId && (
            <>
              <button type="button" className="btn btn-ghost chat-new-button" onClick={renameConversation} title="Rename conversation"><Pencil size={14} /></button>
              <button type="button" className="btn btn-ghost chat-new-button" onClick={exportConversation} title="Export as Markdown"><Download size={14} /></button>
              <button type="button" className="btn btn-ghost chat-new-button" onClick={deleteConversation} title="Delete conversation"><Trash2 size={14} /></button>
            </>
          )}
        </div>
      </div>

      <div className="chat-subbar">
        <div className="chat-tools">
          <button type="button" className={`btn btn-ghost${panel === 'graph' ? ' active' : ''}`} onClick={() => openPanel('graph')}><Network size={14} /> Data map</button>
          <button type="button" className={`btn btn-ghost${panel === 'insights' ? ' active' : ''}`} onClick={() => openPanel('insights')}><Sparkles size={14} /> Insights</button>
          <button type="button" className={`btn btn-ghost${panel === 'search' ? ' active' : ''}`} onClick={() => openPanel('search')}><Search size={14} /> Search all files</button>
        </div>
        <span className="chat-subtitle ws-mono">Cited answers · computed metrics · charts</span>
      </div>

      {panel && (
        <div className="chat-panel">
          {panelLoading && (
            <div className="chat-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
              <ThinkingOrb
                state={panel === 'graph' ? 'weaving' : 'solving'}
                size={32}
                theme="auto"
                aria-label={panel === 'graph' ? 'Mapping relationships' : 'Analyzing insights'}
              />
              <span>{panel === 'graph' ? 'Mapping relationships…' : 'Analyzing insights…'}</span>
            </div>
          )}
          {panel === 'graph' && graph && <RelationshipGraph key={graph.durationMs + graph.nodes.length} graph={graph} />}
          {panel === 'insights' && analysis && (
            <div className="chat-insights">
              {analysis.comparison?.rows?.length > 0 && (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr><th>KPI</th>{analysis.comparison.documents.map(document => <th key={document.documentId}>{document.fileName}</th>)}<th>Change</th></tr></thead>
                    <tbody>
                      {analysis.comparison.rows.map(row => (
                        <tr key={row.label}><td>{row.label}</td>{row.values.map((value, index) => <td key={index}>{value?.raw ?? '—'}</td>)}<td>{row.deltaPercent === null ? '—' : `${row.deltaPercent > 0 ? '+' : ''}${row.deltaPercent.toFixed(1)}%`}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {analysis.insights.length ? (
                <ul className="chat-insight-list">
                  {analysis.insights.map((insight, index) => <li key={index}><span className={`chat-insight-kind ${insight.kind}`}>{insight.kind}</span>{insight.text} <span className="chat-muted">({insight.fileName})</span></li>)}
                </ul>
              ) : !panelLoading && <span className="chat-muted">No numeric tables were found to analyze.</span>}
            </div>
          )}
          {panel === 'search' && (
            <form className="chat-composer" onSubmit={runSearch}>
              <input className="input-field chat-input" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} placeholder="Search across all your documents…" aria-label="Search all documents" />
              <button className="btn btn-primary chat-send-button" type="submit" disabled={searching || !searchQuery.trim()}>
                {searching ? <ThinkingOrb state="searching" size={20} theme="auto" aria-label="Searching files" /> : <Search size={15} />}
                {searching ? 'Searching…' : 'Search'}
              </button>
            </form>
          )}
          {panel === 'search' && searchResults && (
            <ul className="chat-insight-list">
              {searchResults.length ? searchResults.map((result, index) => (
                <li key={index}><strong>{result.fileName}</strong> <span className="chat-muted">({result.locator})</span><br />{result.snippet}</li>
              )) : <li className="chat-muted">No matching passages.</li>}
            </ul>
          )}
        </div>
      )}

      <div className="chat-message-list" aria-live="polite">
        <div className="chat-thread-inner">
          {!messages.length && !sending && (
            <div className="chat-empty-state">
              <div className="thinking-orb-hero" style={{ width: 80, height: 80, marginBottom: 4 }}>
                <ThinkingOrb state="breathing" size={64} theme="auto" aria-hidden="true" style={{ transform: 'scale(1.15)' }} />
              </div>
              <h3 className="chat-empty-title">Ask anything about {documentTitle}</h3>
              <p className="chat-empty-sub">Get cited answers, computed metrics, or generate new charts from this dashboard.</p>
              <div className="chat-suggestions">
                {[
                  'Summarize the key metrics and takeaways',
                  'Highlight any notable trends or anomalies',
                  'Create a chart comparing the main values',
                ].map(prompt => (
                  <button
                    key={prompt}
                    type="button"
                    className="chat-suggestion-chip"
                    onClick={() => sendMessage(null, prompt)}
                    disabled={!activeDocumentId || sending}
                  >
                    <MessageSquare size={12} />
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message, index) => (
            <article className={`chat-message ${message.role}`} key={`${index}-${message.role}`}>
              <div className="chat-message-role">{message.role === 'assistant' ? 'DocDash' : 'You'}</div>
              <p>{message.content}</p>
              {message.verification?.verdict && message.verification.verdict !== 'skipped' && (
                <span className={`chat-verdict ${message.verification.verdict}`}>{VERDICT_LABELS[message.verification.verdict] || message.verification.verdict}</span>
              )}
              {message.citations?.length > 0 && (
                <div className="chat-citations">
                  {message.citations.map(citation => (
                    <span key={citation.id} className="chat-citation-chip" title={citation.snippet}>[{citation.id}] {citation.fileName} · {citation.locator}</span>
                  ))}
                </div>
              )}
              {!message.citations?.length && message.sources?.length > 0 && (
                <div className="chat-citations">Sources: {message.sources.map(source => source.fileName).join(', ')}</div>
              )}
              {message.charts?.map((chart, chartIndex) => <ChartCard key={chart.id || chartIndex} chart={chart} index={chartIndex} />)}
            </article>
          ))}
          {sending && (
            <article className="chat-message assistant" aria-live="polite">
              <div className="chat-message-role" style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 6 }}>
                <div className="thinking-orb-hero" style={{ width: 84, height: 84, flexShrink: 0 }}>
                  <ThinkingOrb
                    state={STEP_ORB_STATES[steps.find(s => s.status !== 'completed')?.step] || 'working'}
                    size={64}
                    theme="auto"
                    aria-label="DocDash is thinking"
                    style={{ transform: 'scale(1.25)' }}
                  />
                </div>
                <span>DocDash</span>
              </div>
              {steps.length > 0 && (
                <div className="chat-steps" aria-label="Agent progress" style={{ marginTop: 8 }}>
                  {steps.map(step => (
                    <span key={step.step} className={`chat-step ${step.status}`}>{STEP_LABELS[step.step] || step.step}{step.detail && step.status === 'completed' ? ` · ${step.detail}` : ''}</span>
                  ))}
                </div>
              )}
            </article>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {error && <div className="error-banner chat-error" role="alert">{error}</div>}
      <form className="chat-composer-wrap" onSubmit={sendMessage}>
        <div className="chat-composer-box">
          <textarea
            className="chat-textarea"
            value={input}
            onChange={event => setInput(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Ask a question or request a chart from this dashboard…"
            maxLength={4000}
            rows={2}
            autoFocus
            aria-label="Message about this dashboard"
            disabled={sending || !activeDocumentId}
          />
          <div className="chat-composer-footer">
            <span className="chat-composer-hint">Press Enter to send · Shift+Enter for new line</span>
            <button className="btn btn-primary chat-send-button" type="submit" disabled={sending || !input.trim() || !activeDocumentId}>
              {sending ? <ThinkingOrb state="working" size={20} theme="auto" aria-label="Working" /> : <Send size={14} />}
              {sending ? 'Working…' : 'Send'}
            </button>
          </div>
        </div>
      </form>
    </section>
  )
}
