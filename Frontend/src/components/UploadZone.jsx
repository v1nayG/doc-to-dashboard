import { useState, useCallback } from 'react'
import { useDropzone } from 'react-dropzone'
import { motion as Motion } from 'framer-motion'
import { ThinkingOrb } from 'thinking-orbs'

const UploadSVG = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
)

export default function UploadZone({ onUpload, isLoading }) {
  const [dragActive, setDragActive] = useState(false)

  const onDrop = useCallback((acceptedFiles) => {
    if (acceptedFiles.length > 0) onUpload(acceptedFiles)
  }, [onUpload])

  const { getRootProps, getInputProps, open } = useDropzone({
    onDrop,
    onDragEnter: () => setDragActive(true),
    onDragLeave: () => setDragActive(false),
    onDropAccepted: () => setDragActive(false),
    accept: {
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
    },
    maxSize: 20 * 1024 * 1024,
    maxFiles: 5,
    noClick: true,
    disabled: isLoading,
  })

  return (
    <div className="upload-section">
      <Motion.div
        {...getRootProps()}
        className={`upload-zone ${dragActive ? 'dragging' : ''}`}
        transition={{ duration: 0.2 }}
      >
        <input {...getInputProps()} />

        <div className="upload-zone-top">
          <span className="upload-spec">Import source files</span>
          <span className="studio-card-count">Max 5 files · 20 MB each</span>
        </div>

        <div className="upload-drop-inner" onClick={open}>
          <div className="upload-icon-wrap">
            <UploadSVG />
          </div>

          <h3>{dragActive ? 'Release to start analysis' : 'Drop documents here to build'}</h3>
          <p>
            Select a single report or combine up to five files into one unified dashboard workspace.
          </p>

          <Motion.button
            type="button"
            className="upload-btn"
            onClick={(e) => {
              e.stopPropagation()
              open()
            }}
            whileTap={{ scale: 0.97 }}
            disabled={isLoading}
          >
            {isLoading ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <ThinkingOrb state="working" size={20} theme="auto" aria-label="Processing document" />
                Processing…
              </span>
            ) : 'Choose files'}
          </Motion.button>
        </div>

        <div className="upload-zone-foot">
          <div className="upload-formats">
            {['PDF', 'DOCX', 'PPTX', 'XLSX', 'XLS', 'CSV', 'TXT', 'JSON', 'PNG', 'JPG', 'WEBP'].map(type => (
              <span key={type} className="format-tag">{type}</span>
            ))}
          </div>
          <p className="upload-hint">Encrypted files prompt for password</p>
        </div>
      </Motion.div>
    </div>
  )
}
