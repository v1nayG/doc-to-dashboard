# DocDash — 3-Year Engineering Roadmap (6 × 6-month phases)

This folder is the master execution plan for evolving DocDash from the current
document-to-dashboard app into an AI-powered data intelligence workspace:
Datahouse, Dashboard Studio, AI Data Analyst, Power BI Automation, document
generation, email + WhatsApp task channels, MCP server/client, a local-first
desktop app, and cloud infrastructure that can grow toward hundreds of
thousands of users.

It is a **plan, not an implementation**. Each phase folder is written so that an
engineer or an implementing AI can pick it up, work epic by epic, and tick off
the progress tracker without needing the original conversation.

| Phase | Months | Theme | Folder |
|------|--------|-------|--------|
| 1 | 01–06 | Foundation: modular backend, Cloudflare edge + tenancy, object storage, queues, realtime, Datahouse v1, AI groundwork, Power BI merge | [phase-1-foundation-months-01-06](./phase-1-foundation-months-01-06/PLAN.md) |
| 2 | 07–12 | Product core: guided builds for Studio and Power BI, AI Data Analyst v1 + LangGraph, Power BI scalability and PBIX feasibility, collaboration, performance | [phase-2-product-core-months-07-12](./phase-2-product-core-months-07-12/PLAN.md) |
| 3 | 13–18 | Deliverables & channels: PDF/XLSX/PPTX generation, email, scheduling, Python sandbox, event bus, flags/canary, data quality, cloud scale-out | [phase-3-deliverables-email-months-13-18](./phase-3-deliverables-email-months-13-18/PLAN.md) |
| 4 | 19–24 | Delegation & openness: unified Task layer, WhatsApp, MCP server + client, API gateway tier, semantic layer, Analyst v2, CRDT co-editing, PWA | [phase-4-tasks-whatsapp-mcp-months-19-24](./phase-4-tasks-whatsapp-mcp-months-19-24/PLAN.md) |
| 5 | 25–30 | Desktop: shared core packages, Tauri 2 local-first Windows app, local Power BI, desktop MCP, multi-region readiness, embedded analytics | [phase-5-desktop-local-first-months-25-30](./phase-5-desktop-local-first-months-25-30/PLAN.md) |
| 6 | 31–36 | Enterprise & scale: orgs/RBAC/SSO, billing & quotas, service extraction, EU region, AI governance, FinOps, white-label, 500k-direction hardening | [phase-6-enterprise-scale-months-31-36](./phase-6-enterprise-scale-months-31-36/PLAN.md) |

Overall progress is tracked in [PROGRESS.md](./PROGRESS.md).

Cross-phase specifications (read alongside the phase plans):

| Document | Covers |
|----------|--------|
| [ARCHITECTURE-SAAS.md](./ARCHITECTURE-SAAS.md) | Tenancy model, Cloudflare edge, API gateway tier, ALB/ECS/EC2 compute, S3 layout, databases, event bus, caching, VPC/environments, Terraform + CI/CD, background processing, security, observability, capacity/cost model, request flows, scaling runbook |
| [AI-PLATFORM-LANGGRAPH.md](./AI-PLATFORM-LANGGRAPH.md) | The shared LangGraph + LangChain platform: graph catalogue (Analyst, IntentRouter, DashboardPlanner, ReportComposer, CleaningAdvisor, ConnectorMapper, MonitorExplainer, Verify/Clarify subgraphs), model adapter, tool registry, memory, guardrails, evals, scaling |
| [ANALYST-FEATURE-PARITY.md](./ANALYST-FEATURE-PARITY.md) | Julius-class AI Data Analyst feature matrix mapped to epics |
| [UI-UX-DESIGN.md](./UI-UX-DESIGN.md) | Information architecture, app shell, design system, wireframes for Home, Datahouse, Studio, Analyst, Power BI, Reports, Task Center, Integrations, Settings; channel UX; responsive/desktop; a11y gates |
| [DATA-PROTECTION-ENCRYPTION.md](./DATA-PROTECTION-ENCRYPTION.md) | Data classification, encryption in transit/at rest/in use, envelope encryption for secrets, key management (KMS, rotation, separation of duties), desktop encryption, retention/deletion/crypto-shredding, per-org keys and BYOK, verification and compliance mapping |
| [DOCUMENT-PROCESSING-PIPELINE.md](./DOCUMENT-PROCESSING-PIPELINE.md) | How user documents become DocDash dashboards: current AI-only flow and its problems, the 10-stage target pipeline (intake, classify, extract by kind, structure recovery, Datahouse normalization, profiling, deterministic + AI planning, deterministic computation, grounded narrative, validation), batch behaviour, quality gates, golden corpus, relationship to the Power BI pipeline and the MCP client lineage |
| [USER-DIRECTED-BUILD-WORKFLOW.md](./USER-DIRECTED-BUILD-WORKFLOW.md) | Guided prompts and manual controls for source inspection, cleaning, modeling and visual design, shared across DocDash and Power BI; UI, backend contracts, approvals, versioning and tests |

---

## 1. How to use this roadmap (read before implementing)

1. **Work one phase at a time, one epic at a time.** Each epic lists tasks,
   technical decisions, tests, and acceptance criteria. Do not start an epic
   whose dependencies are not marked done.
2. **Verify before marking complete.** Acceptance criteria are the definition of
   done. "Code written" is not done; "acceptance criteria demonstrated, tests
   green, docs updated" is done.
3. **Preserve working features.** The existing upload → dashboard → chat flow,
   the 42 visuals, PNG/PDF exports, auth, and history must keep working at the
   end of every phase. Every phase has a regression checklist.
4. **Deterministic numbers, AI for reasoning.** Any number shown to a user must
   come from DuckDB/SQL/JS/Python execution, never from an LLM's text.
5. **Record decisions.** Every "Decision" item in a plan becomes an ADR in
   `docs/adr/NNNN-title.md` (template in §7). If reality contradicts the plan,
   write the ADR explaining the change and update the plan — do not silently
   diverge.
6. **No dependency without justification.** New packages must be named in a
   task or an ADR with the reason.
7. **Keep the progress tracker honest.** Update `PROGRESS.md` and the phase
   tracker table at the end of each epic. Partial work is marked `partial` with
   a one-line note of what is missing.

Suggested prompt for an implementing AI:

> Read `3years-progress/README.md`, then `3years-progress/phase-N-*/PLAN.md`.
> Implement epic `N.x` only. Respect dependencies, acceptance criteria, and the
> regression checklist. Write/extend tests named in the epic. Update the
> tracker tables and write ADRs for every decision. Do not start other epics.

---

## 2. Verified baseline (state of the repository at planning time)

Inspected: `main` (commit `c924a5f`) and `PowerBIexpt` (commits `d95b050`,
`f5cffbf`, `07908f0`).

### What exists and works (`main`)

- **Frontend**: React 19 + Vite SPA (`Frontend/`). Views: Landing, Auth,
  Upload Studio, Dashboard, Document Chat, Profile. 42 custom SVG/HiDPI canvas
  visuals with no chart library. Exports: PNG, PDF, CSV, JSON. State is held in
  `App.jsx` with `useState`; API calls through axios; no router-based
  information architecture.
- **Backend**: Node 18+/Express 5 (`backend/`). Routes: `/api/auth`,
  `/api/upload`, `/api/history`, `/api/chat`, `/api/insights`. Helmet, CORS
  allowlist, tiered rate limits, `X-Request-Id` logging, JWT + Google/GitHub
  OAuth PKCE.
- **Ingestion**: Multer disk uploads to `backend/uploads/`, **max 5 files ×
  20 MB**, `express.json` limit **2 MB**. Parsers: PDF (pdfjs, password
  decrypt), DOCX (mammoth), PPTX (jszip), XLSX/CSV (xlsx, csvtojson), TXT,
  JSON, images via Tesseract OCR.
- **AI**: Multi-provider router (OpenRouter → Groq → Gemini → OpenAI) with
  timeouts, retries, circuit breaker; parallel section extraction + TF-IDF
  filter + chunk merger; agentic chat (plan → retrieve → synthesize → verify)
  with SSE streaming and citations; embeddings auto-detected.
- **Storage**: MongoDB (User, Document, VectorChunk, Conversation, Usage).
  Vector store router: Vectra local disk + Mongo hydration, optional Qdrant or
  Atlas `$vectorSearch`.
- **Analytics**: Deterministic `analysisEngine.js` (summaries, linear trends,
  robust z-score anomalies, Pearson correlation, KPI deltas). Knowledge graph
  with 7-day cache.
- **Jobs**: `jobQueue.js` — in-process, bounded, TTL-pruned. Not durable, not
  multi-instance safe.
- **Tests**: Node test runner, 12 modules / 44 tests on `main`.
  No CI workflow in repo. Frontend lint has pre-existing failures.
- **Deployment**: Frontend on Vercel, API on Render-style host (health probes,
  keep-alive ping). No IaC, no staging environment defined in repo.

### What exists on `PowerBIexpt` (to be merged in Phase 1)

- `backend/services/powerbi/*`: data profiler, cleaning/staging, relationship
  detection, calendar table, DAX synthesis, TMDL semantic model builder, PBIR
  report builder, visual registry, custom visual (`powerbi-custom-visual/`),
  PBIP packager, in-memory export job queue, dataset source adapters
  (CSV, XLSX, JSON/NDJSON streaming, generic MCP source), user-scoped dataset
  registry.
- Output is a **PBIP project ZIP** with staged CSV partitions and a Windows
  launcher script. It is **not** a preloaded PBIX. Generated projects have not
  been validated by opening in Power BI Desktop.
- 70/70 backend tests pass on the branch; the frontend build passes.
- Documented gaps in `incomplete.md` on that branch: preloaded PBIX, Desktop
  validation, large uploads, durable jobs/storage, data-integrity edge cases,
  MCP SSRF/DNS-rebinding hardening, benchmarks.

### Known technical debt that the roadmap must retire

| Debt | Where | Retired in |
|------|-------|-----------|
| Uploads stored on local disk; 5 × 20 MB cap; 2 MB JSON cap | `routes/upload.js`, `server.js` | Phase 1 (E1.3, E1.4) |
| In-process job queues (uploads, Power BI exports) | `services/jobQueue.js`, `powerbi/exportJobs.js` | Phase 1 (E1.4) |
| Single `App.jsx` holding all workspace state; no router | `Frontend/src/App.jsx` | Phase 1 (E1.8), Phase 2 |
| No request validation layer; ad-hoc error responses | controllers | Phase 1 (E1.2) |
| `Document.dashboardData` is an untyped blob; no dataset versioning | `models/Document.js` | Phase 1 (E1.5), Phase 2 (E2.4) |
| No CI, no e2e tests, lint failures | repo root | Phase 1 (E1.1, E1.9) |
| Power BI output not Desktop-validated; no preloaded PBIX | `powerbi/pbipPackager.js` | Phase 1 (E1.7), Phase 2 (E2.3) |
| Vectra index on local disk of API host | `services/vectorStore.js` | Phase 1 (E1.3) / Phase 3 infra |
| `dns.setServers` hard-coded in non-production | `server.js` | Phase 1 (E1.2) |
| Secrets via `.env` only; no secrets manager | deployment | Phase 3 (E3.7) |

---

## 3. Target architecture (end of Year 3)

```mermaid
flowchart TB
    subgraph Clients
        Web["Web app (React + TS, design system)"]
        Desktop["Desktop app (Tauri 2, Rust, DuckDB, SQLite) — local-first"]
        WA["WhatsApp (Meta Cloud API)"]
        Mail["Email (outbound providers + inbound webhooks)"]
        ExtMCP["External AI apps via MCP"]
    end

    subgraph Edge["Edge"]
        CF["Cloudflare DNS/CDN/WAF"] --> ALB["AWS ALB"]
    end

    subgraph API["API (modular monolith, /api/v1)"]
        GW["Auth, tenancy, validation, rate limits, errors"]
        Acct["Accounts, Orgs, Workspaces, Projects"]
        DH["Datahouse service"]
        Studio["Dashboard service"]
        Analyst["AI Analyst service"]
        PBI["Power BI service"]
        Docs["Document generation service"]
        Tasks["Task + Delivery layer"]
        MCPS["MCP server"]
        MCPC["MCP client"]
    end

    subgraph Workers["Workers (BullMQ, independently scaled)"]
        Ingest["Ingest/extract/profile"]
        Transform["Transform/version"]
        AIW["AI workflows"]
        PyBox["Python sandbox executor"]
        Render["PDF/XLSX/PPTX renderers"]
        PBIW["Power BI build + validated export path"]
        Sched["Scheduler / repeatables"]
        Deliver["Email/WhatsApp delivery"]
    end

    subgraph Data
        S3[("S3: originals, Parquet versions, artifacts")]
        Mongo[("MongoDB: metadata, dashboards, tasks")]
        Redis[("Redis: queues, cache, locks")]
        Duck[("DuckDB engines over Parquet")]
        Vec[("Vector store: Qdrant / Atlas")]
        Secrets[("Secrets manager")]
    end

    subgraph Obs["Observability"]
        Logs["Structured logs"] --- Traces["OTel traces"] --- Metrics["Metrics + alerts"] --- AICost["AI cost tracking"]
    end

    Web & WA & Mail & ExtMCP --> CF
    Desktop -. optional cloud AI / sync .-> CF
    ALB --> GW --> Acct & DH & Studio & Analyst & PBI & Docs & Tasks & MCPS & MCPC
    API --> Redis --> Workers
    API & Workers --> S3 & Mongo & Duck & Vec
    Workers --> Obs
    API --> Obs
```

### Responsibilities

| Component | Owns | Does not own |
|-----------|------|--------------|
| Datahouse | Files, datasets, versions, schemas, profiles, transformations, relationships, lineage, semantic metrics | Visual layout, prose generation |
| Dashboard Studio | Dashboard spec (versioned JSON), visual recommendation, NL dashboard planning, editor, PNG/PDF export | Data storage, numeric computation |
| AI Data Analyst | LangGraph agent: investigation planning, tool calls (SQL/stats/Python/ML/chart), interpretation, report drafting, workflows | Executing math itself (delegates to DuckDB/Python sandbox) |
| Power BI Automation | Model (TMDL), report (PBIR), DAX, packaging, Desktop validation; PBIX path subject to feasibility | Dataset cleaning logic (reuses approved Datahouse transforms) |
| Document generation | Report spec → PDF/XLSX/PPTX renderers, templates, artifact storage | Deciding what is in the report (Analyst/Studio do) |
| Task + Delivery layer | Intent → Task, status, confirmations, retries, delivery adapters (web, email, WhatsApp) | Analytical logic |
| MCP server/client | Scoped exposure of DocDash capabilities; connecting external sources/tools | Business logic |
| Desktop | Local Datahouse, local DuckDB, local dashboards, local PBIP, optional cloud AI | Server-side multi-tenancy |

### Shared contracts (defined in Phase 1–2, stable afterwards)

- `DatasetRef { datasetId, versionId }` — every dashboard, report, model, and
  analysis references data through this.
- `DashboardSpec v1` — JSON schema for dashboards (pages, visuals, fields,
  filters, interactions, theme).
- `ReportSpec v1` — JSON schema for generated documents (sections, tables,
  charts, narrative blocks).
- `Task v1` — unified work item (`type`, `input`, `status`, `artifacts`,
  `deliveries`, `requiresConfirmation`).
- `Artifact v1` — any generated file (PBIP/PBIX, PDF, XLSX, PPTX, PNG) with
  owner, project, S3 key, checksum, expiry.

---

## 4. Target repository layout (reached progressively)

```text
doc-to-dashboard/
├── apps/
│   ├── web/            # React + TypeScript (migrated from Frontend/)
│   ├── api/            # Express API (migrated from backend/)
│   ├── worker/         # BullMQ workers (same codebase, different entrypoint)
│   └── desktop/        # Tauri 2 (Phase 5)
├── packages/
│   ├── core/           # Dataset engine wrappers, DashboardSpec, ReportSpec, Task types
│   ├── visuals/        # The 42 visuals as a framework-agnostic renderer package
│   ├── powerbi/        # TMDL/PBIR/DAX builders (from backend/services/powerbi)
│   ├── docgen/         # PDF/XLSX/PPTX renderers
│   └── ui/             # Design system
├── infra/              # Terraform, Docker, CI
├── docs/adr/           # Architecture decision records
└── 3years-progress/    # This roadmap
```

Migration to this layout is incremental (Phase 1 creates `packages/` and
`apps/` with path aliases; code moves as it is touched). A big-bang move is
explicitly out of scope.

---

## 5. Cross-phase engineering conventions

- **Language**: TypeScript for all new code. Existing JS files are converted
  when materially modified (`allowJs` during transition).
- **API**: `/api/v1/*`; existing unversioned routes are kept as aliases until
  Phase 3, then removed with a deprecation notice.
- **Validation**: zod schemas at every route boundary; one error envelope
  `{ error: { code, message, requestId, details? } }`.
- **Jobs**: anything > 2 s of expected work goes to BullMQ. Job records are
  persisted in MongoDB (`Task`), queue state in Redis.
- **Data formats**: tabular data at rest = Parquet in S3; queried through
  DuckDB. Originals are immutable. Derived versions are new objects.
- **Tests**: unit (node:test / vitest), integration (Testcontainers for Mongo,
  Redis, MinIO), e2e (Playwright), deliverable tests (open/parse the generated
  PDF/XLSX/PPTX/PBIP). Each epic names the tests it must add.
- **Observability**: pino JSON logs with `requestId`, `userId`, `workspaceId`,
  `taskId`; OpenTelemetry traces; Sentry for errors; AI calls record provider,
  model, tokens, cost, latency.
- **Security**: tenant scoping enforced in the data access layer, not in
  controllers; SSRF guard for every outbound user-supplied URL (MCP, webhooks,
  email links); secrets never logged.
- **Feature flags**: new product areas ship behind flags
  (`FEATURE_DATAHOUSE`, `FEATURE_ANALYST`, …) so `main` is always deployable.

---

## 6. Capacity planning model (used in Phases 3, 4, 6)

Targets are capacity-planning assumptions, not traffic claims.

| Horizon | MAU | Assumed peak concurrent | Peak API RPS | Upload volume/day | Notes |
|---------|-----|-------------------------|--------------|-------------------|-------|
| Phase 3 exit | 10k | 500 | 150 | 20 GB | Single region, ECS, 2–4 API tasks, 2–6 workers |
| Phase 4 exit | 60–70k | 3,000 | 900 | 150 GB | Autoscaled API + per-queue worker pools, Redis cluster, Atlas M30+ |
| Phase 6 direction | 500k | 20,000 | 6,000 | 1 TB | Service extraction where measured, regional read paths, DR |

Every scaling epic must start with a load test that reproduces the previous
target and ends with one that demonstrates the new target.

---

## 7. ADR template

```markdown
# ADR-NNNN: Title
Date: YYYY-MM-DD   Status: Proposed | Accepted | Superseded by ADR-MMMM
## Context
## Decision
## Alternatives considered
## Consequences (positive, negative, follow-ups)
## Validation (how we proved it: benchmark, spike, test)
```

---

## 8. Team and estimation assumptions

- Core team of **4–6 engineers** (2 backend, 1–2 frontend, 1 full-stack/AI,
  0.5–1 DevOps) plus a product owner. Phase 5 adds one Rust/desktop engineer.
- Complexity scale: **S** ≤ 1 engineer-week, **M** 1–3 weeks, **L** 3–6 weeks,
  **XL** 6–12 weeks. Each phase totals roughly 100–130 engineer-weeks of
  planned work, leaving ~20–25 % for bugs, support, and surprises.
- Each phase is split into three 2-month increments with a demo-able milestone
  at the end of each increment.
