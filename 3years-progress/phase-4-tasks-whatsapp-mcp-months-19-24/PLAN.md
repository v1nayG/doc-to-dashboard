# Phase 4 — Delegation & Openness: Tasks, WhatsApp, MCP, Analyst v2 (Months 19–24)

**Theme:** Users delegate work to DocDash from anywhere. One Task execution
layer serves web, email, and WhatsApp; DocDash becomes an MCP server (other
AI apps use it) and an MCP client (it reaches databases, files, SaaS); the
Datahouse gains a semantic/metrics layer shared by Studio, Analyst, and Power
BI; the Analyst reaches v2 (multi-table reasoning, recipes, memory, workflows,
alerts, connectors). Capacity validated for the **60–70k MAU** target.

## Entry state (from Phase 3)

Deliverable renderers, email channel with inbound router, Python sandbox,
forecasting/ML, autoscaled ECS with per-queue workers, audit log, SSRF guard.

## Exit criteria

1. **Task layer v1**: every long-running or delegated action (analyze,
   dashboard, report, Power BI export, send, schedule, monitor) is a `Task`
   with a unified intent router, confirmation policy, status timeline,
   artifacts, and deliveries; identical behaviour from web, email, WhatsApp.
2. **WhatsApp** (Meta Cloud API): linked numbers, text + file requests,
   progress and completion messages, document delivery, scheduled reports,
   anomaly alerts, confirmations for sensitive actions; passes Meta app review
   for required templates.
3. **MCP server**: external MCP clients discover datasets, read schemas, run
   read-only queries/analytics, fetch dashboards and reports within OAuth
   scopes; audited; rate-limited; destructive operations require confirmation.
4. **MCP client + connectors**: connect PostgreSQL, MySQL, BigQuery,
   Snowflake, Google Sheets, S3/SharePoint files via MCP servers or native
   connectors; results materialize as Datahouse datasets with refresh
   schedules; Analyst uses them as tools.
5. **Semantic layer**: workspace metrics (name, expression, grain, format,
   owner) defined once, used by Studio KPIs, Analyst answers, Power BI DAX
   generation, and report bindings.
6. **Analyst v2**: parity rows A3 (auto joins), A5 (branch/share), A6 memory,
   B9–B10 recipes, E4 workflows, E5 alerts, F1 reasoning modes; eval ≥ 200
   questions incl. multi-table, ≥ 95 %.
7. Load test at **3,000 concurrent / 900 RPS / 150 GB/day** passes; Postgres
   evaluation ADR decided and executed if accepted.

---

## Epics

### E4.1 — Unified Task execution layer (L)

Tasks
- [ ] Generalize Phase 1 `Task` into `Task v1`: `type` registry (analyze,
      build_dashboard, generate_report, export_powerbi, send_artifact,
      schedule, monitor, transform_dataset, connector_sync), `origin`
      (web | email | whatsapp | api | schedule | mcp), `requiresConfirmation`
      + `confirmedBy`, `deliveries[]`, `artifacts[]`, timeline events.
- [ ] Intent router (LangGraph, shared): message/email/web command →
      candidate Task(s) with parameters; resolves dataset/dashboard references
      by name/recency; asks for missing info via the originating channel.
- [ ] Confirmation policy engine: sensitive = external recipients, data
      deletion, connector writes, sharing outside workspace, spend above
      threshold; channel-specific confirmation UX.
- [ ] Delivery adapters interface (`web`, `email`, `whatsapp`, later
      `slack/teams`): same `Deliver(artifact|message, target)` contract;
      status events unified.
- [ ] Task Center UI: all tasks across channels, filters, retry/cancel,
      timeline, artifacts, deliveries; notifications bell + SSE.
- [ ] Public task API `/api/v1/tasks` (create, status, cancel) with API
      keys per workspace (foundation for Phase 6 public API).

Decisions: ADR-0021 Task v1 and intent router; ADR-0022 confirmation policy.

Tests / acceptance
- Same request via web, email, WhatsApp yields identical Task records and
  artifacts (contract test); confirmation blocks sensitive sends until
  approved; Task Center e2e.

Dependencies: Phase 3 E3.5 (inbound router to generalize).

---

### E4.2 — WhatsApp channel (XL)

Tasks
- [ ] Meta WhatsApp Cloud API integration: business account, webhook
      verification, message receipt (text, documents, images, audio →
      transcription optional), send text/documents/templates; media upload
      and download with virus/type checks → Datahouse ingestion.
- [ ] Identity: link phone number via OTP from web; per-number workspace
      mapping; unlink; privacy notice; opt-in records.
- [ ] Conversation state (24-hour session window rules); template messages
      for out-of-window notifications (task completed, scheduled report,
      anomaly alert) submitted for Meta approval.
- [ ] Message → intent router (E4.1); progress updates throttled; results as
      documents (≤ 100 MB per WhatsApp limits; else link); interactive
      buttons/lists for confirmations and clarifications.
- [ ] Commands: analyze, dashboard, report, deck, excel, send existing,
      update dashboard, schedule, status, help; natural language first,
      commands as fallback.
- [ ] Integrations → WhatsApp settings; delivery history; admin controls
      (disable per workspace).

Tests / acceptance
- Webhook signature validation; replay protection; full flow on staging with
  a test number: "analyse this month's sales and send me a report" → PDF
  delivered; template approvals obtained.

Dependencies: E4.1.

---

### E4.3 — Workflows, schedules, and monitors (L)

Tasks
- [ ] Workflow = saved parameterized Task chain (e.g. refresh connector →
      transform → analyst recipe → report → deliver); created from an Analyst
      session ("save as workflow") or the builder UI; parameters (dataset
      version policy: latest/pinned, date ranges, recipients).
- [ ] Scheduler: cron + time zones (BullMQ repeatables), run history,
      failure alerts, manual run, pause.
- [ ] Monitors: metric threshold / anomaly monitors over datasets or metrics
      (semantic layer), evaluated on schedule or on new version; alerts via
      email/WhatsApp/web with the chart and the numbers.
- [ ] Workflow runs are Tasks (E4.1) with lineage to artifacts.

Dependencies: E4.1, E4.6 (metrics).

---

### E4.4 — MCP server and MCP client / connectors (XL)

**MCP server**
- [ ] `apps/api/src/mcp/server` using the official MCP SDK over Streamable
      HTTP; OAuth 2.1 authorization with scopes (`datasets:read`,
      `query:read`, `analytics:run`, `dashboards:read`, `reports:read`,
      `tasks:write`); per-token rate limits; audit.
- [ ] Tools: `list_datasets`, `get_schema`, `get_profile`, `query` (read-only
      SQL via Datahouse query API), `run_analysis` (recipe/Analyst question
      → grounded result), `list_dashboards`, `get_dashboard`,
      `list_reports`, `create_task` (confirmation required for sensitive);
      Resources: dataset previews, report PDFs (links); Prompts: analysis
      templates.
- [ ] Admin UI: enable server, issue/revoke client credentials, scopes,
      usage log.

**MCP client + connectors**
- [ ] Generalize the Power BI branch `datasets/mcpSource.js` (already a
      working MCP client: JSON-RPC `2025-06-18`, `tools/list`/`tools/call`,
      SSE result parsing, `MCP_ALLOWED_HOSTS` allowlist, private-range
      checks, redirect refusal, paged tabular extraction) into
      `ConnectorService`: MCP client (stdio for desktop later, HTTP for
      cloud) with the shared SSRF guard (adds DNS pinning); credential vault
      (KMS) per connector; capability discovery; records enter the document
      pipeline at Stage 0 as a connector source.
- [ ] Native connectors where MCP is immature: PostgreSQL, MySQL, BigQuery,
      Snowflake (read-only, query push-down to extract → Parquet), Google
      Sheets (OAuth), S3/SharePoint/OneDrive files.
- [ ] Sync as Tasks: full/incremental extraction into Datahouse versions
      with schedules; schema drift detection → lineage impact.
- [ ] Analyst tool `external_query` (through connector, cached to Datahouse);
      external MCP tools exposed to the Analyst with per-tool allowlist and
      confirmation for side effects.

Decisions: ADR-0023 MCP server auth/scopes; ADR-0024 connector architecture.

Tests / acceptance
- MCP conformance tests with reference clients (Claude Desktop/VS Code);
  scope enforcement tests; connector extraction of 10 M rows from Postgres to
  Parquet within memory limits; SSRF tests.

Dependencies: Phase 2 Datahouse, Phase 3 E3.7.

---

### E4.5 — AI Data Analyst v2 (XL)

Tasks
- [ ] Multi-table reasoning: `join_plan` tool builds join graphs from
      Datahouse relationships; SQL generation across tables; ambiguity
      interrupts ("join on customer_id or email?").
- [ ] Recipe library (deterministic, parameterized, tested): cohort,
      retention, funnel, RFM, Pareto/ABC, mix-vs-rate decomposition, variance
      bridge, YoY/QoQ with calendar, contribution analysis; invoked by the
      planner or directly from UI.
- [ ] Memory: per-workspace dataset notes (semantic descriptions, units,
      fiscal calendar, known caveats), user preferences, prior findings
      (embedded + retrievable); editable "what DocDash knows" page.
- [ ] Session branching (fork from a step), sharing within workspace,
      comments on steps.
- [ ] Reasoning modes: `fast` (single pass), `standard`, `deep` (multi-plan,
      self-critique, cross-check with alternate SQL); cost preview.
- [ ] Optional (flag): R execution in the sandbox image; animated charts
      (bar-chart race → GIF/MP4 via matplotlib/ffmpeg).
- [ ] Eval expansion to ≥ 200 questions incl. multi-table and recipes;
      adversarial set (ambiguous, trick, leakage prompts).

Dependencies: Phase 3 E3.3, E4.6.

---

### E4.6 — Semantic layer and metrics store (L)

Tasks
- [ ] `Metric { name, description, datasetRef or model, expression (DSL
      compiling to SQL and to DAX), grain, filters, format, owner, tags,
      version }`; `Dimension` definitions; certified flag.
- [ ] Metric editor UI with live validation; auto-proposed metrics from
      Instant Dashboard and Analyst (require user approval to certify).
- [ ] Consumers: Studio KPIs/visuals bind to metrics; Analyst `stats`/SQL
      prefer certified metrics and cite them; Power BI emits measures from
      the same expressions (DAX compiler with tests); ReportSpec bindings.
- [ ] Metric lineage and impact on dataset version changes.

Decisions: ADR-0025 metric expression DSL (SQL + DAX targets).

Dependencies: Phase 2 E2.4.

---

### E4.7 — Data platform scaling and Postgres decision (L)

Tasks
- [ ] Postgres evaluation (ADR-0026): model workspace/project/task/metric
      metadata relationally vs. staying on Mongo; criteria: transactional
      integrity across Task/Artifact/Delivery, query patterns, ops cost.
      If accepted: dual-write migration plan for metadata collections
      (documents/vectors stay in Mongo/vector store).
- [ ] DuckDB query service: pooled engines per worker, concurrency limits,
      result cache in S3 for large results, query queueing with fairness per
      workspace.
- [ ] Parquet layout optimization: row-group sizing, partitioning of large
      datasets by date, statistics for pruning; compaction job.
- [ ] Vector store: consolidate on Qdrant (managed) or Atlas; remove Vectra
      from production paths.
- [ ] Load test to Phase 4 target; capacity report.

Dependencies: Phase 3 E3.6.

---

### E4.8 — Web: Task Center, Integrations, Metrics, Connectors (L)

Tasks
- [ ] Task Center, Integrations hub (Email, WhatsApp, MCP server, Connectors),
      Metrics catalog/editor, Workflow builder, Monitors, Analyst v2 UX
      (branching, memory page, recipes gallery, reasoning mode).
- [ ] Finish TypeScript migration of `apps/web` (100 %); component library
      coverage; design QA pass across all areas; i18n scaffolding (en first).

Dependencies: E4.1–E4.6.

---

### E4.9 — API gateway tier and public-surface protection (M)

Per [ARCHITECTURE-SAAS.md](../ARCHITECTURE-SAAS.md) §2.1 (ADR-0037).

Tasks
- [ ] AWS HTTP API Gateway in front of the public API (`/api/v1` for API
      keys) and the MCP server: JWT/JWKS authorizer, usage plans + API keys,
      per-key throttling, request validation from OpenAPI, access logs to the
      observability stack; first-party web traffic stays on ALB.
- [ ] Cloudflare: WAF custom rules for public API/MCP/webhooks, bot
      management, edge rate limits per path class; Cloudflare Worker for JWT
      pre-validation and (prep) tenant-region routing header.
- [ ] Egress NAT with static IPs for connectors + published allowlist docs.

Milestone: 4.A. Dependencies: Phase 3 E3.6.

---

### E4.10 — Collaboration v2: real-time co-editing, presence, mentions (L)

Tasks
- [ ] Yjs-based CRDT layer for `DashboardSpec` and `ReportSpec` editing;
      awareness/presence cursors; conflict-free offline edits (desktop later);
      persistence to Mongo snapshots + update log; permission-aware sync
      server inside the realtime service.
- [ ] Comments v2: anchored to visuals/blocks/steps; mentions; resolve;
      email/WhatsApp notification routing via the Task delivery adapters.
- [ ] Version history with named checkpoints and restore for dashboards and
      reports.

Milestone: 4.B–4.C. Dependencies: Phase 3 E3.11, E4.1.

---

### E4.11 — Unified notifications and activity (M)

Tasks
- [ ] Notification preferences per event type × channel (in-app, email,
      WhatsApp); daily/weekly digests; quiet hours; org defaults.
- [ ] Activity feed across project/workspace driven by domain events;
      search/filter.

Milestone: 4.B. Dependencies: Phase 3 E3.8, E4.1.

---

### E4.12 — Mobile-responsive viewer and approvals (PWA) (M)

Tasks
- [ ] Responsive view-only dashboards, Analyst chat (ask/read), Task Center,
      approvals/confirmations, notifications; installable PWA with push
      (Web Push) for task completion and confirmations.
- [ ] Performance budget for mobile; offline shell.

Milestone: 4.C. Dependencies: E4.1, E4.11.

---

## Milestones

| Increment | Months | Demo |
|-----------|--------|------|
| 4.A | 19–20 | Task v1 + intent router + Task Center; metrics store; MCP server read-only tools; connectors MVP (Postgres, Sheets) |
| 4.B | 21–22 | WhatsApp end-to-end; workflows + schedules + monitors; Analyst multi-table + recipes + memory |
| 4.C | 23–24 | MCP client tools in Analyst; reasoning modes; Postgres decision executed; 60–70k capacity load test; Phase 4 exit review |

## Dependencies graph

```text
P3 → E4.1 → E4.2
E4.1 + E4.6 → E4.3
P3 → E4.4 ; P3 → E4.6 → E4.5
P3 infra → E4.7
E4.1..E4.6 → E4.8
```

## Risks and mitigations

| Risk | Mitigation |
|------|-----------|
| Meta WhatsApp approval/template delays | Start business verification in month 19; design flows that work with session messages first |
| MCP spec evolution | Pin SDK; conformance tests; feature-flag server |
| Connector credential security | KMS envelope encryption, least-privilege DB users documented, read-only enforcement, audit |
| Postgres migration risk | Only metadata; dual-write + backfill + cutover with rollback; or decide to stay on Mongo with evidence |
| Analyst complexity/cost growth | Reasoning modes with budgets; recipes make common analyses deterministic and cheap |

## Deferred

Desktop app, orgs/RBAC/SSO, billing, service extraction, multi-region.

## Progress tracker

| Epic | Status | Notes |
|------|--------|-------|
| E4.1 Task layer | pending | |
| E4.2 WhatsApp | pending | |
| E4.3 Workflows/monitors | pending | |
| E4.4 MCP server + client/connectors | pending | |
| E4.5 Analyst v2 | pending | |
| E4.6 Semantic layer | pending | |
| E4.7 Data platform scaling | pending | |
| E4.8 Web | pending | |
| E4.9 API gateway tier | pending | |
| E4.10 Collaboration v2 (CRDT) | pending | |
| E4.11 Notifications & activity | pending | |
| E4.12 Mobile PWA viewer/approvals | pending | |

## Handoff to Phase 5

Phase 5 assumes: `packages/core` (specs, transforms, metrics DSL),
`packages/visuals`, `packages/powerbi`, `packages/docgen` are framework-
agnostic and tested, so the desktop app can reuse them; the Analyst graph can
run with a pluggable execution backend (cloud DuckDB service vs. local).
