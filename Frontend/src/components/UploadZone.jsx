import { useState, useCallback } from 'react'
import { useDropzone } from 'react-dropzone'
import { ThinkingOrb } from 'thinking-orbs'

const ACCEPT = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
  'text/csv': ['.csv'],
  'text/plain': ['.txt'],
  'application/json': ['.json'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-excel': ['.xls'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
}

const FORMAT_CHIPS = ['PDF', 'DOCX', 'PPTX', 'XLSX', 'XLS', 'CSV', 'TXT', 'JSON', 'PNG', 'JPG', 'WEBP']

const MAX_FILES = 5
const MAX_SIZE_MB = 20

const rejectionMessage = (error) => {
  if (error.code === 'file-invalid-type') return 'This file type is not supported.'
  if (error.code === 'file-too-large') return `File exceeds the ${MAX_SIZE_MB} MB limit.`
  if (error.code === 'too-many-files') return `Choose no more than ${MAX_FILES} files.`
  return error.message
}

const UploadGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 16V4" />
    <path d="m7 9 5-5 5 5" />
    <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </svg>
)

export default function UploadZone({ onUpload, isLoading }) {
  const [dragActive, setDragActive] = useState(false)

  const onDrop = useCallback((acceptedFiles) => {
    if (acceptedFiles.length > 0) onUpload(acceptedFiles)
  }, [onUpload])

  const { getRootProps, getInputProps, open, fileRejections } = useDropzone({
    onDrop,
    onDragEnter: () => setDragActive(true),
    onDragLeave: () => setDragActive(false),
    onDropAccepted: () => setDragActive(false),
    onDropRejected: () => setDragActive(false),
    accept: ACCEPT,
    maxSize: MAX_SIZE_MB * 1024 * 1024,
    maxFiles: MAX_FILES,
    noClick: true,
    disabled: isLoading,
  })

  const stateClass = [
    'ws-drop',
    dragActive ? 'is-dragging' : '',
    isLoading ? 'is-busy' : '',
  ].join(' ').trim()

  return (
    <div {...getRootProps({ role: 'region', 'aria-label': 'Document upload area' })} className={stateClass}>
      <input {...getInputProps()} />

      <div className="ws-drop-head">
        <span className="ws-mono">01<i>/</i>Source</span>
        <span className="ws-mono ws-dim">{dragActive ? 'Release to upload' : 'Drag & drop'}</span>
      </div>

      <div className="ws-drop-target">
        <span className="ws-corner tl" aria-hidden="true" />
        <span className="ws-corner tr" aria-hidden="true" />
        <span className="ws-corner bl" aria-hidden="true" />
        <span className="ws-corner br" aria-hidden="true" />

        <div className="ws-drop-glyph">
          <UploadGlyph />
        </div>

        <h2 className="ws-drop-title">{dragActive ? 'Release to upload' : 'Drop files here'}</h2>
        <p className="ws-drop-sub">
          PDF, Word, PowerPoint, Excel, CSV, JSON, text or images. Combine several and they merge into one dashboard.
        </p>

        <button type="button" className="ws-btn ws-btn-accent" onClick={open} disabled={isLoading}>
          {isLoading ? (
            <>
              <ThinkingOrb state="working" size={18} theme="auto" aria-label="Processing document" />
              Processing…
            </>
          ) : 'Browse files'}
        </button>
        <span className="ws-drop-or">or drop them anywhere in this panel</span>
      </div>

      <div className="ws-drop-foot">
        <ul className="ws-chips" aria-label="Supported formats">
          {FORMAT_CHIPS.map(chip => <li key={chip}>{chip}</li>)}
        </ul>
        <span className="ws-mono ws-dim">Max {MAX_FILES} files · {MAX_SIZE_MB} MB each</span>
      </div>

      {fileRejections.length > 0 && (
        <div className="ws-drop-errors" role="alert">
          {fileRejections.map(({ file, errors }) => (
            <p key={`${file.name}-${file.lastModified}`}>
              <strong>{file.name}:</strong> {errors.map(rejectionMessage).join(' ')}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
