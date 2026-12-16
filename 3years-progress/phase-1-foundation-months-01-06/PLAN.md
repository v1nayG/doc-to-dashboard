# Phase 1 — Foundation (Months 01–06)

**Theme:** Turn the current app into a modular, observable, queue-backed
platform with a real data foundation (Datahouse v1), without breaking the
features users already have. Merge the Power BI branch into `main` behind a
flag and make its output verifiably open in Power BI Desktop.

**Why first:** Every later capability (Analyst, Studio v2, documents, email,
WhatsApp, MCP, desktop) needs durable jobs, object storage, versioned datasets,
a typed API boundary, CI, and observability. Building features on the current
in-memory/local-disk design would have to be redone.

## Entry state

See [README §2](../README.md#2-verified-baseline-state-of-the-repository-at-planning-time).
Key constraints: 5 × 20 MB uploads, 2 MB JSON, in-process queues, local disk
uploads and vector index, no CI, `App.jsx`-centric frontend, Power BI pipeline
isolated on `PowerBIexpt` producing an unvalidated PBIP ZIP.

## Exit criteria (all must be true)

1. `main` builds and deploys API + worker + web from CI; all tests green; lint
   clean (frontend lint failures fixed, not ignored).
2. Uploads stream to object storage (S3 in prod, MinIO locally); a single
   **1 GB CSV** and a **200 MB XLSX** can be ingested into Datahouse v1 through
   the queue without the API process exceeding 512 MB RSS.
3. All long-running work (extraction, AI dashboard generation, Power BI export)
   runs in BullMQ workers; API restarts do not lose jobs; job status is
   queryable by owner.
4. Datahouse v1: every upload produces `Dataset`, `DatasetVersion` (Parquet in
   S3), `Schema`, `Profile`; dashboards reference `DatasetRef`.
5. Power BI code merged to `main` behind `FEATURE_POWERBI`; a generated PBIP
   for three reference datasets opens in Power BI Desktop on Windows with data,
   relationships, calendar, and visuals rendering (manual QA checklist signed
   off and recorded with screenshots in `docs/qa/powerbi/`).
6. Observability baseline live: structured logs, traces, error tracking, queue
   dashboard, AI cost per request.
7. New web app shell with navigation for Projects, Datahouse, Dashboards,
   Power BI, Chat, Settings; existing flows reachable and unchanged in behaviour.
8. Regression checklist (§6) passes on staging.

---

## Epics

### E1.1 — Repository, tooling, CI (complexity M)

**Why:** No CI exists; lint is red; no standard way to run the whole stack.

Tasks
- [ ] Add pnpm workspaces: `apps/web` (move `Frontend/`), `apps/api`
      (move `backend/`), `packages/` (empty scaffolds for `core`, `visuals`,
      `powerbi`, `ui`). Keep git history (`git mv`).
- [ ] Root `tsconfig.base.json`, `allowJs: true`, path aliases; TypeScript
      added to api and web without converting existing files yet.
- [ ] Fix all frontend ESLint failures; add `eslint` + `prettier` for api.
- [ ] `docker-compose.dev.yml`: MongoDB, Redis, MinIO, Qdrant (optional),
      api, worker, web.
- [ ] GitHub Actions: `ci.yml` (install, lint, typecheck, unit, integration
      with service containers, web build), `deploy-staging.yml` on `main`,
      `deploy-prod.yml` on tag.
- [ ] `CONTRIBUTING.md`: branch naming, commit style, ADR process, how to run
      locally.

Decisions (write ADRs)
- ADR-0001 Monorepo with pnpm workspaces (vs. separate repos).
- ADR-0002 Incremental TypeScript adoption (`allowJs`, convert-on-touch).

Tests / acceptance
- CI green on a PR that touches api, web, and a package.
- `pnpm dev` starts the full stack locally in < 2 minutes on Windows and Linux.

Dependencies: none.

---

### E1.2 — API hardening: versioning, validation, errors, config (complexity M)

Tasks
- [ ] Mount all routes under `/api/v1`; keep `/api/*` aliases with
      `Deprecation` header (removal scheduled Phase 3).
- [ ] zod schemas for every request body/query/params; shared
      `validate(schema)` middleware; shared error envelope
      `{ error: { code, message, requestId, details? } }`.
- [ ] Central `AppError` hierarchy (`ValidationError`, `NotFound`,
      `Forbidden`, `RateLimited`, `UpstreamAI`, `JobFailed`); one error
      handler; no `res.status(500).json({error: err.message})` left in
      controllers.
- [ ] Typed config module (`config.ts`) validated at boot with zod; remove
      `dns.setServers` hard-coding (make it `DNS_SERVERS` opt-in).
- [ ] Authorization helper `assertOwnership(resource, user)` used by all
      history/insights/datahouse handlers; add `workspaceId` to JWT claims
      (single default workspace per user in Phase 1 — see E1.5).
- [ ] OpenAPI 3.1 generated from zod (`zod-to-openapi`); served at
      `/api/v1/openapi.json`; Swagger UI in non-prod.

Tests / acceptance
- Contract tests for every v1 route (happy path + validation failure).
- No route returns a non-envelope error (test iterates OpenAPI paths).

Dependencies: E1.1.

---

### E1.3 — Object storage and streaming uploads (complexity L)

**Why:** Local disk is incompatible with multiple instances, large files, and
workers. This epic lifts upload limits safely.

Tasks
- [ ] `StorageService` interface (`putStream`, `getStream`, `presignUpload`,
      `presignDownload`, `delete`, `head`) with S3 driver (AWS SDK v3) and
      local-FS driver for tests; MinIO used in dev/CI.
- [ ] Direct-to-S3 multipart uploads from the browser via presigned URLs:
      `POST /api/v1/uploads/init` → parts → `POST /complete`. Server never
      buffers file bodies. Limits by plan (default: **20 files, 2 GB each**).
- [ ] Virus/type sniffing on completion (magic bytes, not extension only);
      quarantine bucket prefix for rejected files.
- [ ] Rewrite `ocrService` extractors to accept streams/paths downloaded by the
      worker to scratch disk with cleanup; XLSX/CSV go to the Datahouse ingest
      path (E1.5) instead of in-memory `xlsx` for large files.
- [ ] Move Vectra index directory to a worker-local cache hydrated from Mongo;
      production vector driver defaults to Qdrant or Atlas (config choice).
- [ ] Frontend `UploadZone` → resumable multipart with per-file progress,
      retry, cancel; shows plan limits.
- [ ] Legacy `backend/uploads/` removed; migration script moves nothing (files
      were temporary) but deletes stale directory on deploy.

Decisions
- ADR-0003 S3 as source of truth for files; Parquet for tabular versions.
- ADR-0004 Browser-direct multipart upload with presigned URLs.

Tests / acceptance
- Integration test uploads a 1 GB generated CSV through MinIO with the API
  RSS asserted < 512 MB (measured via `/metrics`).
- Presigned URLs are scoped to `workspaceId/userId` prefixes; cross-tenant
  access test fails with 403.

Dependencies: E1.1, E1.2.

---

### E1.4 — Durable background processing with BullMQ (complexity L)

Tasks
- [ ] Redis + BullMQ; queues: `ingest`, `ai`, `powerbi-export`, `maintenance`.
      Separate `apps/worker` entrypoint; per-queue concurrency via env.
- [ ] `Task` model in MongoDB (`type`, `ownerId`, `workspaceId`, `status`,
      `progress`, `input`, `result`, `error`, `artifacts[]`, `attempts`,
      timestamps). BullMQ job id == Task id. This model is the seed of the
      unified Task layer in Phase 4 — keep the schema generic.
- [ ] Port `uploadDocumentsAsync` and Power BI export jobs (`exportJobs.js`)
      to BullMQ processors; delete in-memory queues.
- [ ] Retries with backoff, dead-letter queue, idempotency keys, cancellation,
      progress events published to Redis pub/sub → SSE endpoint
      `GET /api/v1/tasks/:id/events`.
- [ ] Artifact model: generated files stored in S3 with checksum, size,
      `expiresAt`; download via presigned URL; nightly `maintenance` job
      purges expired artifacts and scratch files.
- [ ] Bull Board (admin-only) and queue metrics exported to Prometheus format.
- [ ] Graceful shutdown: worker drains active jobs on SIGTERM (deploy safety).

Decisions
- ADR-0005 BullMQ on Redis as the job system; Task persisted in Mongo.

Tests / acceptance
- Kill the worker mid-job → job resumes/retries after restart; Task shows
  `attempts: 2`.
- 200 concurrent small ingest jobs complete with no cross-owner result leaks.

Dependencies: E1.1, E1.2.

---

### E1.5 — Datahouse v1: datasets, versions, schema, profile (complexity XL)

**Why:** The shared data foundation for Studio, Analyst, Power BI, documents.

Data model (MongoDB, metadata only — data lives in S3 as Parquet)
- `Workspace` (one per user in Phase 1; orgs in Phase 6), `Project`
  (groups datasets, dashboards, reports), `SourceFile` (original, immutable,
  S3 key, checksum, mime), `Dataset` (logical table; `projectId`,
  `name`, `currentVersionId`), `DatasetVersion` (`parquetKey`, `rowCount`,
  `byteSize`, `schema[]`, `profileId`, `parentVersionId`, `createdBy`,
  `transformSummary`), `Profile` (per-column stats sampled + exact counts),
  `Relationship` (from/to dataset+column, cardinality, confidence, source:
  detected | user).

Tasks
- [ ] Models + repository layer with tenant scoping baked in.
- [ ] Ingest pipeline (worker): source file → table extraction (CSV via
      streaming parser; XLSX per sheet via streaming reader; JSON/NDJSON) →
      DuckDB (`@duckdb/node-api`) `COPY ... TO parquet` → `DatasetVersion`.
      One dataset per sheet/table. Memory bounded (DuckDB `memory_limit`,
      spill to scratch disk).
- [ ] Schema inference in DuckDB (types, nullability) with a sampling-free
      final pass; user-overridable types stored on the version.
- [ ] Profiling in DuckDB: count, distinct, nulls, min/max, mean/std,
      quantiles, top-N values, date ranges, candidate keys. Exact, not sampled,
      for ≤ 50 M rows; sampled with flag beyond.
- [ ] Port relationship detection from `powerbi/relationshipDetector.js` to
      run on DuckDB (exact uniqueness, not sampled); persist `Relationship`.
- [ ] Query API: `POST /api/v1/datasets/:id/query` (read-only SQL against a
      per-request DuckDB attached to the version's Parquet; statement
      allowlist, timeout, row cap, result paging); `GET /preview`.
- [ ] PDF/DOCX/PPTX/images still flow through the existing text path, but
      extracted tables from PDFs (pdfjs text-grid heuristic) are also offered
      as datasets when confidence is high.
- [ ] `Document.dashboardData` gains `datasetRefs[]`; legacy documents keep
      working (no refs).
- [ ] Deletion cascades: dataset → versions → Parquet objects → vectors.

Decisions
- ADR-0006 DuckDB + Parquet as the analytical engine/format (vs. loading into
  Mongo or Postgres).
- ADR-0007 Datahouse model (one version chain per dataset; no in-place edits).

Tests / acceptance
- Ingest fixtures: 1 GB CSV (20 M rows), 200 MB XLSX (6 sheets), NDJSON with
  late-appearing keys, CSV with mixed date formats → correct schema, exact row
  counts, profiles; worker RSS < 1.5 GB.
- Query API rejects writes/`ATTACH`/`COPY`/`INSTALL`, enforces timeouts.
- Relationship detection reproduces Power BI branch test expectations on
  DuckDB.

Dependencies: E1.3, E1.4.

---

### E1.6 — Re-point existing dashboard generation to Datahouse (complexity M)

Implements Stages 0, 2a, 4, 5, 7 (datasets only) and the legacy adapter of
[DOCUMENT-PROCESSING-PIPELINE.md](../DOCUMENT-PROCESSING-PIPELINE.md);
non-tabular documents keep the current text path until Phase 2.
Lay the foundation for the guided build in
[USER-DIRECTED-BUILD-WORKFLOW.md](../USER-DIRECTED-BUILD-WORKFLOW.md).

Tasks
- [ ] Behind a flag, record an optional goal and source selection in a
      durable, owner-scoped build draft; provide a bounded source preview
      once Datahouse storage is available. Preserve the existing instant flow.
      Do not imply cleaning or model approvals work until Phase 2 ships them.
- [ ] For tabular uploads, `aiService.extractDashboardData` receives the
      **profile + sample rows + schema**, not the raw text dump, and the
      generated KPIs/charts carry `datasetRef` + field bindings where the model
      can bind them (fallback to current inline data otherwise).
- [ ] Deterministic KPI computation: when a KPI binds to a column/aggregate, the
      number is computed by DuckDB and overrides the LLM's value.
- [ ] Chat retrieval gains a `queryDataset` tool for numeric questions on
      tabular docs (returns DuckDB results into the synthesis step).
- [ ] Usage/cost recorded per AI call with provider/model/tokens/latency.

Tests / acceptance
- Golden tests: for three fixture datasets, every numeric KPI in the generated
  dashboard equals the DuckDB-computed value.

Dependencies: E1.5.

---

### E1.7 — Merge Power BI branch and validate in Desktop (complexity L)

Tasks
- [ ] Merge `PowerBIexpt` into `main` under `FEATURE_POWERBI`; move
      `backend/services/powerbi` → `packages/powerbi` (pure builders) +
      `apps/api/src/powerbi` (HTTP/jobs). Keep all 70 tests green.
- [ ] Replace branch-local dataset registry/staging with Datahouse datasets:
      the exporter takes `DatasetRef[]`, reads Parquet via DuckDB, writes
      staged CSV partitions (Phase 1) — removing duplicated cleaning code.
- [ ] Fix items from `incomplete.md` that are Phase-1-scoped: MCP SSRF
      (pin resolved IP, block private ranges, redirect re-validation), skipped
      source surfacing (fail the task with a report instead of silent skip),
      late JSON keys (schema from DuckDB full scan), long calendar ranges.
- [ ] Manual QA harness: `docs/qa/powerbi/CHECKLIST.md` (open PBIP in
      Desktop, confirm data load, relationships, calendar, measures, visuals,
      custom visual trust prompt) + three reference datasets + expected
      screenshots. Run on a Windows machine each release.
- [ ] Automated structural validation: TMDL parsed with `tmdl` grammar check;
      PBIR JSON validated against Microsoft's published schemas; DAX syntax
      checked with a parser (e.g. `dax-parser` or Tabular Editor CLI if
      licensed) in CI.
- [ ] Investigate and document the preloaded-PBIX strategy: ADR-0008
      compares supported engine-backed options, licensing, feasibility and
      PBIP fallback. Do not assume Fabric APIs or GUI automation can reliably
      create a preloaded PBIX; defer implementation until validated.

Tests / acceptance
- Desktop QA checklist signed off for all three reference datasets.
- CI validates TMDL/PBIR/DAX structure for every generated fixture.

Dependencies: E1.4, E1.5.

---

### E1.8 — Web app shell, routing, design tokens (complexity L)

Tasks
- [ ] `react-router` routes: `/projects`, `/projects/:id`, `/datahouse`,
      `/datasets/:id`, `/dashboards/:id`, `/powerbi`, `/chat/:id`,
      `/settings`. `App.jsx` decomposed; server state via TanStack Query;
      auth/session in context; task progress via SSE hook.
- [ ] Design tokens (color, spacing, type, radius, elevation) for dark/light;
      `packages/ui` with Button, Input, Dialog, Toast, DataTable, EmptyState,
      Skeleton, TaskProgress. Existing visual components keep their styling.
- [ ] Datahouse browser v1: project list, dataset list, dataset page with
      schema, profile cards, preview grid (virtualized), version list.
- [ ] Power BI page: pick datasets from Datahouse → export task → artifact
      download (moves modal flow from branch into its own area).
- [ ] Accessibility baseline: keyboard navigation, focus rings, ARIA on
      dialogs/menus; axe CI check on main pages.

Tests / acceptance
- Playwright e2e: login → upload → dashboard renders → chat answers → Datahouse
  shows dataset → Power BI export artifact downloads.

Dependencies: E1.2, E1.5 (for Datahouse pages).

---

### E1.9 — Observability and operations baseline (complexity M)

Tasks
- [ ] pino logger with `requestId`, `userId`, `workspaceId`, `taskId`
      bindings; redaction list; log shipping to a central store (e.g.
      CloudWatch/Grafana Loki).
- [ ] OpenTelemetry SDK: HTTP, Mongo, Redis, BullMQ, outbound fetch spans;
      exporter configurable (OTLP). Trace id in error envelope.
- [ ] Sentry (api, worker, web) with release tagging.
- [ ] `/metrics` (Prometheus): request latency histograms, queue depth, job
      durations, AI tokens/cost, DuckDB memory.
- [ ] Alerts: error rate, p95 latency, queue backlog, failed jobs, AI budget.
- [ ] Runbooks in `docs/runbooks/` (deploy, rollback, stuck queue, Redis
      failover, S3 permissions).

Tests / acceptance
- A failing job can be traced from the web UI error (requestId) → logs → trace
  → Sentry in staging.

Dependencies: E1.1.

---

### E1.10 — Staging environment and first production cut (complexity M)

Tasks
- [ ] Terraform (`infra/`): VPC, ECS Fargate services (api, worker), ALB,
      S3 buckets (uploads, artifacts, parquet) with lifecycle rules,
      ElastiCache Redis, MongoDB Atlas project (via provider), Cloudflare DNS
      + proxy, secrets in AWS Secrets Manager. Staging and prod workspaces.
- [ ] Zero-downtime deploy (rolling), DB index migration step, smoke test job.
- [ ] Backups: Atlas continuous backup; S3 versioning on artifacts; restore
      drill documented.

Tests / acceptance
- Staging deploy from CI; smoke test passes; restore drill performed once.

Dependencies: E1.4, E1.9.

---

### E1.11 — Edge, tenancy context, and API platform primitives (M)

**Why:** The SaaS conventions in [ARCHITECTURE-SAAS.md](../ARCHITECTURE-SAAS.md)
§1–2 must exist before product code multiplies.

Tasks
- [ ] Cloudflare in front of web and API: DNS, proxy, TLS 1.2+, HSTS,
      authenticated origin pulls to the ALB; static assets immutable cache.
- [ ] Tenancy context middleware (`orgId`, `workspaceId`, `userId`,
      `requestId`, `traceId`) → AsyncLocalStorage; repository base class
      injects scope into every query; CI "foreign-scope" test over all
      repository methods.
- [ ] Auth upgrade: 15-min access JWT + rotating refresh tokens in httpOnly
      cookies for web (bearer kept for API/desktop); session revocation list
      in Redis; CSRF for cookie flows.
- [ ] Idempotency-key middleware for creating POSTs; cursor pagination
      helper; Redis token-bucket rate limiter per user/workspace/route class
      replacing the in-memory limiter.
- [ ] Config-based feature flags (`FEATURE_*`) with per-workspace overrides in
      Mongo (precursor to the flag service in E3.9).

Acceptance: origin rejects non-Cloudflare traffic; foreign-scope test passes;
refresh rotation and revocation e2e; rate limits shared across API tasks.
Milestone: 1.A (edge, tenancy) / 1.B (auth, idempotency).

---

### E1.12 — Realtime events and notifications v0 (M)

Tasks
- [ ] Redis pub/sub channels `task:<id>`, `ws:<id>`; API/workers publish;
      `GET /api/v1/events` SSE multiplexing per user with resume via
      `Last-Event-ID`; heartbeat; connection limits per user.
- [ ] `Notification` model (task done/failed, share, system) with read state;
      bell UI; global task bar component from
      [UI-UX-DESIGN.md](../UI-UX-DESIGN.md) §3.
- [ ] Load test: 2,000 concurrent SSE connections on 2 API tasks.

Milestone: 1.B. Dependencies: E1.4.

---

### E1.13 — AI platform groundwork (M)

Tasks
- [ ] Provider router hardening: per-call cost/latency/tokens persisted to
      `Usage` with `workspaceId`, model class abstraction (`fast/standard/
      reasoning/vision/embedding`), response cache for deterministic prompts,
      budget check hook.
- [ ] Extract all prompts into `packages/agents/prompts/*.md` with
      front-matter ids/versions; hash recorded per call.
- [ ] Eval harness skeleton (`packages/agents/evals`) with 20 dashboard-
      extraction goldens; nightly CI job.
- [ ] ADR-0036 draft: LangSmith vs. Langfuse for AI tracing (decided in P2).

Milestone: 1.B–1.C. Dependencies: E1.6.

---

### E1.14 — Ingestion breadth and safety (M)

Tasks
- [ ] Additional tabular inputs: Parquet, TSV, gzip/zip bundles of CSVs
      (one dataset per file), very large JSON arrays via streaming parser,
      XLSX with multiple sheets → multiple datasets, Google Sheets by shared
      link (public/CSV export) as a convenience source.
- [ ] ClamAV scan step in the ingest worker (quarantine on hit); CSV formula-
      injection neutralization on all CSV exports.
- [ ] PDF table extraction upgrade: layout-based detection (pdfjs text
      positions → grid) with confidence; user confirms before dataset
      creation.
- [ ] Ingest limits by plan (files, size, rows) enforced at `uploads/init`
      and in the worker; clear user-facing messages.

Milestone: 1.B–1.C. Dependencies: E1.3, E1.5.

---

### E1.15 — Encryption and data-protection baseline (M)

Per [DATA-PROTECTION-ENCRYPTION.md](../DATA-PROTECTION-ENCRYPTION.md) §2–3, §7.

Tasks
- [ ] TLS enforced on every datastore connection (Atlas, Redis in-transit +
      AUTH, Qdrant, S3 TLS-only bucket policy); boot-time assertion fails on
      non-TLS URLs; no `rejectUnauthorized: false` (lint rule).
- [ ] S3 default SSE-KMS with purpose-specific CMKs, bucket keys, deny
      unencrypted PUT; Atlas Encryption at Rest with AWS KMS; Redis at-rest;
      KMS-encrypted log groups; CloudTrail + alerts on anomalous KMS use.
- [ ] `CryptoService` (AES-256-GCM envelope encryption, KMS-wrapped DEKs,
      versioned ciphertext) and `Encrypted*` Mongoose/zod types; migrate all
      C4 fields (OAuth refresh/access tokens, provider secrets) to it;
      argon2id for passwords; API keys hashed (SHA-256, prefix lookup, show
      once).
- [ ] Data-classification tags (`dataClass: C1–C4`) on every schema field
      group; pino redaction paths derived from tags; nightly log scanner for
      secrets/PII patterns.
- [ ] Secrets only via AWS Secrets Manager → task env; repo/image/task-def
      secret scan in CI (gitleaks + Trivy).
- [ ] Deletion cascade verification: post-delete scan proves no residual
      objects/vectors/cache keys; recorded in audit.
- [ ] Terraform policy tests (OPA/Conftest) + AWS Config rules for
      encryption-at-rest and TLS-only; results in CI.

Acceptance: schema lint rejects un-encrypted C4 fields; SSL Labs A+ on all
hosts; Config rules compliant on staging; secret scans clean.
Milestone: 1.A (TLS, S3/Atlas KMS, Secrets Manager) / 1.B (CryptoService,
classification, deletion verification). Dependencies: E1.2, E1.3, E1.10.

---

## Milestones

| Increment | Months | Demo |
|-----------|--------|------|
| 1.A | 1–2 | Monorepo + CI green; v1 API with validation; S3 uploads through MinIO; BullMQ running ingest; logs/traces visible |
| 1.B | 3–4 | Datahouse v1 end-to-end (1 GB CSV → Parquet → profile → preview/query); dashboards bound to datasets with DuckDB-computed KPIs; new app shell |
| 1.C | 5–6 | Power BI merged and Desktop-validated; staging + prod on ECS; regression suite and e2e green; Phase 1 exit review |

## Dependencies graph

```text
E1.1 → E1.2 → E1.3 → E1.5 → E1.6
         ↘ E1.4 ↗     ↘ E1.7
E1.1 → E1.9 → E1.10
E1.2 + E1.5 → E1.8
```

## Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|-----------|
| DuckDB Node binding instability on Windows/Alpine | Blocks Datahouse | Spike in month 1; pin version; Debian-based images; fallback to DuckDB CLI subprocess |
| Monorepo migration breaks Vercel/Render deploys | Downtime | Do the move in 1.A with deploy configs updated in the same PR; keep old paths as symlinked shims for one release |
| Power BI Desktop validation finds model/report defects | PBI not shippable | Budget 3 weeks of fix time in 1.C; QA checklist starts in 1.B with the branch output |
| Cost: Redis + ECS + Atlas for a small user base | Burn | Start with smallest tiers; scale rules only in Phase 3 |
| Scope creep into Studio/Analyst features | Phase slips | Feature flags; anything not in exit criteria goes to Phase 2 backlog |

## Explicitly deferred to later phases

Custom (NL) dashboards, Analyst agent, Python sandbox, report generation,
email/WhatsApp, MCP server, desktop app, orgs/RBAC, billing, preloaded PBIX
implementation (decided in E1.7, built in E2.3).

## Regression checklist (run before exit)

- [ ] Register/login/OAuth (Google, GitHub) and `/me`
- [ ] Upload PDF, DOCX, PPTX, XLSX, CSV, TXT, JSON, PNG → dashboard renders
- [ ] Password-protected PDF prompt works
- [ ] Batch of 5 mixed files merges into one dashboard
- [ ] All 42 visuals render; sort/zoom/scale toggles; fullscreen modal
- [ ] PNG, PDF, CSV, JSON exports
- [ ] Chat with citations and inline charts (JSON + SSE)
- [ ] Knowledge graph; deterministic analysis endpoint; hybrid search
- [ ] History list/open/rename/delete with vector cleanup
- [ ] Usage summary endpoint
- [ ] Rate limits and CORS behaviour unchanged

## Progress tracker

| Epic | Status | Notes |
|------|--------|-------|
| E1.1 Repo/tooling/CI | pending | |
| E1.2 API hardening | pending | |
| E1.3 Object storage/uploads | pending | |
| E1.4 BullMQ/Task/Artifact | pending | |
| E1.5 Datahouse v1 | pending | |
| E1.6 Dashboards on Datahouse | pending | |
| E1.7 Power BI merge + Desktop QA | pending | |
| E1.8 Web shell/design tokens | pending | |
| E1.9 Observability | pending | |
| E1.10 Staging/prod infra | pending | |
| E1.11 Edge, tenancy, API primitives | pending | |
| E1.12 Realtime events/notifications v0 | pending | |
| E1.13 AI platform groundwork | pending | |
| E1.14 Ingestion breadth and safety | pending | |
| E1.15 Encryption & data-protection baseline | pending | |

## Handoff to Phase 2

Phase 2 assumes: `DatasetRef`, `Task`, `Artifact`, DuckDB query API, BullMQ
queues, S3 storage, the web shell routes, and the Power BI builders in
`packages/powerbi` all exist and are covered by tests. ADR-0008 (PBIX strategy)
is accepted.
