# Phase 3 — Deliverables, Email, Code Execution, Scale-out (Months 13–18)

**Theme:** DocDash starts *producing work*: PDF reports, Excel workbooks, and
PowerPoint decks generated from real analytical results; email becomes a
first-class delivery and task channel; the Analyst gains a sandboxed Python
engine (statistics, forecasting, ML, custom charts, notebooks); the platform
scales out on AWS with IaC, autoscaling, and secrets management.

## Entry state (from Phase 2)

Studio v2 with `DashboardSpec`, Analyst v1 graph + tools, Datahouse v2
(transforms, lineage), a validated Power BI PBIP path (PBIX only if feasibility
was proven), Artifacts, Tasks, ECS
staging/prod (fixed capacity).

## Exit criteria

1. `ReportSpec v1` → **PDF, XLSX, PPTX** renderers produce deliverables that
   open cleanly in Acrobat/Excel/PowerPoint; deliverable tests parse the files
   and assert content; stored as Artifacts in projects.
2. Analyst can **draft a report/deck/workbook** from a session; Studio can
   export a dashboard as a PPTX deck (native slides, not screenshots) and a
   PDF report.
3. **Email**: outbound delivery of any Artifact/dashboard export with
   templates, recipients, history; connected mailboxes (Gmail/Outlook) send
   on behalf of the user; scheduled sends; inbound email requests create Tasks
   and reply with results; all delivery status tracked.
4. **Python sandbox** executes untrusted code with CPU/memory/time/network
   limits; Analyst parity rows B4, B6, B7, B11, C1, C3–C5, D3 delivered;
   golden eval ≥ 150 questions, ≥ 95 % numeric match.
5. Infrastructure: Terraform-managed ECS autoscaling for API and per-queue
   workers, ALB + Cloudflare, Secrets Manager, S3 lifecycle, load test proving
   the **Phase 3 capacity target (500 concurrent, 150 RPS, 20 GB/day)** with
   p95 API < 400 ms on non-AI routes; legacy unversioned routes removed.
6. Regression + e2e suites green, including deliverable tests.

---

## Epics

### E3.1 — Document generation engine: ReportSpec + renderers (XL)

Tasks
- [ ] `ReportSpec v1` (`packages/core`): document metadata, sections,
      blocks (heading, paragraph/markdown, KPI row, table from query, chart
      from `DashboardSpec` visual, image, page break, appendix), theme
      (brand colors, logo, fonts), data bindings (`DatasetRef` + SQL/visual)
      resolved at render time by the same query compiler as Studio.
- [ ] `packages/docgen`:
      - **PDF**: HTML template (React-to-static) rendered by headless Chromium
        (Playwright) in the worker; charts rendered by the visuals package to
        SVG; page headers/footers, TOC, numbered figures.
      - **XLSX** (`exceljs`): sheets per section, native tables, number
        formats, native Excel charts for supported types, frozen headers,
        formulas for totals where applicable, data sheets with raw results.
      - **PPTX** (`pptxgenjs`): layout templates (title, KPI grid, chart +
        bullets, table, two-column, appendix), native PPTX charts where the
        type maps, SVG/PNG fallback otherwise, speaker notes from narrative.
- [ ] Render as BullMQ `docgen` jobs; Artifacts with checksum/expiry;
      preview thumbnails (first page) for the UI.
- [ ] Templates library: executive summary, monthly performance, variance
      report, dataset profile report, analyst session export; workspace
      custom templates (theme + section order).
- [ ] Deliverable tests: parse PDFs (`pdf-parse`), XLSX (`exceljs`), PPTX
      (unzip + XML assertions) to verify titles, numbers, chart counts.

Decisions: ADR-0016 ReportSpec; ADR-0017 renderer stack.

Dependencies: Phase 2 E2.1, E2.4.

---

### E3.2 — Report composition from Analyst and Studio (L)

Tasks
- [ ] Analyst tool `report_draft`: session → `ReportSpec` (LLM writes
      narrative blocks only from grounded results; tables/charts are
      references to step results); user edits outline before rendering.
- [ ] Studio → "Export as deck/report": dashboard pages → slides/sections
      with native charts and KPI grids; narrative optional via Analyst.
- [ ] Report editor UI (outline, block reorder, text edit, theme pick,
      format choice, render, preview, download, "send via…" entry point).
- [ ] Reports listed per project; re-render on new dataset version with diff
      of key numbers.

Dependencies: E3.1, Phase 2 E2.2.

---

### E3.3 — Python sandbox and code-backed analysis (XL)

Tasks
- [ ] Sandbox executor (ADR-0018): isolated container per execution on
      **ECS Fargate ephemeral tasks** (or Firecracker/gVisor-based runner if
      self-hosted) with no outbound network by default, read-only image,
      CPU/memory/time limits, scratch volume; inputs mounted as Parquet
      (signed URLs fetched by a trusted init step); outputs (stdout, JSON
      tables, PNG/SVG/HTML figures, files) collected to S3. Warm pool for
      latency. Evaluate a managed alternative (e.g. E2B) as a fallback and
      record the choice.
- [ ] Base image: Python 3.12, pandas, polars, numpy, scipy, statsmodels,
      scikit-learn, xgboost, lightgbm, statsforecast, matplotlib, seaborn,
      plotly, duckdb, openpyxl; package allowlist for on-demand installs.
- [ ] Analyst tools: `python_exec` (code generation with dataset handles
      preloaded as DataFrames, auto-retry on exceptions with traceback
      context, output capture), `stats_test` (t-test/ANOVA/chi-square/
      regression with assumptions report), `image_analyze` (vision model +
      table extraction from images/PDF pages into Datahouse datasets).
- [ ] Notebook UX: code cells shown per step, editable, re-runnable; export
      `.py` and `.ipynb`; cell outputs become Artifacts; "explain this code".
- [ ] Python-rendered charts shown inline; convertible to native visuals when
      a mapping exists.
- [ ] Security tests: network egress blocked, filesystem escape blocked,
      resource bombs killed, tenant isolation of mounted data, secrets never
      present in the sandbox env.

Dependencies: Phase 2 E2.2; E3.7 (infra for Fargate tasks).

---

### E3.4 — Forecasting and ML in natural language (L)

Tasks
- [ ] `forecast` tool: series detection, frequency inference, ETS/ARIMA/
      Theta via statsforecast, prediction intervals, rolling backtest with
      MAPE/sMAPE, holiday/regressor options; results stored as a dataset
      version (forecast table) and chart.
- [ ] `ml_train`/`ml_predict`: classification/regression/clustering with
      auto preprocessing, CV metrics, feature importance, confusion matrix,
      model artifact (pickle + metadata) saved to project; predictions can be
      materialized as a new dataset version.
- [ ] Guardrails: data leakage checks, minimum sample sizes, clear "this is a
      model estimate" labelling in outputs and reports.
- [ ] Eval additions: forecasting/ML question sets with tolerance bands.

Dependencies: E3.3.

---

### E3.5 — Email channel: delivery, connected mailboxes, scheduling (XL)

Tasks
- [ ] `EmailProvider` abstraction: transactional provider (AWS SES primary;
      Resend/Postmark adapter) for system sends; **connected mailboxes** via
      Gmail API and Microsoft Graph OAuth (send-as-user, token refresh,
      revocation), stored in Secrets Manager/KMS-encrypted fields.
- [ ] Delivery model: `Delivery { taskId, channel: email, recipients,
      subject, bodyTemplate, attachments: Artifact[], links, status,
      providerMessageId, events[] }`; webhooks for bounce/complaint/open
      where available; retry policy; suppression list.
- [ ] Attachments vs. links: attach ≤ 20 MB; otherwise presigned links with
      expiry and optional access code; dashboard links to workspace-internal
      pages.
- [ ] Templates: report email, dashboard share, scheduled summary, task
      completion, anomaly alert; MJML/React Email with brand theme.
- [ ] Scheduling: BullMQ repeatables with time zones; "send latest report every
      Monday 8:00" = Task template + schedule + delivery; schedule management
      UI; pause/resume; run history.
- [ ] **Inbound email task execution**: SES receipt rule → S3 → `inbound`
      queue; sender verification (linked address + signed reply tokens),
      attachment ingestion into Datahouse, intent parsing by a small LangGraph
      router that maps to existing Task types (analyze, report, dashboard,
      send existing artifact); confirmation reply for sensitive actions
      (sending to new external recipients); result reply with
      attachment/link; full audit trail.
- [ ] UI: "Send via email" everywhere an Artifact/dashboard appears;
      Integrations → Email (connect accounts, defaults, signatures); Delivery
      history page.

Decisions: ADR-0019 email architecture; ADR-0020 inbound task router shared
with WhatsApp (Phase 4).

Tests / acceptance
- Integration tests against SES sandbox and mocked Gmail/Graph; inbound
  end-to-end on staging (send email → report returned); scheduled send fires
  in correct TZ; delivery history complete.

Dependencies: E3.1, Phase 1 Tasks/Artifacts.

---

### E3.6 — Platform scale-out (L)

Tasks
- [ ] ECS autoscaling policies: API on ALB request count/CPU; workers on
      queue depth per queue (CloudWatch custom metric from BullMQ); min/max
      per environment.
- [ ] Separate worker services per queue class: `ingest`, `ai`, `docgen`,
      `powerbi`, `sandbox-control`, `delivery`, `maintenance`.
- [ ] Redis: ElastiCache with replication; BullMQ connection tuning; cache
      namespaces + TTLs; stampede protection for query cache.
- [ ] MongoDB: index audit, slow query log, Atlas tier plan; read preferences
      for list endpoints; archival of old `Usage` rows.
- [ ] S3 lifecycle: uploads 90 d, scratch 1 d, artifacts per plan, Parquet
      versions per retention policy; Intelligent-Tiering for cold data.
- [ ] Cloudflare: caching for web assets, WAF rules, bot protection, rate
      limiting at edge for auth endpoints.
- [ ] Load testing (k6) scenarios: browse, upload+ingest, instant dashboard,
      analyst SQL question, docgen; targets per README §6 Phase 3 row; results
      in `docs/benchmarks/load-p3.md`.
- [ ] Remove unversioned `/api/*` aliases (deprecation announced in Phase 1).

Dependencies: Phase 1 E1.10.

---

### E3.7 — Security and operations maturity (M)

Tasks
- [ ] AWS Secrets Manager/KMS for all secrets; rotation runbook; no secrets
      in task definitions.
- [ ] Audit log (`AuditEvent`): auth events, data access exports, deliveries,
      sharing, destructive actions; queryable by workspace admins.
- [ ] Tenant isolation test suite (automated cross-tenant probes on every
      resource type) in CI.
- [ ] SSRF guard library used by email links, connectors, MCP, webhooks
      (DNS pinning, private range blocks, redirect re-validation).
- [ ] Backup/restore drill (Atlas + S3) quarterly; DR runbook; RPO/RTO
      documented.
- [ ] Dependency scanning (npm audit/Snyk), container scanning, SBOM.

Dependencies: E3.6.

---

### E3.8 — Domain event bus and internal eventing (M)

Per [ARCHITECTURE-SAAS.md](../ARCHITECTURE-SAAS.md) §4.3.

Tasks
- [ ] Outbox collection + relay worker → EventBridge bus (`docdash.<env>`);
      event schemas registered (`dataset.version.created`, `task.*`,
      `artifact.created`, `delivery.*`, `dashboard.updated`).
- [ ] Consumers: cache invalidation, lineage impact, notifications, usage
      metering, (later) webhooks/monitors; idempotent handlers with dedupe.
- [ ] Event replay tooling for backfills; dead-letter alarms.

Milestone: 3.A. Dependencies: Phase 1 E1.4.

---

### E3.9 — Delivery platform: flags, canary, preview environments (M)

Tasks
- [ ] OpenFeature-based flag service with per-org/per-workspace targeting,
      kill switches, audit of flag changes; SDKs for api/worker/web/desktop.
- [ ] Canary deploys via weighted ALB target groups (10 % → 50 % → 100 %)
      with automated rollback on error-rate/latency burn; migration
      expand/contract checks in CI.
- [ ] Preview environments per PR for web (pointing at staging API) and
      ephemeral API stacks for integration e2e.
- [ ] Release notes automation and in-app "what's new".

Milestone: 3.B. Dependencies: Phase 1 E1.10.

---

### E3.10 — Data quality rules and dataset expectations (M)

Tasks
- [ ] `Expectation` model per dataset (not-null, unique, range, regex, set
      membership, freshness, row-count delta, referential integrity across
      relationships) compiled to DuckDB checks; proposed automatically from
      profiles; user-approved.
- [ ] Runs on every new version and on schedule; results on the dataset page
      and as events (feeding monitors in P4); block or warn policies for
      downstream Tasks (e.g. do not send a scheduled report on failed
      freshness).
- [ ] Analyst and Report composer surface quality caveats in narratives.

Milestone: 3.B–3.C. Dependencies: Phase 2 E2.4, E3.8.

---

### E3.11 — Realtime service split and connection scaling (S)

Tasks
- [ ] Move SSE/WebSocket fan-out to its own ECS service subscribed to Redis;
      sticky-free; connection budget per user; graceful drain on deploy.
- [ ] Load test 20k concurrent SSE connections across 4 tasks.

Milestone: 3.C. Dependencies: E3.6.

---

### E3.12 — Key management, credential vault, rotation (M)

Per [DATA-PROTECTION-ENCRYPTION.md](../DATA-PROTECTION-ENCRYPTION.md) §3.2, §5.

Tasks
- [ ] Credential vault on top of `CryptoService`: per-record DEKs for
      connector credentials, Gmail/Graph mailbox tokens, SMTP creds, webhook
      secrets; blind indexes (HMAC) where lookup is needed; decrypt only in
      the owning worker; access audited.
- [ ] Rotation automation: CMK annual rotation + DEK re-wrap job in the
      `maintenance` queue; multi-key decrypt window; API key/webhook secret
      rotation UI; emergency rotation runbook (≤ 4 h) rehearsed once.
- [ ] Sandbox data handling: presigned inputs ≤ 15 min, encrypted scratch,
      wipe-on-exit verified; no secrets in sandbox env (test).
- [ ] Backup encryption drill: restore Atlas + S3 into an isolated account
      and verify decrypt path; document RPO/RTO with encryption in the loop.
- [ ] Security headers/CSP audit for web and artifact-serving paths; signed
      artifact URLs via `signing` CMK.

Milestone: 3.B–3.C. Dependencies: Phase 1 E1.15, E3.5, E3.7.

---

## Milestones

| Increment | Months | Demo |
|-----------|--------|------|
| 3.A | 13–14 | ReportSpec + PDF/XLSX/PPTX renderers; deliverable tests; sandbox executor MVP running `python_exec` on staging |
| 3.B | 15–16 | Analyst report drafting, notebooks, stats tests, forecasting/ML; outbound email + connected mailboxes + schedules |
| 3.C | 17–18 | Inbound email tasks; autoscaling + load test target met; secrets/audit; eval ≥ 95 %; Phase 3 exit review |

## Dependencies graph

```text
P2 → E3.1 → E3.2
P2 → E3.3 → E3.4
E3.1 → E3.5
P1 infra → E3.6 → E3.7 ; E3.6 → E3.3 (Fargate tasks)
```

## Risks and mitigations

| Risk | Mitigation |
|------|-----------|
| Sandbox cold-start latency (Fargate 20–60 s) | Warm pool of pre-started tasks; batch short cells; show progress; managed fallback evaluated |
| Native PPTX/XLSX charts limited vs. 42 visuals | Map the top 15 types natively; SVG/PNG fallback for the rest; document the mapping |
| Gmail/Graph OAuth verification & restricted scopes | Start verification process in month 13; SES system sender always available |
| Inbound email abuse/spoofing | DKIM/SPF/DMARC checks, linked-address allowlist, signed reply tokens, rate limits |
| Load-test reveals Mongo hot spots | Index work in E3.6; Postgres evaluation ADR scheduled in Phase 4 |

## Deferred

WhatsApp, unified Task intent router UI, MCP server/client, multi-table
auto-joins, memory, workflows, desktop, orgs/RBAC/billing.

## Progress tracker

| Epic | Status | Notes |
|------|--------|-------|
| E3.1 Docgen engine | pending | |
| E3.2 Report composition | pending | |
| E3.3 Python sandbox | pending | |
| E3.4 Forecasting & ML | pending | |
| E3.5 Email channel | pending | |
| E3.6 Scale-out | pending | |
| E3.7 Security/ops | pending | |
| E3.8 Domain event bus | pending | |
| E3.9 Flags, canary, previews | pending | |
| E3.10 Data quality expectations | pending | |
| E3.11 Realtime service split | pending | |
| E3.12 Key management, vault, rotation | pending | |

## Handoff to Phase 4

Phase 4 assumes: renderers + ReportSpec, sandbox tools, email delivery and the
inbound task router (to be generalized), autoscaled infra with per-queue
workers, audit log, SSRF guard library.
