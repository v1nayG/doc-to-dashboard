# DocDash SaaS Architecture — Scalable Backend & Infrastructure Specification

Companion to [README.md](./README.md). This document is the engineering
reference for how the cloud SaaS is built and scaled across the six phases.
Each section states the **target design**, the **phase in which it lands**,
and the **scaling trigger** that justifies the next step. Nothing here is
deployed "because it is on the list" — every tier is introduced when the
previous tier's measurements say so.

---

## 1. Tenancy model (Phase 1 design, Phase 6 orgs)

```text
Organization (billing boundary, SSO, policies, region)
└── Workspace (collaboration boundary, quotas, AI budget, integrations)
    └── Project (datasets, dashboards, reports, analyses, PBI models, workflows)
        └── Resources (DatasetVersion, DashboardSpec, ReportSpec, Task, Artifact …)
```

- Every persisted record carries `orgId`, `workspaceId` (and `projectId`
  where applicable). Tenant scoping is enforced in the **repository layer**
  (query builders inject the scope from the request context); controllers
  cannot bypass it. A CI test iterates every repository method with a foreign
  scope and expects zero rows.
- S3 keys are prefixed `org/<orgId>/ws/<workspaceId>/…`; presigned URLs and
  IAM session policies are scoped to that prefix.
- Redis keys are namespaced `ws:<workspaceId>:…`; BullMQ job data contains the
  scope and workers re-validate it before touching data.
- Phase 1–5 run with a single auto-created org per user; Phase 6 adds real
  organizations, roles, SSO, residency.

---

## 2. Edge, gateway, and API tier

### 2.1 Request path

```mermaid
flowchart LR
    U[Users / Channels / MCP clients] --> CF[Cloudflare: DNS, CDN, WAF, Bot mgmt, Rate limiting, TLS]
    CF -->|app.docdash.*| Pages[Cloudflare Pages / S3+CF: web SPA]
    CF -->|api.docdash.*| APIGW[API Gateway layer]
    APIGW --> ALB[AWS ALB, multi-AZ]
    ALB --> API1[ECS API service]
    ALB --> SSE[ECS realtime service: SSE/WebSocket]
    CF -->|hooks.docdash.*| Hooks[Webhook ingress service]
    CF -->|mcp.docdash.*| MCP[MCP server service]
```

**Cloudflare (Phase 1 DNS/CDN, Phase 3 WAF/rate limits, Phase 4 Workers)**
- DNS + proxy for all hosts; TLS 1.2+; HSTS; origin pull via authenticated
  origin pulls (mTLS to ALB) so the origin accepts only Cloudflare.
- WAF managed rules + custom rules (block known bad bots, geo policies per
  org residency), rate limiting at the edge for `/auth/*`, `/uploads/init`,
  `/mcp/*`, webhooks.
- Cache: static assets immutable; API responses `no-store` except signed
  artifact downloads and public data-story pages (Phase 6) which use cache
  keys with short TTLs.
- Cloudflare Workers (Phase 4+): JWT pre-validation and tenant-region routing
  (US/EU origins), maintenance pages, A/B flags header injection.

**API Gateway layer (Phase 3 introduce, Phase 6 mature)** — ADR required:
- Option A: **AWS API Gateway (HTTP API)** in front of ALB: JWT authorizer
  (Cognito/JWKS), usage plans + API keys for the public API, request
  validation from OpenAPI, throttling per key, access logs.
- Option B: self-managed gateway (Kong/Envoy) on ECS for richer plugins.
- Recommendation: start with **ALB only** (Phase 1), add **AWS HTTP API
  Gateway for the public API and MCP endpoints** (Phase 4), keep first-party
  app traffic on ALB to avoid double hops; revisit in E6.5 with measurements.

**API service (Express → modular monolith)**
- `apps/api` with modules per bounded context (`accounts`, `datahouse`,
  `studio`, `analyst`, `powerbi`, `docgen`, `tasks`, `channels`, `mcp`,
  `billing`). Each module: routes (zod), service, repository, events.
- Stateless; config via env/Secrets Manager; graceful shutdown; health
  (`/health`, `/ready`) wired to ALB target group checks.
- Realtime: dedicated ECS service for SSE/WebSocket fan-out, subscribed to
  Redis pub/sub channels (`task:<id>`, `ws:<id>`); API and workers only
  publish. Sticky sessions not required.

### 2.2 API conventions

- `/api/v1` versioning; additive changes only; breaking changes = `/v2` with
  12-month overlap. Deprecation headers and changelog.
- Idempotency keys on all POSTs that create Tasks/Artifacts/Deliveries.
- Pagination: cursor-based everywhere (`?cursor=&limit=`), stable sort.
- Rate limiting: edge (Cloudflare) → gateway/API (Redis token bucket per
  user/workspace/API key, per route class). 429 with `Retry-After`.
- Errors: single envelope, `requestId` + `traceId`.

---

## 3. Compute

| Tier | Phase | Runtime | Scaling signal |
|------|-------|---------|----------------|
| API | 1 | ECS Fargate, 2 tasks min, multi-AZ | ALB request count/target, CPU 60 % |
| Realtime (SSE/WS) | 1 (part of API) → 3 (separate) | ECS Fargate | Connections per task |
| Workers per queue class (`ingest`, `ai`, `docgen`, `powerbi`, `delivery`, `connector`, `maintenance`) | 1 (one service) → 3 (per class) | ECS Fargate; **EC2 capacity provider (c7i/m7i) for `ingest`/`powerbi`/DuckDB-heavy** where sustained CPU makes EC2 cheaper | Queue depth + oldest-job-age (custom CloudWatch metrics) |
| DuckDB query service | 4 | ECS on **EC2 memory-optimized (r7i)** with local NVMe for spill; per-workspace concurrency fairness | Query queue wait p95, memory pressure |
| Python sandbox runners | 3 | ECS Fargate ephemeral tasks (no network, read-only root) with a warm pool; evaluate Firecracker on EC2 bare metal if volume justifies (Phase 6) | Sandbox start latency, utilization |
| Render (Chromium) | 3 (in docgen workers) → 6 (service) | Fargate 2 vCPU/4 GB | Render queue age |
| Power BI build pool | 2 (in `powerbi` workers) → 6 (service) | Fargate/EC2 Linux for TMDL/PBIR/Parquet; Fabric interaction via REST | Export queue age |
| MCP server | 4 | ECS Fargate | Requests per token |
| Scheduler | 3 | BullMQ repeatables inside `maintenance` worker (leader-elected) | n/a |

Container images: Debian-slim Node 22 LTS; distroless where no shell needed;
multi-arch not required (x86_64). Images scanned (Trivy) in CI; SBOM stored.

Autoscaling policies are Terraform-managed with min/max per environment and
scheduled scaling for known peaks (Monday 08:00 report schedules).

---

## 4. Storage and data

### 4.1 S3 layout and policies (Phase 1)

```text
docdash-<env>-uploads/      org/<org>/ws/<ws>/src/<fileId>/<name>      (immutable originals; SSE-KMS; lifecycle 90 d → IA, delete per plan)
docdash-<env>-lake/         org/<org>/ws/<ws>/ds/<datasetId>/v/<versionId>/part-*.parquet  (Parquet versions; Intelligent-Tiering)
docdash-<env>-artifacts/    org/<org>/ws/<ws>/art/<artifactId>/<name>  (PDF/XLSX/PPTX/PBIP/PBIX/PNG; expiry per plan)
docdash-<env>-scratch/      job/<taskId>/…                              (1-day lifecycle)
docdash-<env>-inbound/      email/<msgId>/…, whatsapp/<mediaId>/…       (7-day lifecycle after ingestion)
docdash-<env>-logs/         access logs, ALB logs, CloudTrail           (retention per compliance)
```

- Bucket policies deny non-TLS and public access; Object Lock (governance)
  on `uploads` for legal-hold orgs (Phase 6); versioning on `artifacts`.
- Cross-region replication for `lake` and `artifacts` to the DR region
  (Phase 6); `uploads` replicated only for enterprise orgs.
- S3 Gateway endpoint in the VPC (no NAT cost for S3 traffic).

### 4.2 Databases

| Store | Role | Phase | Scaling steps |
|-------|------|-------|---------------|
| MongoDB Atlas | Documents, dashboards (specs), tasks, sessions, usage | 1 | M10 → M30 (P3) → M50 + dedicated analytics node (P4); indexes audited each phase; archive cold collections to S3 (P4) |
| PostgreSQL (RDS/Aurora) — **if ADR-0026 accepts** | Orgs, memberships, billing, metrics catalog, connectors, audit | 4 | Aurora Serverless v2 → provisioned with reader; partitioned audit tables |
| Redis (ElastiCache) | BullMQ, cache, rate limits, pub/sub, locks | 1 | Single node → Multi-AZ replication (P3) → cluster mode with separate queue vs cache clusters (P4) |
| DuckDB over Parquet | Analytical queries, transforms, profiling | 1 | Embedded in workers (P1) → dedicated query service with pooling and result cache (P4) → fleet with workload isolation (P6) |
| Vector store | RAG chunks | 1 | Vectra (dev only) → Qdrant managed or Atlas Vector Search (P1 prod) → sharded collections per org tier (P4) |
| OpenSearch (optional) | Full-text over datasets/artifacts/audit | 4 | Only if Atlas Search insufficient |

Data-at-rest encryption everywhere with KMS CMKs per environment; per-org
CMKs for enterprise (Phase 6).

### 4.3 Event bus (Phase 3)

- Domain events (`dataset.version.created`, `task.completed`,
  `artifact.created`, `delivery.sent`, `metric.changed`) published through an
  **outbox table → EventBridge** (or SNS→SQS fan-out) so webhooks, monitors,
  lineage impact, cache invalidation, and analytics subscribe without
  coupling to the producing module.
- Consumers are idempotent (event id dedupe in Redis/DB).

### 4.4 Caching strategy

- L1 in-process LRU (schemas, feature flags, plans) with TTL 30–60 s.
- L2 Redis: query results keyed by `(versionId, sqlHash)`, profiles,
  dashboard render data; TTL by plan; invalidated by `dataset.version.*`
  events.
- L3 S3 result cache for large analytical results (Phase 4).
- CDN for artifacts via signed URLs and for public pages.
- Stampede protection: single-flight locks per key.

---

## 5. Networking and environments

- One VPC per environment (`dev-shared`, `staging`, `prod`), 3 AZs; public
  subnets for ALB/NAT only; private subnets for ECS/EC2/Redis/RDS; VPC
  endpoints for S3, ECR, Secrets Manager, CloudWatch, SQS/EventBridge.
- Sandbox runners live in an isolated subnet with **no NAT route** and a
  security group that allows only the control-plane callback via VPC
  endpoint; dataset inputs are pre-fetched by the control plane.
- Egress for connectors/MCP client goes through a dedicated NAT with static
  IPs (customers allowlist them) and the SSRF guard library.
- Environments: `dev` (docker-compose + optional shared AWS sandbox),
  `staging` (prod-like, scaled down, synthetic data), `prod` (US region
  first; EU region in Phase 6). Preview environments per PR for the web app
  (Cloudflare Pages/Vercel previews) pointed at staging API.

---

## 6. Infrastructure as code and delivery

- **Terraform** monorepo `infra/` with modules: `network`, `ecs-service`,
  `worker-pool`, `redis`, `s3-bucket`, `atlas-cluster`, `rds` (P4),
  `cloudflare-zone`, `observability`, `secrets`. Workspaces per env; remote
  state in S3 + DynamoDB lock; `terraform plan` on PR, apply on merge with
  manual approval for prod.
- **CI/CD (GitHub Actions)**: lint/typecheck/unit → integration
  (Testcontainers: Mongo, Redis, MinIO, Qdrant) → build images → e2e on
  ephemeral stack → deploy staging → smoke → canary prod (10 % traffic via
  ALB weighted target groups) → full rollout; automatic rollback on error
  budget burn. Database migrations run as a pre-deploy job with
  expand/contract pattern.
- Release trains: web continuous; API/workers daily; desktop fortnightly.
- Feature flags: start with env/config flags (P1) → flag service (OpenFeature
  with a hosted provider or in-house Mongo-backed) with per-org targeting
  (P3).

---

## 7. Background processing model

- BullMQ queues per class; each job carries `{ taskId, orgId, workspaceId,
  idempotencyKey, attempt }`. Job payloads are small; large inputs are S3
  references.
- Priorities per plan tier; per-workspace concurrency caps to prevent noisy
  neighbours; global concurrency per queue from config.
- Retries: exponential backoff with jitter; max attempts per type; DLQ with
  replay UI; poison-message detection.
- Long jobs publish progress (`percent`, `stage`, `message`) at most every
  2 s; heartbeat extends locks; stalled-job recovery.
- Scheduler: repeatable jobs stored with TZ; leader election via Redis lock
  so only one scheduler instance enqueues.
- Observability: queue depth, oldest job age, success/fail rates, duration
  histograms per type; alerts on age thresholds.

---

## 8. Security architecture

| Area | Controls |
|------|----------|
| Identity | JWT access (15 min) + rotating refresh tokens (httpOnly cookie for web), OAuth PKCE, MFA (P6), SSO/SCIM (P6), API keys with scopes (P4) |
| AuthZ | Centralized policy evaluation; resource permissions; tenant scoping in repositories; MCP scopes |
| Data | KMS encryption at rest (S3 SSE-KMS, Atlas KMS, Redis, RDS, logs, backups), TLS 1.2+ everywhere incl. internal stores, envelope encryption (AES-256-GCM, KMS-wrapped DEKs) for connector credentials/mailbox tokens/secrets, argon2id passwords, hashed API keys, presigned URL TTL ≤ 15 min, per-org CMKs + BYOK + crypto-shredding for enterprise (P6) — full spec in [DATA-PROTECTION-ENCRYPTION.md](./DATA-PROTECTION-ENCRYPTION.md) |
| Input | zod validation, file magic-byte sniffing, antivirus scan (ClamAV in ingest worker, P3), size/plan limits, CSV formula-injection neutralization on export |
| Outbound | SSRF guard (DNS pinning, private-range deny, redirect re-validation, allowlists), egress NAT with static IPs |
| Code execution | Network-less sandboxes, read-only root, cgroup limits, seccomp, per-run scratch, no secrets, output size caps |
| AI | Prompt-injection defenses (provenance tags, tool allowlists per origin, confirmation on side effects), PII redaction option, provider allowlists per org, no training on customer data (contractual) |
| Platform | Secrets Manager + rotation, least-privilege IAM per service, CloudTrail, GuardDuty, Config rules, container scanning, dependency scanning, signed images |
| App | Helmet/CSP, CSRF for cookie flows, rate limits, account lockout, audit log, session revocation |
| Compliance | SOC 2 readiness (P6), DSAR tooling, retention, residency, pen tests |

---

## 9. Observability

- **Logs**: pino JSON → CloudWatch Logs → (optional) Grafana Loki/OpenSearch;
  structured fields `requestId, traceId, orgId, workspaceId, userId, taskId,
  module`; PII redaction; 30-day hot / 1-year cold.
- **Traces**: OpenTelemetry across API, workers, sandbox control, realtime;
  exporter to Grafana Tempo/Honeycomb/X-Ray; LangGraph node spans with
  prompt/model/cost attributes.
- **Metrics**: Prometheus-format `/metrics` scraped by ADOT → Amazon Managed
  Prometheus/Grafana; RED metrics per route, queue metrics, DuckDB memory,
  sandbox pool, AI tokens/cost per provider/model/workspace.
- **Errors**: Sentry (api, worker, web, desktop) with release health.
- **AI observability**: LangSmith **or** self-hosted Langfuse (ADR in P2) for
  traces, evals, prompt versions, cost dashboards.
- **SLOs** (P6 formalized, measured from P3): API availability 99.9 %, p95
  non-AI routes < 400 ms, task success ≥ 99 %, first-token < 2 s, sandbox
  start p95 < 8 s; alerting on burn rate; on-call runbooks.

---

## 10. Capacity plan and cost model

| Stage | MAU | Peak conc. | API tasks | Worker tasks | Redis | Atlas | Est. infra $/mo | $/MAU |
|-------|-----|-----------|-----------|--------------|-------|-------|-----------------|-------|
| P1 exit | 2k | 100 | 2 × 0.5 vCPU | 2 | cache.t4g.small | M10 | ~0.9k | 0.45 |
| P3 exit | 10k | 500 | 3–6 × 1 vCPU | 6–12 | r7g.large (Multi-AZ) | M30 | ~4k | 0.40 |
| P4 exit | 70k | 3,000 | 8–20 × 1 vCPU | 20–60 + DuckDB r7i.2xl×2 | cluster 3 shards | M50 | ~18k | 0.26 |
| P6 direction | 500k | 20,000 | 40–120 | 100–400 + fleets | cluster 6+ shards | M80/sharded + Postgres | ~90–120k | 0.20 |

AI and sandbox costs are usage-driven and metered to plans (Phase 6 billing);
the AI budget node and per-workspace caps keep gross margin positive. Numbers
are planning estimates to be replaced by measured values at each exit review.

---

## 11. Key request flows

**Upload → Datahouse**
1. Web asks `POST /uploads/init` → presigned multipart (scoped prefix).
2. Browser uploads parts directly to S3; `POST /uploads/complete`.
3. API creates `SourceFile` + `Task(ingest)` → BullMQ.
4. Ingest worker: sniff type → AV scan → extract tables (streaming) → DuckDB
   → Parquet to `lake` → schema/profile → `DatasetVersion` → event
   `dataset.version.created` → realtime progress → Instant Dashboard task
   (if requested).

**Analyst question**
1. `POST /analyst/sessions/:id/messages` → Task(analyze) → `ai` queue.
2. Worker runs the LangGraph graph with Mongo checkpointer; tools call the
   Datahouse query API (DuckDB service) and sandbox control plane; events
   streamed via Redis pub/sub → realtime service → SSE to the browser.
3. Results, artifacts, cost recorded; number-grounding enforced before the
   final message.

**WhatsApp request**
1. Meta webhook → `hooks` service verifies signature → `inbound` queue.
2. Intent router graph → Task(s) with `origin: whatsapp`; confirmation via
   interactive message if required.
3. Work executes on normal queues; delivery adapter sends document/link;
   delivery status recorded.

---

## 12. Scaling runbook (what to do when)

| Symptom | Action |
|---------|--------|
| API p95 ↑ with CPU > 60 % | Raise API max tasks; check cache hit rate; profile hot routes |
| Queue oldest-job-age > SLO | Raise worker max for that class; check per-workspace caps; look for poison jobs |
| DuckDB OOM/spills | Lower per-query memory, add r7i nodes, enable S3 result cache, partition large datasets |
| Mongo CPU/IOPS saturation | Index review; move list queries to secondaries; archive; upgrade tier; evaluate Postgres migration status |
| Redis memory ↑ | Separate queue and cache clusters; TTL audit; cluster mode |
| Provider 429s/latency | Router shifts weight; reasoning mode degrades gracefully; budget alerts |
| Sandbox start latency ↑ | Increase warm pool; evaluate Firecracker fleet |
| Cost/MAU ↑ | Right-size, Savings Plans/Reserved for steady EC2, Intelligent-Tiering, cache more |
