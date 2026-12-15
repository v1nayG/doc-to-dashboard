# AI Data Analyst — Feature Parity Specification (Julius-class, LangGraph + LangChain)

This document defines the target feature set for the DocDash **AI Data
Analyst** and maps every feature to the phase/epic that delivers it. The
reference product is Julius AI's data-analysis experience (public feature
set as of planning: chat with data, code-backed analysis, visualizations,
data cleaning, statistical analysis, modelling/forecasting, ML training in
natural language, connected data sources, multi-sheet Excel, files library,
presentations from analysis, verifiable/"show the code" answers, model
choice, credits). We target **functional parity** implemented on DocDash's own
stack and Datahouse; nothing is copied from Julius.

Out of scope for the Analyst (handled elsewhere or not at all): website
builder, image/video generation, general web research. "Data stories" (a
shareable page built from an analysis) is an optional Phase 6 item.

---

## 1. Architecture decision: LangGraph + LangChain (JS)

**Decision (ADR-0010, accepted at planning):** The Analyst is implemented as a
**LangGraph** state graph using **LangChain JS** for model/provider
abstraction, tool definitions, structured output, and message history.
Rationale: stateful multi-step investigations, checkpointing/resume,
human-in-the-loop interrupts (clarifications, confirmations), parallel tool
branches, retries with state, and streaming of intermediate steps are exactly
what LangGraph provides; building these by hand (as the current
`agentOrchestrator.js` does for chat) would re-create a worse version.

Boundaries that keep it sane:

- **Only the Analyst (and later the Task intent router) uses LangGraph.**
  Instant Dashboard, Power BI generation, document rendering, and ingestion
  stay deterministic pipelines.
- **LLMs never compute numbers.** Every number comes from a tool result
  (DuckDB SQL, stats engine, Python sandbox). The final-answer node is
  validated against tool outputs (number-grounding check) before streaming.
- **Provider routing stays ours.** LangChain `ChatModel` instances wrap the
  existing router (OpenRouter → Groq → Gemini → OpenAI) through a custom
  `Runnable` so circuit breakers, budgets, and cost tracking remain in one
  place.
- **Checkpointer:** MongoDB-backed `BaseCheckpointSaver` (thread = analysis
  session) so sessions survive restarts and can be resumed/branched.

### Graph (v1, Phase 2; extended in Phases 3–4)

```text
START
  → load_context        (datasets, schemas, profiles, relationships, memory)
  → classify_intent     (question | chart | clean | model | report | followup | clarify)
  → plan                (structured plan: steps, tools, expected outputs)
  → [interrupt: clarify] when ambiguity score > threshold
  → execute (loop)      tool nodes: sql_query, stats, python_exec*, chart,
                        transform*, ml_train*, forecast*, dataset_join,
                        dashboard_add, report_draft*, search_docs
  → evaluate            (did results answer the plan? retry/replan ≤ N)
  → ground_numbers      (every numeric claim traced to a tool result)
  → respond             (streamed answer, artifacts, code, next-step suggestions)
  → persist             (session memory, artifacts, Datahouse results)
END                     (* = Phase 3+)
```

State: `messages`, `datasetRefs`, `plan`, `stepResults[]`, `artifacts[]`,
`codeCells[]`, `clarifications[]`, `budget` (tokens/cost/time), `errors[]`.

Streaming: LangGraph event stream → SSE (`plan`, `tool_start`, `tool_result`,
`chart`, `code`, `token`, `clarify`, `done`) rendered live in the UI.

---

## 2. Feature parity matrix

Status legend: phase/epic where it is delivered. "Julius ref" is the
comparable capability; details differ.

### 2.1 Data access and sessions

| # | Feature | Julius ref | DocDash delivery |
|---|---------|-----------|------------------|
| A1 | Chat with uploaded CSV/XLSX (multi-sheet by name), JSON, PDF/DOCX tables, images with tables (OCR) | Files + chat | P2 E2.2 (tabular), P2 E2.2 (docs via existing RAG), OCR tables P3 E3.3 |
| A2 | Files/data library with reuse across sessions | Files page | P1 Datahouse (E1.5/E1.8) |
| A3 | Multiple datasets in one session; cross-dataset joins using detected relationships | Multi-file analysis | P2 E2.2 (single + explicit join), P4 E4.5 (automatic multi-table) |
| A4 | Connected sources: Google Sheets, PostgreSQL, MySQL, BigQuery, Snowflake | Data connectors | P4 E4.4 (via MCP client + native connectors), Sheets P4 |
| A5 | Session threads: history, rename, resume, branch from a step, share within workspace | Chat history | P2 E2.2 (history/resume), P4 E4.5 (branch/share) |
| A6 | Long-term memory: dataset notes, user preferences (units, fiscal year, chart style), prior findings | Memory | P4 E4.5 |

### 2.2 Analysis capabilities

| # | Feature | Julius ref | DocDash delivery |
|---|---------|-----------|------------------|
| B1 | Natural-language Q&A with verifiable numbers (SQL shown) | Insights | P2 E2.2 |
| B2 | Exploratory data analysis summary (shape, nulls, distributions, outliers) | "Describe my data" | P2 E2.2 (from Datahouse profile) |
| B3 | Descriptive statistics, group-bys, pivots, top-N, period-over-period | Insights | P2 E2.2 (DuckDB) |
| B4 | Statistical tests: t-test, ANOVA, chi-square, correlation (Pearson/Spearman), regression (OLS/logistic) with assumptions reported | Advanced analysis | P3 E3.3 (Python sandbox: scipy/statsmodels) |
| B5 | Trend, seasonality, anomaly detection (robust z, IQR, STL) | Insights | P2 (existing analysisEngine ported), P3 E3.3 (STL) |
| B6 | Forecasting (ETS/ARIMA/Prophet-style, with intervals and backtest) | Predictive forecasting | P3 E3.4 |
| B7 | ML in natural language: train/evaluate classification, regression, clustering (sklearn/XGBoost), feature importance, confusion matrix, save model to project | Machine learning | P3 E3.4 |
| B8 | Data cleaning and preparation: dedupe, type fixes, missing values, outlier handling, split/merge columns, reshape, date parsing — each saved as a Datahouse transformation producing a new version | Clean & prepare | P2 E2.4 (transform tools), P3 E3.3 (Python-based transforms) |
| B9 | Cohort, funnel, retention, RFM, Pareto, contribution/mix-vs-rate decomposition | Worked examples | P4 E4.5 (analysis recipes library) |
| B10 | Why-analysis: driver decomposition (revenue = volume × price × mix), variance bridges | "Why did X change" | P4 E4.5 |
| B11 | Image analysis of charts/tables in uploaded images | Images | P3 E3.3 (vision model + OCR table extraction) |

### 2.3 Code execution

| # | Feature | Julius ref | DocDash delivery |
|---|---------|-----------|------------------|
| C1 | Sandboxed Python with pandas/numpy/scipy/statsmodels/sklearn/xgboost/matplotlib/plotly | Code execution | P3 E3.3 |
| C2 | R execution (tidyverse, ggplot2) | R support | P4 E4.5 (optional, behind flag) |
| C3 | "Show code" for every step; editable cells; re-run with edits; code export (.py/.ipynb) | Show code / notebooks | P3 E3.3 |
| C4 | Install additional packages from an allowlist | Package install | P3 E3.3 |
| C5 | File outputs from code (CSV/XLSX/PNG/HTML) become Artifacts | Downloads | P3 E3.3 |

### 2.4 Visualization

| # | Feature | Julius ref | DocDash delivery |
|---|---------|-----------|------------------|
| D1 | Charts from NL: type inference, labels, styling requests | Charts & graphs | P2 E2.2 (native 42 visuals via DashboardSpec) |
| D2 | Interactive charts (hover, zoom, legend filter) | Interactive | P2 (native visuals already interactive) |
| D3 | Python-rendered charts (matplotlib/plotly/seaborn) when native visuals do not fit | Python plots | P3 E3.3 |
| D4 | Animated charts (bar-chart race, time animation) exported as GIF/MP4 | Animations | P4 E4.5 (optional) |
| D5 | Add any chart/table/KPI from analysis to a dashboard; re-run on new version | Dashboards | P2 E2.2 + E2.1 |
| D6 | Chart edit via NL ("make it a line chart, log scale, group by region") | Follow-up edits | P2 E2.2 |

### 2.5 Deliverables and automation

| # | Feature | Julius ref | DocDash delivery |
|---|---------|-----------|------------------|
| E1 | Analytical report (PDF/DOCX-like) from a session with narrative + charts + tables | Reports | P3 E3.1/E3.2 |
| E2 | Presentation from analysis (PPTX) | AI Presentation Maker | P3 E3.1 |
| E3 | Excel workbook with results, pivots, and charts | Export | P3 E3.1 |
| E4 | Workflows: save a session as a reproducible, parameterized workflow; run on new data/version; schedule; deliver via email/WhatsApp | Workflows / scheduled analyses | P4 E4.1/E4.5 |
| E5 | Alerts: anomaly/threshold monitors that notify | Notifications | P4 E4.2/E4.3 |
| E6 | Data story page (shareable web page of an analysis) | Websites/data stories | P6 (optional) |

### 2.6 Product/UX

| # | Feature | Julius ref | DocDash delivery |
|---|---------|-----------|------------------|
| F1 | Model choice per session (fast vs. reasoning) with cost shown; "advanced reasoning" mode = deeper plan/evaluate loops | Model selection | P2 E2.2 (choice), P4 E4.5 (modes) |
| F2 | Clarifying questions with option chips | Clarify | P2 E2.2 (LangGraph interrupt) |
| F3 | Suggested next questions, prompt templates per dataset | Prompt ideas | P2 E2.2 |
| F4 | Credits/quotas per plan; usage page | Credits | P1 usage tracking → P6 E6.3 billing |
| F5 | Team workspaces, shared sessions, comments | Teams | P6 E6.1 |
| F6 | API access to run analyses programmatically | API | P6 E6.6 |
| F7 | Privacy: sandbox isolation, data deletion removes vectors/artifacts/Parquet | Privacy | P1 cascades, P3 sandbox |

---

## 3. Tooling surface (LangChain tools, typed with zod)

| Tool | Input → Output | Engine | Phase |
|------|----------------|--------|-------|
| `list_datasets` | project → datasets, schemas, profiles | Datahouse | P2 |
| `sql_query` | SQL (read-only, allowlisted) → rows, columns, rowCount, elapsed | DuckDB | P2 |
| `describe_dataset` | datasetRef → profile summary | Datahouse | P2 |
| `stats` | spec (summary/trend/anomaly/correlation) → results | analysisEngine (TS) | P2 |
| `chart` | DashboardSpec visual → rendered preview + spec | visuals package | P2 |
| `dashboard_add` | visual/KPI/table + dashboardId → updated dashboard | Studio | P2 |
| `transform` | step DSL → new DatasetVersion | Datahouse transforms | P2 |
| `search_docs` | query → chunks with citations | retrieval | P2 |
| `python_exec` | code, inputs (datasetRefs) → stdout, tables, figures, files | sandbox | P3 |
| `forecast` | series spec → forecast + intervals + backtest | sandbox (statsforecast) | P3 |
| `ml_train` / `ml_predict` | task spec → metrics, model artifact | sandbox (sklearn/xgb) | P3 |
| `report_draft` | session → ReportSpec | docgen | P3 |
| `join_plan` | datasets → join graph via relationships | Datahouse | P4 |
| `recipe_run` | recipe id + params → results | recipes library | P4 |
| `external_query` | connector/MCP source + query → rows (cached to Datahouse) | MCP client | P4 |
| `schedule_workflow` | workflow + cron + delivery → Task | Task layer | P4 |

All tools: tenant-scoped, time-limited, size-capped outputs (large results are
spilled to Artifacts and summarized), full audit record on the Task.

---

## 4. Quality bar and evaluation

- **Golden evaluation set** (`apps/api/test/analyst/eval/`): ≥ 150 questions
  across 10 fixture datasets with expected numeric answers; CI runs a subset
  nightly with a fixed model; pass threshold ≥ 95 % exact numeric match,
  0 ungrounded numbers.
- **Trajectory tests** (LangGraph): assert tool sequence and state transitions
  for canonical intents; interrupts fire for ambiguous prompts.
- **Safety tests**: SQL injection/DDL attempts rejected; sandbox escapes
  (network, filesystem, fork bombs) contained; cross-tenant dataset access
  denied.
- **Latency budgets**: first token < 2 s; simple SQL answer < 8 s p95;
  Python step < 60 s default (configurable per plan).
- **Cost tracking**: every run records tokens, provider, and sandbox seconds;
  budget interrupt when a session exceeds plan limits.

---

## 5. Delivery sequence summary

| Phase | Analyst scope |
|-------|---------------|
| P2 | v1: LangGraph core, SQL/stats/chart/transform/dashboard tools, clarifications, sessions, model choice, native charts, add-to-dashboard |
| P3 | Python sandbox, statistical tests, forecasting, ML training, show/edit code, notebooks export, report/PPTX/XLSX deliverables, image analysis |
| P4 | v2: multi-table auto joins, recipes (cohort/funnel/RFM/driver decomposition), memory, branching/sharing, workflows + scheduling + alerts, connectors via MCP, R (optional), animations (optional), reasoning modes |
| P5 | Desktop: same graph running against local DuckDB with cloud or local models; local Python sandbox |
| P6 | Teams, API, quotas/billing, data stories (optional), evaluation at scale |
