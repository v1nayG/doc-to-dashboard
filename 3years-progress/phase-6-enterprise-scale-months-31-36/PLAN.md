# Phase 6 — Enterprise, Scale Direction, Hardening (Months 31–36)

**Theme:** Make DocDash sellable and operable at enterprise level:
organizations, RBAC, SSO, audit and retention controls, billing with plans
and quotas, a public API and webhooks, compliance groundwork, and the
architecture steps toward the **500k-user direction** — service extraction
only where measurements justify it, regional/DR posture, SLOs. Close the
loop on quality with deliverable-level and chaos testing.

## Entry state (from Phase 5)

Full web product, desktop 1.0, shared packages, telemetry, 60–70k MAU
capacity validated.

## Exit criteria

1. **Organizations & RBAC**: org → workspaces → projects; roles (owner,
   admin, editor, analyst, viewer, billing); resource-level sharing; guest
   access; SCIM provisioning; SSO (SAML 2.0 + OIDC) for orgs; MFA for
   password accounts.
2. **Governance**: audit log export, data retention policies per org, legal
   hold, data residency choice (region at org creation), DSAR tooling (export
   and delete all data for a user), admin console.
3. **Billing & quotas**: plans (free/pro/team/enterprise), metering (AI
   credits, sandbox minutes, storage GB, deliveries, Power BI exports),
   quotas enforced with graceful degradation, invoices via Stripe, usage
   dashboards; enterprise contracts via manual plan assignment.
4. **Public API v1 + webhooks**: documented, versioned, API keys/OAuth,
   rate-limited; SDK (TypeScript) generated from OpenAPI; webhooks for task
   and delivery events.
5. **Scale**: service extraction executed for the components that measured
   hot (expected: AI execution, docgen/render, Power BI build pool, sandbox
   control); multi-AZ everywhere; cross-region DR with tested failover;
   SLOs defined and monitored; load test demonstrating **20,000 concurrent /
   6,000 RPS** on the API tier with linear worker scaling; cost per MAU
   tracked.
6. **Compliance groundwork**: SOC 2 Type I readiness (policies, controls
   mapped, evidence automation), pen test performed and findings fixed,
   vulnerability management SLAs.
7. **Quality**: deliverable regression suite (PDF/XLSX/PPTX/PBIP/PBIX)
   across templates and locales; chaos experiments; error budgets honored for
   two consecutive months.

---

## Epics

### E6.1 — Organizations, RBAC, SSO, SCIM (XL)

Tasks
- [ ] Data model: `Organization`, `OrgMembership(role)`, `Workspace` under
      org, `Share(resource, principal, permission)`, `Group`; migration of
      personal workspaces into single-member orgs.
- [ ] Authorization service (policy evaluation centralized; e.g. Casbin/Oso
      or in-house with tests) enforced in the data access layer; resource
      permission checks for datasets, dashboards, reports, tasks, connectors,
      metrics, MCP tokens.
- [ ] SSO: SAML 2.0 and OIDC per org (domain verification, JIT provisioning),
      enforced SSO option; SCIM 2.0 users/groups; MFA (TOTP + WebAuthn) for
      local accounts; session management (revoke, device list).
- [ ] Admin console: members, roles, groups, SSO, SCIM, security policies,
      usage, audit.
- [ ] Desktop sign-in honors org SSO.

Decisions: ADR-0033 authorization model; ADR-0034 identity stack (build vs.
WorkOS/Auth0-style provider).

Tests / acceptance
- Permission matrix tests (every role × resource × action); SSO flows with
  test IdPs (Okta/Entra dev tenants); SCIM conformance tests.

---

### E6.2 — Governance: audit, retention, residency, DSAR (L)

Tasks
- [ ] Audit log completeness review; export (CSV/JSON, SIEM webhook); tamper
      evidence (hash chain).
- [ ] Retention policies per org (uploads, versions, artifacts, sessions,
      deliveries) executed by maintenance jobs with legal hold override.
- [ ] Data residency: org-pinned region (initial: US, EU) for S3/Mongo/
      Redis/sandbox; cross-region routing at the edge; residency tests.
- [ ] DSAR tooling: export all user data; delete user with cascade across
      Mongo, S3, vector store, queues, connectors, caches; completion report.
- [ ] Privacy and AI transparency: per-org AI provider allowlist, data-use
      disclosures, prompt/sample logging controls.

Dependencies: E6.1.

---

### E6.3 — Billing, plans, quotas, metering (L)

Tasks
- [ ] Metering pipeline: usage events (AI tokens/cost, sandbox seconds,
      storage bytes, deliveries, exports, API calls) → aggregated per
      org/day; idempotent; reconciled against provider bills.
- [ ] Plans and entitlements (features, limits, quotas); enforcement points
      in upload, tasks, Analyst budget node, sandbox, delivery; soft/hard
      limits with upgrade prompts.
- [ ] Stripe integration: subscriptions, seats, usage-based add-ons,
      invoices, tax; enterprise manual plans; dunning.
- [ ] Usage & billing UI; cost per workspace; admin alerts.

Dependencies: E6.1.

---

### E6.4 — Public API, SDK, webhooks (M)

Tasks
- [ ] Stabilize `/api/v1` public surface (datasets, query, dashboards,
      reports, tasks, analyst runs, artifacts, connectors); API keys with
      scopes and org policies; OAuth client credentials for apps.
- [ ] Webhooks: task/delivery/dataset events with signed payloads, retries,
      dead-letter and replay UI.
- [ ] TypeScript SDK generated from OpenAPI; examples; API docs site;
      changelog and deprecation policy.
- [ ] Optional: "Data story" shareable pages from analyses/dashboards with
      public links, password, expiry (parity row E6).

Dependencies: Phase 4 E4.1.

---

### E6.5 — Service extraction and 500k-direction architecture (XL)

Tasks
- [ ] Measurement-first: production profiles of CPU, memory, queue times,
      and failure domains per capability; ADR-0035 lists which components are
      extracted and why. Expected candidates: **AI execution service** (model
      adapters, budgets, prompt registry; isolates provider latency),
      **render service** (Chromium/docgen; memory-heavy),
      **Power BI build pool** (long jobs, Fabric interaction),
      **sandbox control plane**. Everything else remains in the modular
      monolith.
- [ ] Internal contracts: typed clients, idempotent commands, outbox pattern
      for cross-service events; shared auth context propagation; tracing
      across services.
- [ ] API tier: horizontal scaling validated to target; connection pooling
      (Mongo/Postgres), per-tenant rate limits, cache tiering (edge/app/
      Redis), hot-path query optimization; read replicas / regional read
      paths for metadata.
- [ ] Data tier: Parquet compaction and tiering, DuckDB service fleet with
      workload isolation per plan, result cache sizing; object storage
      multi-region replication for DR.
- [ ] DR: cross-region failover runbook executed in a game day; RPO ≤ 15 min,
      RTO ≤ 2 h for the web platform.
- [ ] SLOs: availability 99.9 % API, task success ≥ 99 %, p95 latencies per
      route class; error budget policy; on-call rotation and paging.
- [ ] Load test at 20k concurrent / 6k RPS; cost-per-MAU model updated;
      capacity report with the next bottlenecks.

Dependencies: Phase 4 E4.7.

---

### E6.6 — Security, compliance, and testing maturity (L)

Tasks
- [ ] SOC 2 Type I readiness: policies, control mapping, evidence collection
      automation (e.g. Vanta/Drata or in-house), vendor review; schedule
      Type II observation window.
- [ ] Third-party penetration test (web, API, desktop, MCP); fix criticals/
      highs; retest.
- [ ] Threat model refresh for channels (email/WhatsApp spoofing, prompt
      injection through documents and connector data → tool misuse);
      mitigations: tool allowlists per origin, content provenance tags in the
      graph state, confirmation on side effects, injection eval set.
- [ ] Deliverable regression suite: matrix of templates × datasets × locales
      rendering PDF/XLSX/PPTX/PBIP (+ PBIX via Fabric on a schedule), parsed
      and asserted; visual diffs for PDFs.
- [ ] Chaos experiments on staging (Redis loss, worker kill storms, S3
      throttling, provider outages) with expected degradation documented.
- [ ] Desktop: macOS build evaluation and notarization spike; decision ADR.

Dependencies: E6.1, E6.5.

---

### E6.7 — Product completeness and polish (M)

Tasks
- [ ] Marketplace/templates: dashboard templates, report templates, analysis
      recipes, workflow templates; org-private templates.
- [ ] Slack/Teams delivery adapters using the Task delivery interface
      (cheap given E4.1).
- [ ] Localization of UI and generated documents (number/date formats,
      language packs starting with 3 locales).
- [ ] Final TypeScript/lint/test health: no `allowJs`, coverage targets
      (core packages ≥ 85 %), flaky-test budget zero.
- [ ] Roadmap retrospective and year-4 planning input.

---

### E6.8 — EU region launch and active/passive multi-region (L)

Tasks
- [ ] Apply E5.8 modules to a production EU region; org-level residency
      selection at creation; migration tooling for existing orgs (export →
      import with verification); per-region sandbox pools and AI provider
      endpoints (Azure OpenAI EU / Bedrock EU) through the model adapter.
- [ ] Global control plane (accounts, billing) vs. regional data planes;
      Cloudflare routing; status page per region; DR game day per region.

Milestone: 6.B–6.C. Dependencies: Phase 5 E5.8, E6.1, E6.2.

---

### E6.9 — AI governance and enterprise AI controls (M)

Tasks
- [ ] Org AI policy: allowed providers/models/regions, data-sharing level,
      redaction mandatory, sandbox on/off, max budgets, human-approval
      requirements for side-effect tools; policy enforced in the model
      adapter and tool registry.
- [ ] AI action audit: every graph run, tool call, prompt version, cost, and
      approval recorded and exportable; "why did the AI do this" view from
      any artifact.
- [ ] Eval reporting per org (accuracy on their golden questions); customer-
      managed golden sets; model change notices.

Milestone: 6.A–6.B. Dependencies: E6.1, Phase 4 E4.5.

---

### E6.10 — FinOps and unit economics (S)

Tasks
- [ ] Per-tenant cost attribution (compute via queue/job tags, storage via
      prefix inventory, AI/sandbox via metering) → margin dashboard per plan
      and per org.
- [ ] Savings Plans/Reserved for steady EC2 (DuckDB fleet, ingest), S3
      Intelligent-Tiering review, Atlas/Postgres right-sizing cadence,
      anomaly alerts on spend.

Milestone: 6.A. Dependencies: E6.3.

---

### E6.11 — White-label, custom domains, embedded analytics GA (M)

Tasks
- [ ] Org branding (logo, accent, email templates, PDF/PPTX themes), custom
      domains via Cloudflare for SaaS (automatic certificates), white-label
      share pages and embeds.
- [ ] Embedded analytics GA: row-level security via embed claims, usage-
      based pricing hooks, SDK 1.0 with docs.

Milestone: 6.C. Dependencies: Phase 5 E5.9, E6.3.

---

### E6.12 — Per-org keys, BYOK, crypto-shredding, compliance evidence (L)

Per [DATA-PROTECTION-ENCRYPTION.md](../DATA-PROTECTION-ENCRYPTION.md) §3.3, §6–7.

Tasks
- [ ] Per-org CMKs for enterprise plans: S3 prefix encryption, field-level
      DEK wrapping, and database-level keys where supported; IAM key policies
      scoped to the org's workloads; migration tool re-encrypts existing data.
- [ ] BYOK: customer KMS key via cross-account grant or AWS KMS External Key
      Store; health checks; revocation behaviour (reads/writes fail closed,
      alerts, documented recovery); admin UI.
- [ ] Crypto-shredding on org deletion: object deletion → scheduled key
      deletion window → verification drill (backup restore proves
      unreadability).
- [ ] Encrypted DSAR exports; vector payload field-level encryption by org
      policy; regional CMKs for the EU stack (E6.8).
- [ ] Nitro Enclaves evaluation ADR (key unwrap / regulated sandbox); decide
      build or defer with evidence.
- [ ] Compliance mapping and evidence automation: controls → SOC 2 CC6.x,
      ISO 27001 A.8/A.10, GDPR Art. 32; DPA/security whitepaper describing
      encryption honestly (what is and is not protected).

Milestone: 6.A (per-org CMKs) / 6.B (BYOK, shredding) / 6.C (evidence,
whitepaper). Dependencies: E6.1, E6.2, Phase 3 E3.12.

---

## Milestones

| Increment | Months | Demo |
|-----------|--------|------|
| 6.A | 31–32 | Orgs/RBAC/admin console; metering + plans; public API + SDK + webhooks |
| 6.B | 33–34 | SSO/SCIM/MFA; retention/residency/DSAR; first extracted services in prod; DR game day |
| 6.C | 35–36 | Stripe billing live; 20k/6k load test; pen test fixed; SOC 2 Type I ready; deliverable regression + chaos; Phase 6 exit review |

## Dependencies graph

```text
P5 → E6.1 → E6.2
       ↘ E6.3
P4 E4.1 → E6.4
P4 E4.7 → E6.5 → E6.6 (with E6.1)
E6.7 parallel
```

## Risks and mitigations

| Risk | Mitigation |
|------|-----------|
| Over-extraction into microservices | ADR-0035 requires production measurements; extract at most 4 services |
| Identity/SSO edge cases across IdPs | Use a proven identity layer if ADR-0034 favors buy; conformance testing |
| Billing correctness | Idempotent metering, reconciliation jobs, shadow mode for a month before enforcement |
| Compliance effort distracting engineering | Evidence automation; a designated owner; policies templated |
| Residency doubling infra cost | Region enablement gated by signed demand |

## Progress tracker

| Epic | Status | Notes |
|------|--------|-------|
| E6.1 Orgs/RBAC/SSO/SCIM | pending | |
| E6.2 Governance | pending | |
| E6.3 Billing/quotas | pending | |
| E6.4 Public API/SDK/webhooks | pending | |
| E6.5 Service extraction & scale | pending | |
| E6.6 Security/compliance/testing | pending | |
| E6.7 Completeness & polish | pending | |
| E6.8 EU region / multi-region | pending | |
| E6.9 AI governance | pending | |
| E6.10 FinOps | pending | |
| E6.11 White-label, custom domains, embeds GA | pending | |
| E6.12 Per-org keys, BYOK, crypto-shredding, compliance | pending | |

## End-of-roadmap state

A user can bring data in (web, desktop, email, WhatsApp, API, connectors,
MCP), keep it organized and versioned in Datahouse, clean and transform it
reproducibly, ask a Julius-class AI analyst grounded in real computation,
generate instant or custom dashboards, build Power BI projects with data,
produce PDF/Excel/PowerPoint deliverables, schedule and monitor, receive
results on their preferred channel, work local-first on desktop, and operate
all of this inside an organization with SSO, RBAC, audit, billing, and an
infrastructure that has been load-tested toward the 500k-user direction.
