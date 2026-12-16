# DocDash 3-Year Roadmap — Progress Tracker

Update this file at the end of every epic. Status values: `pending`,
`in_progress`, `partial` (add note), `done`, `dropped` (add ADR reference).
Per-epic task checklists live in each phase `PLAN.md`.

## Phase status

| Phase | Months | Status | Started | Exit review | Notes |
|-------|--------|--------|---------|-------------|-------|
| 1 Foundation | 01–06 | pending | | | |
| 2 Product Core | 07–12 | pending | | | |
| 3 Deliverables, Email, Code Execution, Scale-out | 13–18 | pending | | | |
| 4 Tasks, WhatsApp, MCP, Analyst v2 | 19–24 | pending | | | |
| 5 Desktop, Local-First | 25–30 | pending | | | |
| 6 Enterprise, Scale, Hardening | 31–36 | pending | | | |

## Epic status

| Epic | Title | Complexity | Status | Notes |
|------|-------|-----------|--------|-------|
| E1.1 | Repository, tooling, CI | M | pending | |
| E1.2 | API hardening (v1, zod, errors, config) | M | pending | |
| E1.3 | Object storage and streaming uploads | L | pending | |
| E1.4 | BullMQ, Task, Artifact | L | pending | |
| E1.5 | Datahouse v1 | XL | pending | |
| E1.6 | Dashboards re-pointed to Datahouse | M | pending | |
| E1.7 | Power BI merge + Desktop QA | L | pending | |
| E1.8 | Web shell, routing, design tokens | L | pending | |
| E1.9 | Observability baseline | M | pending | |
| E1.10 | Staging/prod infrastructure | M | pending | |
| E1.11 | Edge, tenancy context, API primitives | M | pending | |
| E1.12 | Realtime events and notifications v0 | M | pending | |
| E1.13 | AI platform groundwork | M | pending | |
| E1.14 | Ingestion breadth and safety | M | pending | |
| E1.15 | Encryption and data-protection baseline | M | pending | |
| E2.1 | Dashboard Studio v2 | XL | pending | |
| E2.2 | AI Data Analyst v1 (LangGraph + LangChain) | XL | pending | |
| E2.3 | Power BI at scale + PBIX feasibility | XL | pending | |
| E2.4 | Datahouse v2 (transforms, lineage, permissions) | L | pending | |
| E2.5 | Web experience (Studio, Analyst, Power BI) | L | pending | |
| E2.6 | AI platform hygiene | M | pending | |
| E2.7 | Agents runtime, Planner/Advisor graphs, AI tracing | L | pending | |
| E2.8 | Sharing and collaboration v1 | M | pending | |
| E2.9 | Templates, samples, onboarding v1 | S | pending | |
| E2.10 | Performance engineering | M | pending | |
| E2.11 | Document understanding pipeline (classifier, structure recovery, templates) | L | pending | |
| E2.12 | User-directed workbench for Studio and Power BI | XL | pending | |
| E3.1 | Document generation engine | XL | pending | |
| E3.2 | Report composition | L | pending | |
| E3.3 | Python sandbox | XL | pending | |
| E3.4 | Forecasting and ML | L | pending | |
| E3.5 | Email channel | XL | pending | |
| E3.6 | Platform scale-out | L | pending | |
| E3.7 | Security and ops maturity | M | pending | |
| E3.8 | Domain event bus | M | pending | |
| E3.9 | Flags, canary, preview environments | M | pending | |
| E3.10 | Data quality expectations | M | pending | |
| E3.11 | Realtime service split | S | pending | |
| E3.12 | Key management, credential vault, rotation | M | pending | |
| E4.1 | Unified Task layer | L | pending | |
| E4.2 | WhatsApp channel | XL | pending | |
| E4.3 | Workflows, schedules, monitors | L | pending | |
| E4.4 | MCP server + client/connectors | XL | pending | |
| E4.5 | AI Data Analyst v2 | XL | pending | |
| E4.6 | Semantic layer / metrics | L | pending | |
| E4.7 | Data platform scaling + Postgres decision | L | pending | |
| E4.8 | Web (Task Center, Integrations, Metrics) | L | pending | |
| E4.9 | API gateway tier | M | pending | |
| E4.10 | Collaboration v2 (CRDT co-editing) | L | pending | |
| E4.11 | Unified notifications and activity | M | pending | |
| E4.12 | Mobile PWA viewer and approvals | M | pending | |
| E5.1 | Shared core extraction | XL | pending | |
| E5.2 | Desktop local engine (Rust) | XL | pending | |
| E5.3 | Desktop experiences | L | pending | |
| E5.4 | Local Python sandbox | L | pending | |
| E5.5 | Cloud link / project transfer | M | pending | |
| E5.6 | Web quality (a11y, perf, docs) | M | pending | |
| E5.7 | Desktop MCP client and local connectors | M | pending | |
| E5.8 | Multi-region readiness | M | pending | |
| E5.9 | Embedded analytics SDK v0 | M | pending | |
| E5.10 | Desktop data protection | M | pending | |
| E6.1 | Orgs, RBAC, SSO, SCIM | XL | pending | |
| E6.2 | Governance | L | pending | |
| E6.3 | Billing, quotas, metering | L | pending | |
| E6.4 | Public API, SDK, webhooks | M | pending | |
| E6.5 | Service extraction and scale | XL | pending | |
| E6.6 | Security, compliance, testing | L | pending | |
| E6.7 | Completeness and polish | M | pending | |
| E6.8 | EU region / multi-region | L | pending | |
| E6.9 | AI governance | M | pending | |
| E6.10 | FinOps and unit economics | S | pending | |
| E6.11 | White-label, custom domains, embeds GA | M | pending | |
| E6.12 | Per-org keys, BYOK, crypto-shredding, compliance evidence | L | pending | |

## ADR index (create files in `docs/adr/` as decisions are made)

| ADR | Title | Phase | Status |
|-----|-------|-------|--------|
| 0001 | Monorepo with pnpm workspaces | 1 | proposed |
| 0002 | Incremental TypeScript adoption | 1 | proposed |
| 0003 | S3 source of truth; Parquet for tabular versions | 1 | proposed |
| 0004 | Browser-direct multipart uploads | 1 | proposed |
| 0005 | BullMQ on Redis; Task persisted in Mongo | 1 | proposed |
| 0006 | DuckDB + Parquet analytical engine | 1 | proposed |
| 0007 | Datahouse model | 1 | proposed |
| 0008 | Preloaded PBIX strategy and PBIP fallback | 1 | proposed |
| 0010 | LangGraph + LangChain for the Analyst | 2 | accepted at planning |
| 0011 | DashboardSpec v1 | 2 | proposed |
| 0012 | Query compiler and cache | 2 | proposed |
| 0013 | Analyst checkpointer and session model | 2 | proposed |
| 0014 | Number-grounding policy | 2 | proposed |
| 0015 | Power BI partition strategy by size | 2 | proposed |
| 0016 | ReportSpec v1 | 3 | proposed |
| 0017 | Renderer stack (Chromium, exceljs, pptxgenjs) | 3 | proposed |
| 0018 | Sandbox executor | 3 | proposed |
| 0019 | Email architecture | 3 | proposed |
| 0020 | Inbound task router shared across channels | 3 | proposed |
| 0021 | Task v1 and intent router | 4 | proposed |
| 0022 | Confirmation policy | 4 | proposed |
| 0023 | MCP server auth and scopes | 4 | proposed |
| 0024 | Connector architecture | 4 | proposed |
| 0025 | Metric expression DSL (SQL + DAX) | 4 | proposed |
| 0026 | Postgres evaluation for metadata | 4 | proposed |
| 0027 | ExecutionBackend abstraction | 5 | proposed |
| 0028 | Package boundaries | 5 | proposed |
| 0029 | Tauri 2 + Rust + DuckDB + SQLite | 5 | proposed |
| 0030 | Desktop storage layout | 5 | proposed |
| 0031 | Desktop sandbox approach | 5 | proposed |
| 0032 | Continuous sync design | 5 | proposed |
| 0033 | Authorization model | 6 | proposed |
| 0034 | Identity stack (build vs. buy) | 6 | proposed |
| 0035 | Service extraction decisions | 6 | proposed |
| 0036 | AI tracing platform (LangSmith vs. Langfuse) | 2 | proposed |
| 0037 | API gateway tier (AWS HTTP API vs. ALB-only vs. Kong/Envoy) | 4 | proposed |
| 0038 | Encryption architecture: KMS CMK layout, envelope encryption, classification | 1 | proposed |
| 0039 | BYOK / per-org keys and crypto-shredding; Nitro Enclaves evaluation | 6 | proposed |
| 0040 | OCR/table extraction provider (Tesseract vs. Textract vs. Azure Document Intelligence) | 2 | proposed |
