# DocDash AI

> Turn unstructured business documents into unified interactive dashboards, vector-indexed knowledge bases, and citation-grounded AI conversations.

[![Node.js](https://img.shields.io/badge/Node.js-Express%205-0f172a?style=flat-square)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-19%20%2B%20Vite-0f172a?style=flat-square)](https://vitejs.dev)
[![Vector DB](https://img.shields.io/badge/Vector%20DB-Vectra%20%7C%20Qdrant%20%7C%20Atlas-0f172a?style=flat-square)](https://github.com/Stevenic/vectra)
[![AI Providers](https://img.shields.io/badge/AI-Multi--Provider%20Router-0f172a?style=flat-square)](https://openrouter.ai/)
[![MongoDB](https://img.shields.io/badge/DB-MongoDB%20%2B%20Mongoose-0f172a?style=flat-square)](https://mongodb.com)

**Production App:** [doc-to-dashboard.vercel.app](https://doc-to-dashboard.vercel.app)

---

## Overview

Operations, finance, and analytics teams lose hours extracting metrics across PDFs, Word documents, slide decks, scanned invoices, and spreadsheets. **DocDash AI** automates the end-to-end workflow: ingest up to five mixed-format files in a single batch, merge them into one unified dashboard powered by a custom 42-visual rendering engine, index locator-aware chunks into a persistent hybrid vector store, compute deterministic statistics, and query the workspace through a citation-grounded SSE agent.

## Capabilities

- **Unified Multi-Format Ingestion** — Upload up to 5 files per batch (**PDF**, **DOCX**, **PPTX**, **XLSX/XLS**, **CSV**, **TXT**, **JSON**, and **PNG/JPG/WEBP** via Tesseract OCR; 20 MB per file), including password-protected PDF decryption. Mixed-format batches automatically merge into one unified dashboard and shared RAG context.
- **42 Custom SVG & HiDPI Canvas Visuals** — Zero third-party chart library dependencies. Custom-built SVG and automatic HiDPI HTML5 `<canvas>` renderers (with LTTB downsampling for `200+` points) featuring a Power BI-style Visualizations selector with hover tooltips, **Sort** (`↓`/`↑`), **0-base / Auto-fit** scale toggle, **8-point Zoom slice**, and clickable Pie/Donut legend filtering.
- **Scoped Document Chat (SSE)** — Dedicated full-page chat workspace scoped to the active dashboard (with seamless **Switch to Chat** / **Switch to Dashboard** navigation, `Enter`-to-send, and `ThinkingOrb` state animations) backed by a 4-stage **Agentic Pipeline** (`plan` -> `retrieve & analyze` -> `synthesize` -> `verify`) returning `[C#]` / `[A#]` citations and inline charts.
- **Multi-Provider AI Routing** — Cascades across active OpenRouter free models (including `openrouter/free` auto-routing) with automatic fallback across Groq, Google Gemini, and OpenAI, protected by per-request timeouts, circuit breakers, and retries.
- **Parallel Section Extraction & Merging** — Documents exceeding 8,000 characters split into concurrent sections, filter high-signal passages via TF-IDF RAG (`ragService.js`), and merge KPIs, charts, and tables via `chunkMerger.js`.
- **Persistent Hybrid Vector Store** — Locator-aware chunks (preserving PDF/PPTX `page` and Excel `sheet` markers) and auto-detected embeddings are stored in a local **Vectra** disk index (`backend/.vectordb`) backed by a **MongoDB `VectorChunk`** collection (with automatic cold-start hydration), plus optional **Qdrant** or **MongoDB Atlas `$vectorSearch`**.
- **Deterministic Analytics Engine** — Pure-JS math layer computes column summaries, linear trends, Iglewicz–Hoaglin robust z-score anomalies, Pearson correlations, and cross-document KPI deltas before LLM synthesis.
- **Knowledge Graph & In-Place Editor** — Extracts entities and relationships (cached 7 days per document in MongoDB) into an interactive force-directed Data Map, alongside a tabbed KPI/chart/table/JSON editor, inline sidebar delete confirmation, and **PDF**, **PNG**, **CSV**, and **JSON** exports.
- **Enterprise Auth & Guardrails** — Google & GitHub OAuth 2.0 PKCE, strict JWT verification (`protect`), Helmet security headers, `2mb` JSON payload caps, tiered rate limiters, `X-Request-Id` structured logging, and per-user token usage tracking with configurable daily budgets.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client ["Frontend SPA (Vercel)"]
        User(["User Browser"]) --> FE["React 19 + Vite SPA"]
        FE --> Vis["42 Custom SVG & Canvas Visuals"]
        FE --> Orbs["ThinkingOrbs Loaders & Chat UI"]
    end

    subgraph Gateway ["Express 5 API Gateway"]
        Sec["Helmet + CORS + RequestContext + Rate Limiter"]
        AuthCtrl["Auth & OAuth PKCE (/api/auth)"]
        UploadCtrl["Upload & Batch Merger (/api/upload)"]
        HistoryCtrl["History CRUD (/api/history)"]
        ChatCtrl["SSE Agent Chat (/api/chat)"]
        InsightsCtrl["Graph, Stats & Search (/api/insights)"]
        Sec --> AuthCtrl
        Sec --> UploadCtrl
        Sec --> HistoryCtrl
        Sec --> ChatCtrl
        Sec --> InsightsCtrl
    end

    subgraph Ingestion ["Multi-Format Extraction & AI"]
        Parsers["Parsers & OCR (PDF, DOCX, PPTX, XLSX, CSV, Images)"]
        AISvc["AI Service (ragService + chunkMerger)"]
        AIRouter["AI Router (OpenRouter -> Groq -> Gemini -> OpenAI)"]
        UploadCtrl --> Parsers
        Parsers --> AISvc
        AISvc --> AIRouter
    end

    subgraph Storage ["RAG, Vector DB & Persistence"]
        Chunker["Locator Chunker & Auto Embeddings"]
        VStore["Vector Store Router"]
        Vectra[("Vectra LocalIndex")]
        VecCol[("MongoDB VectorChunk")]
        Qdrant[("Qdrant or Atlas Vector Search")]
        Mongo[("MongoDB (Users, Docs, Chats, Usage)")]

        Parsers --> Chunker
        Chunker --> VStore
        VStore --> Vectra
        VStore --> VecCol
        VStore --> Qdrant
        AuthCtrl --> Mongo
        UploadCtrl --> Mongo
        HistoryCtrl --> Mongo
        HistoryCtrl --> VStore
        ChatCtrl --> Mongo
        InsightsCtrl --> Mongo
    end

    subgraph Agents ["Agentic RAG & Analytics"]
        Orchestrator["Agent Orchestrator (Plan -> Retrieve -> Synth -> Verify)"]
        Retrieval["Hybrid BM25 + Cosine Retrieval"]
        Stats["Deterministic Stats Engine"]
        KG["Knowledge Graph Builder"]

        ChatCtrl --> Orchestrator
        Orchestrator --> Retrieval
        Orchestrator --> Stats
        Orchestrator --> AIRouter
        Retrieval --> VStore
        Retrieval --> VecCol
        InsightsCtrl --> KG
        InsightsCtrl --> Stats
        InsightsCtrl --> Retrieval
        KG --> AIRouter
    end

    FE -->|"HTTPS REST + SSE"| Sec
```

### Technology Stack

| Layer | Technology | Responsibility |
|-------|------------|----------------|
| **Frontend SPA** | React 19, Vite, Framer Motion, Lucide, `react-icons`, `thinking-orbs` | Solid obsidian/light UI, Upload Studio, Power BI-style dashboard, and dedicated Chat page. |
| **Visualization Engine** | Custom SVG + HiDPI HTML5 `<canvas>` | 42 Power BI & Zoho Analytics visuals with nice axis scaling, LTTB downsampling (`200+` pts), sort, and zoom slice. |
| **Export Pipeline** | `dom-to-image-more`, `jsPDF` | Exports dashboards to PDF reports, PNG images, CSV tables, and JSON (plus MD/JSON chat exports). |
| **API Gateway** | Node.js 18+, Express 5, `helmet`, `cors` | Security headers, strict `2mb` JSON body caps, `/health` & `/ready` probes, and `X-Request-Id` tracing. |
| **Auth & Rate Limiting** | JWT (`jsonwebtoken`), OAuth 2.0 PKCE, `bcryptjs`, `express-rate-limit` | Google & GitHub OAuth 2.0 PKCE, JWT verification, and tiered route rate limiters. |
| **AI Provider Router** | Native `fetch` OpenAI-compatible router | Live OpenRouter discovery + circuit breaker, cascading across Groq, Gemini, and OpenAI. |
| **Vector DB & Retrieval** | `vectra`, MongoDB `VectorChunk`, Qdrant / Atlas `$vectorSearch` | Persistent vector storage blended 50/50 with BM25 lexical scoring and per-document fairness caps. |
| **Parsers & OCR** | `pdfjs-dist`, `mammoth`, `jszip`, `xlsx`, `csvtojson`, `tesseract.js`, Multer | Local parsing for PDFs (with password decryption), DOCX, PPTX slides, Excel, CSV, TXT, JSON, and image OCR. |
| **Database** | MongoDB, Mongoose 9 | Stores `User`, `Document`, `VectorChunk`, `Conversation`, and `Usage` collections. |

---

## Quickstart

### Prerequisites

- **Node.js 18+** (Node 22+ recommended for Vectra)
- **MongoDB URI** (local instance or MongoDB Atlas)
- A `JWT_SECRET` and at least one AI provider key (`OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, or `OPENAI_API_KEY`)

### 1. Backend

```bash
cd backend
npm install
# Copy .env.example to .env and set MONGODB_URI, JWT_SECRET, and AI provider keys
npm start
```

### 2. Frontend

```bash
cd Frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

### 3. Tests & Production Build

```bash
# Backend unit test suite (Node built-in test runner)
cd backend && npm test

# Frontend Vite production build
cd Frontend && npm run build
```

---

## Repository Layout

```text
doc-to-dashboard/
├── backend/
│   ├── server.js                        # Express 5 entry, Helmet/CORS/rate-limits, probes
│   ├── .env.example                     # Configuration template (AI, Vector DB, budgets)
│   ├── routes/
│   │   ├── auth.js                      # Register, login, OAuth PKCE, /me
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
│   │   ├── ocrService.js                # PDF, DOCX, PPTX, Excel, CSV, TXT, JSON & image OCR
│   │   ├── jobQueue.js                  # In-process bounded async upload worker queue
│   │   ├── usageService.js              # Token usage aggregation & daily budget checks
│   │   └── keepAliveService.js          # Optional self-ping keep-alive timer
│   └── test/                            # Node test runner suite (12 test modules, 44 tests)
└── Frontend/
    ├── public/logo.png
    └── src/
        ├── App.jsx                      # Workspace views (Landing, Auth, Studio, Dashboard, Chat, Profile)
        ├── context/AuthContext.jsx      # JWT & OAuth 2.0 PKCE session management
        ├── components/
        │   ├── charts/
        │   │   ├── chartScale.js        # Nice scale ticks, smooth splines, treemap & LTTB
        │   │   ├── CartesianCharts.jsx  # Custom SVG bar, line, waterfall, Pareto, control band, etc.
        │   │   ├── RadialAndFlowCharts.jsx # Custom SVG pie, donut, waffle, mekko, sankey, tree, etc.
        │   │   └── HighDensityCanvasChart.jsx # HiDPI HTML5 Canvas renderer for 200+ point datasets
        │   ├── Dashboard.jsx            # Power BI-style Visualizations pane, KPIs, tables & exports
        │   ├── DocumentChat.jsx         # Dedicated dashboard-scoped RAG chat with SSE & Enter-to-send
        │   ├── RelationshipGraph.jsx    # Interactive force-directed Knowledge Graph
        │   ├── DataEditor.jsx           # Tabbed KPI/chart/table/JSON editor
        │   ├── ChartCard.jsx & KPICard.jsx # Solid chart cards (sort/zoom/scale) & KPI cards
        │   ├── visualCatalog.js         # 42 Power BI & Zoho Analytics visual definitions
        │   ├── UploadZone.jsx           # Multi-format drag-and-drop (up to 5 files, 20 MB each)
        │   ├── Sidebar.jsx & Loader.jsx # Document history with inline delete confirm & ThinkingOrbs
        └── pages/
            ├── LandingPage.jsx
            ├── AuthPage.jsx
            └── UserProfile.jsx
```

---

## Configuration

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

## API Reference

| Endpoint | Purpose |
|----------|---------|
| `GET /health`, `GET /ready` | Liveness check and MongoDB readiness probe |
| `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` | JWT authentication and current-user lookup |
| `POST /api/upload`, `POST /api/upload/batch` | Synchronous single/multi-file analysis (max 5 files, 20 MB each) |
| `POST /api/upload/async` -> `GET /api/insights/jobs/:id` | Queued batch processing with progress polling |
| `GET/PUT/DELETE /api/history/:id` | Dashboard history CRUD and cascading Vector DB cleanup |
| `POST /api/chat`, `POST /api/chat/stream` | Agentic multi-doc RAG chat (JSON or SSE step streaming) |
| `GET /api/chat`, `PATCH /api/chat/:id`, `DELETE /api/chat/:id`, `GET /api/chat/:id/export` | Conversation search, rename, delete, and Markdown/JSON export |
| `POST /api/insights/graph` | Cross-document Knowledge Graph with 7-day per-document caching |
| `POST /api/insights/analysis` | Deterministic stats, anomalies, correlations, and KPI deltas |
| `GET /api/insights/search?q=` | Hybrid persistent vector + BM25 search across recent documents |
| `GET /api/insights/usage/me` | Per-user token usage summary and job-queue stats |
| `POST /api/insights/export/powerbi/preview` | Power BI Pipeline Studio preview: cleaning, relationships, DAX, attached datasets (sampled) |
| `POST /api/insights/export/powerbi/jobs` -> `GET .../jobs/:id` -> `GET .../jobs/:id/download` | Queued, streamed Power BI project export for large datasets |
| `POST /api/insights/export/powerbi` | Synchronous Power BI project export (small dashboards) |
| `GET /api/insights/export/powerbi/visual` | Download the compiled DocDash Universal custom visual (`.pbiviz`) |

---

## Power BI Export at Scale

The Power BI exporter produces a Power BI Project (`.pbip` ZIP) containing a TMDL semantic model, a PBIR report, and the DocDash custom visual. It is designed to handle production-sized datasets rather than only the AI-extracted sample tables:

- **Full-fidelity data sources** — Tabular uploads (CSV, XLS/XLSX, JSON, NDJSON) are retained per user under `DATASET_STORE_DIR` (`backend/.datasets` by default) and attached to the dashboard as `datasetSources`. Exports stream the original file, not the LLM-extracted preview. Each Excel worksheet becomes its own table. Deleting a document deletes its retained datasets.
- **Generic MCP connectors** — `pipelineConfig.datasetSources` may include `{ kind: "mcp", url, tool, arguments, headers, rowsPath, pagination }` entries. The backend speaks JSON-RPC (Streamable HTTP, JSON or SSE replies), calls `initialize` + `tools/call`, and follows `cursor` or `offset` pagination. Outbound hosts must be listed in `MCP_ALLOWED_HOSTS`; link-local metadata endpoints are always blocked.
- **Streaming staging** — `dataStaging.js` profiles the first `POWERBI_PROFILE_SAMPLE_ROWS` rows to infer names/types (tolerating ≤2% malformed cells per column), then streams every row through cleaning, typed coercion, and custom rules (`fillNulls`, `roundDecimals`, `filterRows`, `renameColumns`) into a UTF-8 CSV with back-pressure. Duplicate detection is bounded by `POWERBI_DEDUP_MAX_ROWS`; date ranges are tracked so `Dim_Calendar` covers the whole span (daily rows up to ~20 years).
- **File-backed partitions** — Tables above `POWERBI_INLINE_ROW_LIMIT` rows are emitted as Power Query (`Csv.Document`) partitions reading from `DocDashData/<table>.csv` via the `DocDash_DataFolder` model parameter; smaller tables stay inline as `DATATABLE` literals so they open without configuration. The ZIP includes `Open-In-Power-BI.cmd`, which points the parameter at the extracted folder and opens the project.
- **Bounded memory** — Large exports run as background jobs (`POWERBI_EXPORT_CONCURRENCY`), the archive is streamed to `POWERBI_EXPORT_DIR` and served with `Content-Length`, and artifacts expire after `POWERBI_EXPORT_TTL_MINUTES`. Staged CSVs are piped from disk into the ZIP, never buffered.

Opening behaviour and limits:

- Power BI Projects store model *definitions*; Power BI Desktop loads data on first open (one Refresh click, or automatically when prompted). Saving once with Ctrl+S produces a single `.pbix` with the data embedded. Producing a pre-loaded `.pbix` server-side requires the Power BI Desktop/Analysis Services engine on a Windows worker, which this Node backend does not bundle.
- Excel workbooks are parsed in memory by `xlsx` (bounded by the 20 MB upload cap); CSV/NDJSON/MCP sources stream with constant memory.
- The dashboard JSON body limit (2 MB) applies to request payloads only; dataset sizes are limited by disk and `POWERBI_MAX_ROWS_PER_TABLE` (0 = unlimited).
