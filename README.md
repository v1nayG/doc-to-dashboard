# DocDash AI

> **An AI-powered analytics workspace that turns business documents into interactive dashboards, persistent vector-indexed knowledge bases, relationship graphs, and grounded multi-document conversations.**

[![Node.js](https://img.shields.io/badge/Node.js-Express%205-green)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-19%20%2B%20Vite-blue)](https://vitejs.dev)
[![Vector DB](https://img.shields.io/badge/Vector%20DB-Vectra%20%7C%20Qdrant%20%7C%20Atlas-purple)](https://github.com/Stevenic/vectra)
[![AI Providers](https://img.shields.io/badge/AI-Multi--Provider%20Fallback-orange)](https://openrouter.ai/)
[![MongoDB](https://img.shields.io/badge/DB-MongoDB%20%2B%20Mongoose-green)](https://mongodb.com)

🔗 **Live Demo:** [doc-to-dashboard.vercel.app](https://doc-to-dashboard.vercel.app)

---

## 🎯 The Problem Solved

Businesses spend hours manually parsing PDFs, invoices, bank statements, and spreadsheets to build reports and answer ad-hoc questions. **DocDash AI** automates the entire pipeline: upload up to five documents at once, extract dashboards in parallel with multi-provider AI failover, persist semantic vectors for cross-document RAG chat, compute deterministic math/anomalies, and export executive reports.

## ✨ Core Features

- **📄 Multi-Document Ingestion** — Upload up to 5 PDF, Excel (`.xlsx`/`.xls`), CSV, TXT, or JSON files per batch (20 MB per file), including password-protected PDF decryption and synchronous, batch, or async queued processing.
- **🤖 Multi-Model & Multi-Provider Fallback** — Cascades across active OpenRouter free models (including `openrouter/free` auto-routing) and falls back across Groq, Google Gemini, and OpenAI providers with per-request timeouts and retries.
- **⚡ Parallel Section Extraction & Merging** — Documents over 8,000 characters split into concurrent sections, filter dense data via TF-IDF RAG (`ragService.js`), and merge KPIs, charts, and tables via `chunkMerger.js`.
- **🧠 Persistent Hybrid Vector DB (`vectorStore.js`)** — Locator-aware chunks (preserving PDF `page` and Excel `sheet` markers) and auto-detected embeddings are persisted in a local **Vectra** disk index (`backend/.vectordb`) backed by a dedicated **MongoDB `VectorChunk`** collection (with automatic cold-start hydration), plus optional **Qdrant** or **MongoDB Atlas `$vectorSearch`** support.
- **💬 Grounded Multi-Document Chat (SSE)** — Ask follow-up questions across up to 5 saved documents using a 4-stage **Agentic Pipeline** (`plan` → `retrieve ‖ analyze` → `synthesize` → `verify`) with live step streaming, `[C#]` / `[A#]` citations, and inline generated charts.
- **📈 Deterministic Stats & Comparison Engine** — Pure-JS math engine computes column summaries, linear trends, Iglewicz–Hoaglin robust z-score anomalies, Pearson correlations, and cross-document KPI deltas before the LLM writes explanations.
- **🕸️ Cross-Document Knowledge Graph** — Extracts entities and relationships (cached 7 days per document in MongoDB) and renders an interactive force-directed Data Map highlighting shared entities across files.
- **📊 Dashboards & Chart Gallery** — Interactive Recharts dashboards (Bar, Line, Pie, Area, KPI cards) plus an Apache ECharts gallery (`/gallery`) showcasing 26+ advanced charts and connected decomposition trees.
- **📝 Tabbed Data Editor & Full Exports** — Edit extracted KPIs, chart data, tables, or raw JSON in-place and export reports as **PDF**, **PNG** (`dom-to-image-more` + `jsPDF`), **CSV**, or **JSON**.
- **🔐 Security & Metering** — Strict JWT auth (`protect`), Helmet HTTP security headers, `2mb` JSON body caps, tiered rate limiters, `X-Request-Id` structured logging, and per-user token usage tracking with optional daily budgets.

---

## 🛠️ System Architecture & Tech Stack

### 🌐 System Architecture Diagram

```mermaid
flowchart TD
    User(["User Browser"]) -->|HTTPS| FE["React 19 SPA (Vite + Recharts + ECharts)"]
    FE -->|"REST + SSE (/api/*)"| Sec["Security Stack (Helmet + CORS + RequestContext + Rate Limiter)"]

    Sec -->|"/api/auth"| AuthCtrl["Auth Controller (JWT + bcrypt)"]
    Sec -->|"JWT protect -> /api/upload"| UploadCtrl["Upload Controller + In-Process Job Queue"]
    Sec -->|"JWT protect -> /api/history"| HistoryCtrl["History Controller"]
    Sec -->|"JWT protect -> /api/chat"| ChatCtrl["Chat Controller (SSE + History)"]
    Sec -->|"JWT protect -> /api/insights"| InsightsCtrl["Insights Controller (Graph, Stats, Search, Usage)"]

    UploadCtrl -->|"Extract text + page/sheet markers"| OCR["OCR & File Parsers (pdfjs-dist, xlsx, csvtojson)"]
    OCR -->|"Small or Parallel Sections"| AISvc["AI Service (ragService + chunkMerger)"]
    AISvc -->|"Cascade + Retries"| AIRouter["AI Provider Router (OpenRouter Pool -> Groq -> Gemini -> OpenAI)"]

    OCR -->|"chunker.js"| Embed["Auto Embeddings (Gemini / OpenAI / OpenRouter)"]
    Embed -->|"Upsert Chunks + Vectors"| VStore["Vector Store Router"]
    VStore -->|"Default Disk ANN"| Vectra[("Vectra LocalIndex")]
    VStore -->|"Dedicated Collection + Hydration"| VecCol[("MongoDB VectorChunk")]
    VStore -->|"Optional Remote / Cloud"| Qdrant[("Qdrant or Atlas Vector Search")]

    ChatCtrl -->|"plan -> retrieve & analyze -> synthesize -> verify"| Agents["Agent Orchestrator"]
    Agents -->|"Hybrid BM25 + Cosine"| Retrieval["Hybrid Retrieval (retrieval.js)"]
    Retrieval --> VStore
    Retrieval --> VecCol
    Agents -->|"Deterministic Stats & Anomalies"| Stats["Analysis Engine (analysisEngine.js)"]
    Agents -->|"Structured Prompts"| AIRouter

    InsightsCtrl -->|"Entity Extraction + Merge"| KG["Knowledge Graph Builder"]
    KG --> AIRouter
    InsightsCtrl --> Stats
    InsightsCtrl --> Retrieval

    AuthCtrl --> Mongo[("MongoDB (Users, Documents, Conversations, Usage)")]
    UploadCtrl --> Mongo
    HistoryCtrl --> Mongo
    HistoryCtrl -->|"Purge Deleted Vectors"| VStore
    ChatCtrl --> Mongo
    InsightsCtrl --> Mongo
```

### 💻 Technology Stack

| Layer | Technology | Role |
|-------|------------|------|
| **Frontend SPA** | React 19, Vite, Framer Motion, Lucide React | Light/dark glassmorphic UI, route navigation (`/`, `/gallery`), and SVG workflows. |
| **Data Visualization** | Recharts, Apache ECharts (`echarts-for-react`) | Dynamic dashboard charts plus interactive gallery with 26+ charts and decomposition trees. |
| **Export Engines** | `dom-to-image-more`, `jsPDF` | Exports dashboards to PDF reports, PNG images, CSV tables, and JSON (plus MD/JSON chat exports). |
| **Backend Gateway** | Node.js 18+, Express 5, `helmet`, `cors` | Security headers, strict `2mb` JSON body caps, `/health` & `/ready` probes, and `X-Request-Id` tracing. |
| **Auth & Rate Limiting** | JWT (`jsonwebtoken`), `bcryptjs`, `express-rate-limit` | Strict JWT verification and tiered limits (Upload: 5/min, Chat/Graph: 20/min, Auth & General: 100/15m). |
| **AI Provider Router** | Native `fetch` OpenAI-compatible router | OpenRouter multi-model pool (`llama-3.3-70b-instruct:free`, `gemini-2.0-flash-exp:free`, `qwen-2.5-72b-instruct:free`, `openrouter/free`, `llama-3.1-8b-instruct:free`) + Groq, Gemini, OpenAI failover. |
| **Vector DB & Retrieval** | `vectra`, MongoDB `VectorChunk`, Qdrant / Atlas `$vectorSearch` | Persistent vector storage blended 50/50 with BM25 lexical scoring and per-document fairness caps. |
| **Data Parsers** | `pdfjs-dist`, `xlsx`, `csvtojson`, Multer | Local parsing for text PDFs (with password decryption), Excel sheets, CSV, TXT, and JSON. |
| **Database** | MongoDB, Mongoose 9 | Stores `User`, `Document`, `VectorChunk`, `Conversation`, and `Usage` collections. |

---

## 🚀 Getting Started

### Prerequisites
- Node.js 18+ (Node 22+ recommended for Vectra)
- MongoDB URI (local or MongoDB Atlas)
- A `JWT_SECRET` and at least one AI provider API key (`OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, or `OPENAI_API_KEY`)

### 1. Backend Setup
```bash
cd backend
npm install
# Copy .env.example to .env and configure MONGODB_URI, JWT_SECRET, and AI keys
npm start
```

### 2. Frontend Setup
```bash
cd Frontend
npm install
npm run dev
```

Open **http://localhost:5173**

### 3. Run Tests & Production Build
```bash
# Backend unit test suite (Node built-in test runner)
cd backend && npm test

# Frontend Vite production build
cd Frontend && npm run build
```

---

## 📁 Project Structure

```text
doc-to-dashboard/
├── backend/
│   ├── server.js                        # Express 5 entry, Helmet/CORS/rate-limits, probes
│   ├── .env.example                     # Configuration template (AI, Vector DB, budgets)
│   ├── routes/
│   │   ├── auth.js                      # Register, login, /me
│   │   ├── upload.js                    # Single, batch, and async queued uploads
│   │   ├── history.js                   # Dashboard CRUD
│   │   ├── chat.js                      # Conversations, JSON/SSE agent chat, MD/JSON export
│   │   └── insights.js                  # Knowledge graph, deterministic analysis, search, usage
│   ├── controllers/
│   │   ├── authController.js
│   │   ├── uploadController.js          # Extraction, parallel AI, chunking & Vector DB upsert
│   │   ├── historyController.js         # History CRUD + vector cleanup on delete
│   │   ├── chatController.js            # Multi-doc chat orchestration & SSE streaming
│   │   └── insightsController.js        # Graph caching, stats, search, token summary
│   ├── middleware/
│   │   ├── authMiddleware.js            # Strict JWT verification & DB guard
│   │   ├── rateLimiter.js               # authLimiter, uploadLimiter, chatLimiter, generalLimiter
│   │   └── requestContext.js            # Correlation IDs & redacted request logs
│   ├── models/
│   │   ├── User.js
│   │   ├── Document.js                  # Dashboard JSON, bounded text, tags, graph cache
│   │   ├── VectorChunk.js               # Persistent chunks + embeddings collection
│   │   ├── Conversation.js              # Multi-doc threads, citations, verification traces
│   │   └── Usage.js                     # Per-user token & latency records
│   ├── services/
│   │   ├── aiProviders.js               # Multi-model OpenRouter pool, provider fallback & embeddings
│   │   ├── aiService.js                 # Dashboard extraction, parallel splitter & RAG filter
│   │   ├── ragService.js                # TF-IDF relevance filtering for large dashboard sections
│   │   ├── chunkMerger.js               # Merges KPIs, charts & tables across parallel sections
│   │   ├── chunker.js                   # Page/sheet-aware overlapping chunker
│   │   ├── vectorStore.js               # Persistent Vector DB (Vectra + MongoDB / Qdrant / Atlas)
│   │   ├── retrieval.js                 # Hybrid BM25 + semantic vector retrieval
│   │   ├── agentOrchestrator.js         # Planner -> Retriever & Analyst -> Synthesizer -> Verifier
│   │   ├── analysisEngine.js            # Totals, linear trends, z-score anomalies, Pearson r
│   │   ├── chatService.js               # Bounded document/history context & schema validation
│   │   ├── knowledgeGraph.js            # Entity/relation extraction & cross-doc graph merge
│   │   ├── ocrService.js                # PDF, Excel, CSV, TXT, JSON text extraction
│   │   ├── jobQueue.js                  # In-process bounded async upload worker queue
│   │   ├── usageService.js              # Token usage aggregation & daily budget checks
│   │   └── keepAliveService.js          # Optional self-ping keep-alive timer
│   └── test/                            # Node test runner suite (10 test modules, 36 tests)
└── Frontend/
    ├── public/logo.png
    └── src/
        ├── App.jsx                      # Routing (Landing, Auth, App, Profile, /gallery)
        ├── context/AuthContext.jsx      # JWT session management
        ├── components/
        │   ├── Dashboard.jsx            # Recharts dashboard, exports & integrated chat
        │   ├── DocumentChat.jsx         # Multi-doc agent chat UI with live steps & citations
        │   ├── RelationshipGraph.jsx    # Interactive force-directed Knowledge Graph
        │   ├── DataEditor.jsx           # Tabbed KPI/chart/table/JSON editor
        │   ├── ChartCard.jsx & KPICard.jsx
        │   ├── UploadZone.jsx           # Multi-file drag-and-drop (up to 5 files, 20 MB)
        │   ├── Sidebar.jsx & Loader.jsx
        └── pages/
            ├── LandingPage.jsx
            ├── AuthPage.jsx
            ├── UserProfile.jsx
            └── ChartGallery.jsx         # Apache ECharts gallery & connected decomposition trees
```

---

## 🔑 Environment Variables

```env
# backend/.env
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.mongodb.net/doc-to-dashboard?retryWrites=true&w=majority
JWT_SECRET=replace_with_a_long_random_secret
PORT=5000
CLIENT_URL=http://localhost:5173

# AI Provider Routing & Fallback Pool
AI_PRIMARY_PROVIDER=openrouter
AI_FALLBACK_PROVIDER=groq
AI_FALLBACK_MODELS=meta-llama/llama-3.3-70b-instruct:free,google/gemini-2.0-flash-exp:free,qwen/qwen-2.5-72b-instruct:free,openrouter/free
AI_REQUEST_TIMEOUT_MS=45000
AI_RETRIES=1

OPENROUTER_API_KEY=
GROQ_API_KEY=
OPENAI_API_KEY=
GEMINI_API_KEY=

# Embeddings (auto-detects gemini -> openai -> openrouter when empty; set 'off' to disable)
AI_EMBEDDINGS_PROVIDER=
AI_EMBEDDINGS_MODEL=

# Persistent Vector DB (default: vectra disk index + MongoDB VectorChunk hydration)
VECTOR_STORE_DRIVER=
VECTOR_DB_PATH=
QDRANT_URL=
QDRANT_API_KEY=
QDRANT_COLLECTION=docdash_chunks
MONGODB_VECTOR_INDEX=

# Agent Guardrails & Ops
AI_PLANNER=on
AI_VERIFIER=on
AI_USER_DAILY_TOKEN_BUDGET=
UPLOAD_JOB_CONCURRENCY=2
KEEP_ALIVE_URL=
KEEP_ALIVE_INTERVAL_MS=600000
```

---

## 📡 API Overview

| Endpoint | Purpose |
|---|---|
| `GET /health`, `GET /ready` | Liveness check and MongoDB readiness probe |
| `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` | JWT authentication and current-user lookup |
| `POST /api/upload`, `POST /api/upload/batch` | Synchronous single/multi-file analysis (max 5 files, 20 MB each) |
| `POST /api/upload/async` → `GET /api/insights/jobs/:id` | Queued batch processing with progress polling |
| `GET/PUT/DELETE /api/history/:id` | Dashboard history CRUD and cascading Vector DB cleanup |
| `POST /api/chat`, `POST /api/chat/stream` | Agentic multi-doc RAG chat (JSON or SSE step streaming) |
| `GET /api/chat`, `PATCH /api/chat/:id`, `DELETE /api/chat/:id`, `GET /api/chat/:id/export` | Conversation search, rename, delete, and Markdown/JSON export |
| `POST /api/insights/graph` | Cross-document Knowledge Graph with 7-day per-document caching |
| `POST /api/insights/analysis` | Deterministic stats, anomalies, correlations, and KPI deltas |
| `GET /api/insights/search?q=` | Hybrid persistent vector + BM25 search across recent documents |
| `GET /api/insights/usage/me` | Per-user token usage summary and job-queue stats |
