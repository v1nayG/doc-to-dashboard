# Phase 5 — Desktop, Local-First (Months 25–30)

**Theme:** Ship DocDash Desktop for Windows: a Tauri 2 application where files,
datasets, dashboards, analyses, and Power BI projects live on the user's
machine by default, powered by local DuckDB and SQLite, reusing the web
product's core packages. Cloud AI is optional and data-minimizing. The web
product keeps shipping (accessibility, performance, polish).

## Entry state (from Phase 4)

Web platform with Datahouse, Studio, Analyst v2, Power BI, docgen, Tasks,
channels, MCP, semantic layer; core logic partly in `packages/*`.

## Exit criteria

1. **Shared core extraction complete**: `packages/core` (DatasetRef,
   DashboardSpec, ReportSpec, transforms DSL, metrics DSL, query compiler
   interface), `packages/visuals`, `packages/powerbi`, `packages/docgen`,
   `packages/analyst-graph` have no Node-server-only dependencies and run in
   both the API and the desktop renderer/sidecar; shared test suites pass in
   both.
2. **Desktop app (Windows x64, signed MSIX/MSI, auto-update)** supports:
   import local files (CSV/XLSX/JSON/Parquet/PDF tables), local Datahouse
   (SQLite metadata + Parquet + DuckDB), profiles, transformations, Instant
   and Custom dashboards with the full visual set, Analyst with local DuckDB
   SQL tools and optional cloud models, PDF/XLSX/PPTX generation, **local
   Power BI PBIP generation and one-click open in Power BI Desktop**, local
   project history.
3. **Local-first guarantees**: no file content leaves the machine unless the
   user enables cloud AI; when enabled, only schema, profile summaries, and
   bounded samples/results needed for the step are sent, shown in a
   transparent "what will be sent" panel; offline mode works for everything
   deterministic.
4. **Local Python sandbox** (optional component) runs Analyst code steps in
   an isolated, resource-limited local environment; disabled by default.
5. Performance: open a 5 GB Parquet/CSV project and render an Instant
   Dashboard in < 30 s on an 8-core/16 GB laptop; app cold start < 3 s.
6. Sync/cloud link designed (ADR) and implemented as **optional project
   upload/download** to a DocDash workspace (no continuous sync yet).
7. Web regression + e2e green; desktop e2e (WebDriver/tauri-driver) green on
   a Windows CI runner.

---

## Epics

### E5.1 — Shared core extraction and platform abstraction (XL)

Tasks
- [ ] Define `ExecutionBackend` interface: `query(sql, datasetRefs)`,
      `materialize(transformSteps)`, `profile(datasetRef)`, `listDatasets()`,
      `storeArtifact()`, `runPython?()`. Cloud implementation = Datahouse
      service; desktop implementation = local engine (E5.2).
- [ ] Move remaining Studio compiler, Instant Dashboard engine, transforms,
      metrics DSL, ReportSpec rendering (SVG chart rendering, PPTX/XLSX
      builders) into `packages/*`; PDF rendering uses Tauri's WebView print
      path on desktop and Playwright on cloud behind the same interface.
- [ ] `packages/analyst-graph`: LangGraph graph + tools parameterized by
      `ExecutionBackend` and a `ModelProvider`; checkpointer interface with
      Mongo (cloud) and SQLite (desktop) implementations.
- [ ] `packages/powerbi` fully pure (TMDL/PBIR/DAX/packaging) with file IO
      injected.
- [ ] Browser/Node/Tauri build matrix in CI for the packages; bundle size
      budgets.

Decisions: ADR-0027 ExecutionBackend abstraction; ADR-0028 package boundaries.

Dependencies: Phase 4 complete.

---

### E5.2 — Desktop local engine (Rust) (XL)

Tasks
- [ ] Tauri 2 app scaffold (`apps/desktop`): React + TS frontend from
      `apps/web` shell (shared routes/components where possible), Rust
      backend with commands over IPC; capability-based permissions; CSP.
- [ ] Local Datahouse: SQLite (projects, datasets, versions, dashboards,
      reports, tasks, settings) via `sqlx`/`rusqlite`; data in
      `%LOCALAPPDATA%\DocDash\projects\<id>\` as Parquet; DuckDB via
      `duckdb-rs` with `memory_limit` and temp directory; streaming import of
      CSV/XLSX (calamine)/JSON/Parquet; PDF table extraction via the existing
      TS path in a sidecar when needed.
- [ ] Commands: import, profile, query (read-only guard), transform/materialize,
      export artifacts, open file with default app, open folder, open in
      Power BI Desktop (`PBIDesktop.exe` detection via registry/App Paths).
- [ ] Local task runner: background jobs (import, profile, transform,
      docgen, PBIP build) with progress events; cancellation; crash-safe.
- [ ] Secure storage for optional cloud credentials/API keys (Windows
      Credential Manager via `keyring`).
- [ ] Packaging: MSIX + MSI, code signing (EV/OV cert or Azure Trusted
      Signing), auto-update (Tauri updater with signed manifests), crash
      reporting (opt-in).

Decisions: ADR-0029 Tauri 2 + Rust + DuckDB + SQLite stack; ADR-0030 local
storage layout and retention.

Tests / acceptance
- Rust unit tests; import 5 GB CSV within memory limits; WebDriver e2e: import
  → dashboard → report → PBIP → open in Desktop prompt; signed installer passes
  SmartScreen with reputation plan documented.

Dependencies: E5.1.

---

### E5.3 — Desktop product experiences (L)

Tasks
- [ ] Implement the local-first guided workbench in
      [USER-DIRECTED-BUILD-WORKFLOW.md](../USER-DIRECTED-BUILD-WORKFLOW.md):
      inspect local files, prompt or manually select/prepare data, approve
      relationships and preview plans for both outputs. Reuse shared recipe
      and snapshot contracts; local content stays local unless consented.
- [ ] Projects home (local), recent files, drag-and-drop import, dataset pages
      (schema/profile/preview/versions), transform builder, Studio editor,
      Analyst chat (local tools; cloud model optional), Reports (PDF/XLSX/PPTX),
      Power BI builder with "Open in Power BI Desktop".
- [ ] Settings: AI provider (none/cloud providers/local OpenAI-compatible
      endpoint such as Ollama/LM Studio), data-sharing policy and "what will
      be sent" preview, storage location, updates, telemetry opt-in.
- [ ] Offline mode: all deterministic features work; Analyst shows which
      capabilities need a model; local models supported through the
      OpenAI-compatible endpoint with reduced-capability prompts.
- [ ] Windows polish: native menus, file associations (`.docdash` project),
      jump list, high-DPI, dark/light with system theme.

Dependencies: E5.2.

---

### E5.4 — Local Python sandbox (optional component) (L)

Tasks
- [ ] Optional download of a managed Python runtime (embeddable Python +
      pinned wheel set) into the app data directory; integrity-checked.
- [ ] Isolation on Windows: separate low-privilege process (job object
      limits for CPU/memory/time, restricted token, no network via firewall
      rule/WFP or proxy-less env), scratch directory per run, dataset access
      only through copies/Parquet handles passed in.
- [ ] Same `python_exec`/`forecast`/`ml_*` tool contracts as cloud; outputs
      to local artifacts; notebook export.
- [ ] Clear UX: disabled by default; explain what it does; one-click enable.

Decisions: ADR-0031 desktop sandbox approach and its limits (documented
honestly: process-level isolation, not VM-level).

Dependencies: E5.2.

---

### E5.5 — Optional cloud link and project transfer (M)

Tasks
- [ ] Sign-in to a DocDash workspace from desktop; upload a local project
      (datasets as Parquet, specs, artifacts) to cloud Datahouse; download a
      cloud project for local work; conflict policy = explicit copy, no merge.
- [ ] Use cloud-only features from desktop by delegation (email/WhatsApp
      delivery of a locally generated artifact → upload artifact → create
      cloud Task).
- [ ] Design continuous sync (ADR-0032) for Phase 6 evaluation; not built.

Dependencies: E5.2, Phase 4 E4.1.

---

### E5.6 — Web product quality: accessibility, performance, polish (M)

Tasks
- [ ] WCAG 2.1 AA audit and fixes across Studio, Analyst, Datahouse, Tasks;
      keyboard-only flows; screen reader labels for visuals (data tables as
      alternative).
- [ ] Performance: route-level code splitting, visual virtualization for
      large dashboards, query cache hit-rate dashboards, p75 LCP < 2.0 s.
- [ ] Onboarding: sample projects, guided tours, templates gallery.
- [ ] Documentation site (`docs/`): user guides for each area, desktop
      install, privacy explanations, API/MCP docs.

Dependencies: none (runs in parallel).

---

### E5.7 — Desktop MCP client and local connectors (M)

Tasks
- [ ] MCP client over stdio/HTTP inside the desktop app (same
      `ConnectorService` contract as cloud): connect local databases
      (Postgres/MySQL/SQLite/DuckDB files), local folders, and third-party
      MCP servers; credentials in Windows Credential Manager.
- [ ] Extract-to-local-Parquet with schedules while the app runs; schema
      drift handling; Analyst `external_query` tool parity.
- [ ] Desktop as MCP server (local only, opt-in) so local AI apps can query
      the user's Datahouse with scopes.

Milestone: 5.B–5.C. Dependencies: E5.2, Phase 4 E4.4.

---

### E5.8 — Multi-region readiness and edge routing (M)

Tasks
- [ ] Terraform modules parameterized by region; EU stack dry-run in staging
      (S3, Atlas/Postgres, Redis, ECS, sandbox subnets); residency tag on
      orgs/workspaces (default US).
- [ ] Cloudflare Worker routes by residency header/JWT claim; health-based
      failover rules; cross-region replication for `lake` and `artifacts`
      enabled for tagged orgs.
- [ ] Data-residency test suite (objects and metadata never leave region).

Milestone: 5.C. Dependencies: Phase 4 E4.9.

---

### E5.9 — Embedded analytics SDK v0 (M)

Tasks
- [ ] Embed dashboards in third-party apps: signed embed tokens (workspace,
      dashboard, row-level filters, expiry), iframe + JS SDK (`@docdash/
      embed`) with events (filter, drill, export); CSP/frame-ancestors per
      org; usage metering hooks.
- [ ] Theming for embeds (light/dark/brand accent); docs and sample app.

Milestone: 5.B. Dependencies: Phase 2 E2.1, Phase 4 E4.9.

---

### E5.10 — Desktop data protection (M)

Per [DATA-PROTECTION-ENCRYPTION.md](../DATA-PROTECTION-ENCRYPTION.md) §3.3, §5.

Tasks
- [ ] SQLCipher for the local SQLite metadata DB (key in Windows Credential
      Manager via DPAPI); cloud tokens/API keys in Credential Manager; no
      plaintext secrets on disk (test).
- [ ] Optional project encryption: Parquet/artifacts encrypted with
      AES-256-GCM under a project key (Argon2id-derived passphrase or
      Credential Manager); transparent decrypt for DuckDB via temp views with
      wipe-on-close; clear performance trade-off messaging.
- [ ] Sealed project upload: client-side encryption before cloud transfer
      (E5.5); cloud shows sealed state and disables plaintext-requiring
      features.
- [ ] Updater: signed manifests + package signatures + certificate pinning;
      secure delete of temp files; crash reports scrubbed of data.

Milestone: 5.B–5.C. Dependencies: E5.2, E5.5.

---

## Milestones

| Increment | Months | Demo |
|-----------|--------|------|
| 5.A | 25–26 | Core packages extracted and tested in Node + browser; Tauri shell importing files into local DuckDB with profiles and preview |
| 5.B | 27–28 | Desktop Studio + Analyst (local SQL tools, cloud model optional) + reports; local PBIP + open in Power BI Desktop; signed installer with updates |
| 5.C | 29–30 | Local Python sandbox (optional); cloud link/transfer; Windows CI e2e; WCAG/perf web pass; Phase 5 exit review |

## Dependencies graph

```text
P4 → E5.1 → E5.2 → E5.3
                 ↘ E5.4
E5.2 + P4 E4.1 → E5.5
E5.6 independent
```

## Risks and mitigations

| Risk | Mitigation |
|------|-----------|
| Package extraction uncovers hidden server coupling | Start E5.1 with a dependency-graph audit (`madge`/`knip`); budget 2 extra weeks |
| DuckDB/Rust toolchain on Windows CI | Pre-built binaries; cache; dedicated Windows runner |
| Code-signing/SmartScreen reputation | Acquire certificate in month 25; sign every build; publish via winget to build reputation |
| Local Python isolation weaker than cloud | Default off; honest docs; allow org policy to disable |
| Team bandwidth (desktop + web) | Add 1 Rust/desktop engineer; web work in 5.x limited to quality items |

## Deferred

macOS/Linux builds (evaluate in Phase 6), continuous sync, desktop MCP
server/client (Phase 6), orgs/RBAC/SSO, billing.

## Progress tracker

| Epic | Status | Notes |
|------|--------|-------|
| E5.1 Shared core extraction | pending | |
| E5.2 Local engine (Rust) | pending | |
| E5.3 Desktop experiences | pending | |
| E5.4 Local Python sandbox | pending | |
| E5.5 Cloud link/transfer | pending | |
| E5.6 Web quality | pending | |
| E5.7 Desktop MCP client/local connectors | pending | |
| E5.8 Multi-region readiness | pending | |
| E5.9 Embedded analytics SDK v0 | pending | |
| E5.10 Desktop data protection | pending | |

## Handoff to Phase 6

Phase 6 assumes: desktop 1.0 shipped on Windows with updates; packages shared;
telemetry (opt-in) giving real usage data to prioritize enterprise and scale
work.
