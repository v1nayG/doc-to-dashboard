# Phase 2 — Product Core (Months 07–12)

**Theme:** Build the three flagship experiences on the Phase 1 foundation:
Dashboard Studio v2 (instant + custom), AI Data Analyst v1 on LangGraph +
LangChain, and Power BI Automation that handles larger datasets and investigates a supported
path to a data-loaded PBIX.

## Entry state (from Phase 1)

Datahouse v1 (datasets, versions, Parquet, DuckDB query API, profiles,
relationships), BullMQ Tasks + Artifacts, S3 storage, `/api/v1` with zod,
web shell with routes, Power BI builders in `packages/powerbi` and Desktop QA
checklist, observability, staging/prod on ECS. ADR-0008 records the PBIX
strategy and any unresolved feasibility questions.

## Exit criteria

1. **Instant Dashboard** generates from any Datahouse dataset in < 15 s p95
   for ≤ 5 M rows, deterministic KPIs/visual recommendation, AI used only for
   naming/narrative; result is a versioned `DashboardSpec v1`.
2. **Custom Dashboard**: NL request → planned dashboard spec → rendered;
   iterative edits via NL and via editor; filters, cross-filtering,
   drill-down, layouts; saved and re-openable; bound to `DatasetRef`.
3. **Analyst v1** (see [ANALYST-FEATURE-PARITY.md](../ANALYST-FEATURE-PARITY.md)
   P2 scope) passes the golden eval subset ≥ 90 % with 0 ungrounded numbers;
   clarifications, sessions, model choice, add-to-dashboard work end-to-end.
4. **Power BI**: benchmark the proposed 50 M-row / 10-table target; validate
   PBIP projects and approved data in Desktop. A preloaded PBIX is a separate
   goal gated on demonstrating a supported end-to-end method and licensing;
   do not promise Fabric export or ship it as an established capability.
5. **Datahouse v2**: recorded transformations (DSL), versions with lineage,
   diff between versions, user-defined relationships, dataset-level permissions
   within a workspace.
6. All Phase 1 regression items still pass; new e2e flows added for Studio,
   Analyst, Power BI.
7. **Guided build:** users can inspect sources and review intent, cleaning,
   relationships and visual plans before generating either output; approved
   snapshots are versioned and reproducible (E2.12).

---

## Epics

### E2.1 — Dashboard Studio v2: DashboardSpec, Instant Dashboard, editor (XL)

Tasks
- [ ] `DashboardSpec v1` (`packages/core`): pages, grid layout, visuals
      (type from the 42-visual catalog, field bindings, aggregations, sort,
      formatting), KPIs (measure expressions over a dataset), tables, filters
      (page/global), interactions (cross-filter map), drill paths, theme.
      JSON schema + zod + versioned migrations.
- [ ] Query compiler: visual spec → DuckDB SQL (group-by, aggregates,
      time-bucketing, top-N, filters) with result caching keyed by
      `(versionId, sqlHash)` in Redis. Pre-aggregation for > 5 M rows.
- [ ] Instant Dashboard engine (deterministic): from profile + relationships
      choose measures (numeric columns with high variance/sum semantics),
      dimensions (low-cardinality categoricals, dates), time grain, candidate
      KPIs (totals, growth, averages), and 6–10 visuals using scoring rules;
      LLM only names titles/sections and writes a 3-line summary.
- [ ] Editor: drag/resize grid, visual picker (reusing the Visualizations
      pane), field wells, format pane, filter pane, undo/redo, autosave with
      version history, duplicate/clone, templates.
- [ ] Interactions: cross-filter by click, drill down/up on hierarchies
      (date, category paths), tooltips with measure details.
- [ ] Legacy `dashboardData` → `DashboardSpec` migration adapter so old
      dashboards open in the new editor (read-only if unbound).
- [ ] PNG/PDF export preserved via the new renderer; CSV/JSON of visual data.

Decisions: ADR-0011 DashboardSpec v1; ADR-0012 query compiler + cache.

Tests / acceptance
- Spec round-trips; compiler golden SQL tests; Instant Dashboard produces the
  same spec for the same dataset version (determinism test); e2e editor flow.

Dependencies: Phase 1 E1.5, E1.8.

---

### E2.2 — AI Data Analyst v1 on LangGraph + LangChain (XL)

Scope = parity matrix rows A1–A3, A5, B1–B3, B5 (existing), B8 (basic),
D1, D2, D5, D6, F1–F3.

Tasks
- [ ] `apps/api/src/analyst/graph.ts`: nodes `load_context`,
      `classify_intent`, `plan`, `execute`, `evaluate`, `ground_numbers`,
      `respond`, `persist`; conditional edges; retry/replan ≤ 3; budget node.
- [ ] LangChain `ChatModel` adapter over the existing provider router
      (`aiProviders.js`) preserving fallback, circuit breaker, cost capture;
      structured outputs via zod; per-session model choice (fast/reasoning).
- [ ] Mongo checkpointer (`AnalystSession` thread) + message history;
      resume; list/rename/delete sessions; session ↔ project linkage.
- [ ] Tools: `list_datasets`, `describe_dataset`, `sql_query`, `stats`,
      `chart`, `dashboard_add`, `transform` (basic DSL ops), `search_docs`.
      Each tool: zod input, tenant scoping, timeout, output cap with Artifact
      spill, audit entry.
- [ ] Number-grounding: `respond` output parsed for numerals; each must map
      to a tool result (tolerance for formatting/rounding); failures trigger
      regeneration with the tool table as the only source.
- [ ] Clarification interrupt with option chips; UI resumes the thread.
- [ ] Streaming SSE of plan/tool events/tokens; UI timeline showing steps,
      SQL, result tables, charts, "add to dashboard" button, "show SQL".
- [ ] Suggested questions from profile; dataset prompt templates.
- [ ] Golden eval harness (≥ 60 questions on 5 fixtures in P2; grows to 150
      in P3) and trajectory tests; nightly CI job.
- [ ] Replace the legacy chat planner with the graph for tabular documents;
      text-document chat keeps the existing RAG path but runs as a graph
      subgraph (`search_docs` → synthesize → verify) for one codebase.

Decisions: ADR-0010 LangGraph + LangChain (accepted), ADR-0013 Mongo
checkpointer and session model, ADR-0014 number-grounding policy.

Tests / acceptance
- Eval ≥ 90 % numeric match, 0 ungrounded numbers; interrupt tests; cost
  recorded per run; SQL tool rejects DDL/DML.

Dependencies: Phase 1 E1.5, E1.6; E2.1 (for `chart`/`dashboard_add`).

---

### E2.3 — Power BI at enterprise scale + PBIX with data (XL)

Tasks
- [ ] Exporter reads Datahouse Parquet via DuckDB; staging transforms run in
      DuckDB (not JS row loops); memory-bounded; progress per table.
- [ ] Partition strategy by size (ADR-0015): ≤ 1 M rows → CSV partition;
      > 1 M rows → Parquet partitions read via `Parquet.Document` in Power
      Query; very large (> 50 M) → multiple Parquet files with folder
      combine; incremental-refresh parameters (`RangeStart/RangeEnd`) emitted
      for date-partitioned fact tables.
- [ ] Relationship/calendar/DAX from Datahouse semantic metadata; DAX
      validation in CI via parser; measure library expanded (time
      intelligence, ratios, running totals) with tests.
- [ ] Investigate a supported engine-backed preloaded PBIX path, including
      Fabric APIs as one candidate. Verify supported model/report creation,
      refresh, export and Desktop reopening with actual data, credentials and
      licensing before committing to a solution. Record blockers and retain
      the PBIP path if feasibility is not established.
- [ ] Offline path kept: PBIP ZIP with partitions + launcher; Desktop QA
      checklist each release.
- [ ] Power BI UI: dataset selection from Datahouse, model preview
      (tables, relationships, measures), report page plan, options (PBIP /
      PBIX only if validated), task progress, artifact download, "open in Desktop"
      instructions.
- [ ] Benchmarks recorded in `docs/benchmarks/powerbi.md`: 1 M / 10 M / 50 M
      rows × tables, time, memory, output size.
- [ ] Close remaining `incomplete.md` items (dedup limits, calendar long
      ranges, partial-failure reporting, benchmarks).

Tests / acceptance
- Record 50 M-row benchmark results against the proposed 20 min / 4 GB
  target. Sign off PBIP Desktop QA for the reference datasets and a
  10-table model. If a supported PBIX method is proven, open it in Desktop
  and independently verify row counts and data; otherwise record the gap.

Dependencies: Phase 1 E1.7; E2.4 (transform DSL reuse).

---

### E2.4 — Datahouse v2: transformations, lineage, permissions (L)

Tasks
- [ ] Transformation DSL (`packages/core/transforms`): typed steps
      (filter, select/rename, cast, fill nulls, dedupe, derive column via
      expression, split/merge, unpivot/pivot, join, aggregate, sort, sample).
      Compiles to DuckDB SQL; executed by worker producing a new
      `DatasetVersion` with `transformSteps[]` and `parentVersionId`.
- [ ] Transformation UI (recipe builder) with preview on sample, apply to
      full data as a Task; "Clean with AI" suggestions produced by the Analyst
      `transform` tool but always materialized as DSL steps.
- [ ] Lineage graph: source file → versions → dashboards/reports/models that
      reference them; impact view when a new version is created ("3
      dashboards use v2; re-point?").
- [ ] Version diff: schema diff + row-count/profile delta.
- [ ] User-defined relationships; relationship editor; validation (uniqueness
      check in DuckDB).
- [ ] Dataset sharing within a workspace (viewer/editor) — groundwork for
      Phase 6 RBAC.
- [ ] Retention policies: old versions pruned by rule with lineage safety
      (never prune a version referenced by a saved artifact).

Tests / acceptance
- DSL golden SQL tests; reproducibility test (replay steps → identical Parquet
  checksum); lineage integrity test under deletion.

Dependencies: Phase 1 E1.5.

---

### E2.5 — Web experience for Studio, Analyst, Power BI (L)

Tasks
- [ ] Studio: dashboard list, editor, instant/custom entry points, NL
      command bar, version history, share link (workspace-internal).
- [ ] Analyst: session list, chat timeline with step cards, data preview
      drawer, chart cards with "add to dashboard", clarify chips, model
      selector with cost estimate, "show SQL".
- [ ] Power BI area per E2.3.
- [ ] Datahouse: transform builder, lineage view, version diff.
- [ ] TypeScript migration of `apps/web` components touched (≥ 60 % of
      `src/` in TS by phase end); TanStack Query everywhere; error boundaries;
      skeletons; task progress toasts.
- [ ] Accessibility pass for new screens; performance budget (LCP < 2.5 s,
      bundle split per area).

Dependencies: E2.1–E2.4.

---

### E2.6 — AI platform hygiene (M)

Tasks
- [ ] Prompt registry with versions (`prompts/*.md` + hash recorded on every
      run); eval runs pinned to prompt+model versions.
- [ ] Per-workspace AI budgets (daily tokens/cost) enforced in the LangChain
      adapter; budget interrupt in the graph; usage page.
- [ ] Provider health dashboard; automatic model fallback metrics.
- [ ] PII redaction option before sending samples to providers (configurable
      per workspace).

Dependencies: E2.2.

---

### E2.7 — Agents runtime, DashboardPlannerGraph, CleaningAdvisorGraph, AI tracing (L)

Per [AI-PLATFORM-LANGGRAPH.md](../AI-PLATFORM-LANGGRAPH.md).

Tasks
- [ ] `packages/agents/runtime`: `BaseState`, checkpointer interface (Mongo
      impl), interrupt helpers (clarify/confirm/budget), streaming adapter
      (graph events → Redis pub/sub), tool registry with side-effect classes,
      OTel spans per node/tool.
- [ ] `DashboardPlannerGraph` powering Custom Dashboard and NL edits in E2.1
      (plan → validate → repair → compile → diff preview).
- [ ] `CleaningAdvisorGraph` powering "Clean with AI" in E2.4 (profile →
      proposed DSL steps with rationale → user approval → materialize).
- [ ] `DocumentChatGraph`: migrate the legacy chat orchestrator into the
      runtime (same behaviour, shared Verify subgraph).
- [ ] AI tracing: execute ADR-0036 (LangSmith or Langfuse); traces linked to
      OTel ids; cost dashboards per workspace/model.
- [ ] Eval suites: planner (≥ 80 requests → expected visual/field outcomes),
      cleaning advisor (≥ 40 profiles → expected step types), chat regression.

Milestone: 2.A (runtime, planner) / 2.B (advisor, chat migration, tracing).
Dependencies: Phase 1 E1.13.

---

### E2.8 — Sharing and collaboration v1 (M)

Tasks
- [ ] Share dialog for dashboards/reports/datasets: workspace members
      (view/edit), expiring guest view links with optional password; access
      logged.
- [ ] Comments on dashboards and Analyst steps (threads, resolve); @mentions
      → notifications.
- [ ] Activity feed per project.

Milestone: 2.C. Dependencies: Phase 1 E1.12.

---

### E2.9 — Templates, sample projects, onboarding v1 (S)

Tasks
- [ ] 6 sample projects (sales, finance, marketing, operations, HR, support)
      with datasets, dashboards, analyses; one-click clone.
- [ ] Dashboard templates (10) bound by field-role mapping; first-run goal
      picker and guided flow from [UI-UX-DESIGN.md](../UI-UX-DESIGN.md) §5.10.

Milestone: 2.C.

---

### E2.10 — Performance engineering for Studio and queries (M)

Tasks
- [ ] Query compiler pre-aggregation tables for > 5 M rows materialized as
      Parquet side-files on version creation; L2 Redis cache with event
      invalidation; single-flight.
- [ ] Dashboard load p95 < 1.5 s for 10 visuals on 5 M rows (warm) / < 6 s
      (cold); DataGrid virtualization; chart rendering off main thread
      (OffscreenCanvas where available).
- [ ] k6 baseline scenarios recorded in `docs/benchmarks/load-p2.md`.

Milestone: 2.B–2.C. Dependencies: E2.1.

---

### E2.11 — Document understanding: classifier, structure recovery, domain templates (L)

Implements Stages 1, 2b, 3, 6 (Instant planner), 8 of
[DOCUMENT-PROCESSING-PIPELINE.md](../DOCUMENT-PROCESSING-PIPELINE.md) so
PDFs, DOCX, PPTX, and scanned documents stop being "flattened text sent to
an LLM".

Tasks
- [ ] Stage 1 classifier: deterministic probes (text layer, table density,
      sheet/page counts) + cached `fast`-model fallback → `DocumentKind`,
      domain, language.
- [ ] Stage 2b extractors: pdfjs positioned text → blocks; DOCX OOXML
      tables; PPTX slides with table/chart parts → tables.
- [ ] Stage 3 structure recovery: positional table reconstruction (column
      boundaries, multi-page continuation, totals-row detection, units/
      currency), key-value extraction, sectioning with locators; bounded AI
      column-role labelling (never values).
- [ ] Domain templates: bank statement, invoice set, payslip, P&L/balance
      sheet, sales report, HR roster — expected tables, roles, KPIs, visuals.
- [ ] Stage 4 cleaning as recorded DSL steps (locale numbers, parentheses
      negatives, currency split, date format inference, totals sidecar).
- [ ] Stage 6 deterministic Instant planner (scoring rules + templates) and
      "document dashboard" fallback for narrative files; Stage 8 grounded
      narrative via `VerifySubgraph`.
- [ ] Golden corpus v1 (≥ 100 documents; cell-F1, KPI exactness, plan
      coverage) in nightly CI; confidence report in the UI.
- [ ] ADR-0040: OCR/table provider interface (Tesseract vs. Textract vs.
      Azure Document Intelligence) with cost/accuracy spike results.

Acceptance: on the golden corpus, table cell-F1 ≥ 0.9 for text-layer PDFs,
KPI exactness 100 % for tabular documents (values come from DuckDB), zero
ungrounded narrative numbers; `chunkMerger` no longer merges tabular content.
Milestone: 2.A (classifier, extractors) / 2.B (structure recovery, templates,
planner) / 2.C (corpus gates, ADR). Dependencies: Phase 1 E1.5, E1.6; E2.1,
E2.4, E2.7.

---

### E2.12 — User-directed build workbench, both outputs (XL)

Implement [USER-DIRECTED-BUILD-WORKFLOW.md](../USER-DIRECTED-BUILD-WORKFLOW.md)
on top of E2.1, E2.3, E2.4, E2.7 and the Phase 1 draft/preview. Scope is
shared preparation and intent, not a rewrite of either renderer.

Tasks
- [ ] Build stage-based UI: goal, source and sheet selection, paged data and
      source preview, editable preparation, relationship model, visual plan,
      generation and iteration. Offer both prompts and manual controls.
- [ ] Add owner-scoped BuildSession drafts and versioned recipes, model/plan
      revisions, approvals and immutable BuildSnapshots; protect updates with
      revision checks, idempotency and stale-approval detection.
- [ ] Implement LangGraph/LangChain proposal and clarification flows with
      schema-validated diffs, previews and explicit approval. No AI-proposed
      mutation runs directly; mark sampled evidence and surface rejects.
- [ ] Feed the same approved snapshots into Studio and Power BI; make
      unsupported requests visible and verify transformations reach the model.
- [ ] Run the representative workbook, relationship ambiguity,
      user-requested visualization, stale/concurrency, security and Desktop
      end-to-end tests specified in the workflow.

Acceptance: a user can preview data, approve only selected changes, request
specific visuals and revise them for both targets; correct known-fixture
results are verified without losing prior versions or silently substituting
unsupported features. Track actual user task success against a baseline.

## Milestones

| Increment | Months | Demo |
|-----------|--------|------|
| 2.A | 7–8 | DashboardSpec + compiler + Instant Dashboard; Analyst graph answering SQL questions with grounding; transform DSL executing |
| 2.B | 9–10 | Custom dashboards via NL + editor with interactions; Analyst sessions/clarify/add-to-dashboard; Power BI Parquet partitions + 50 M benchmark |
| 2.C | 11–12 | Guided workbench and both output paths; PBIX feasibility decision; lineage/diff/permissions; full web experience; Phase 2 exit review |

## Dependencies graph

```text
P1 → E2.1 → E2.2 → E2.6
P1 → E2.4 → E2.3
E2.1 + E2.2 + E2.3 + E2.4 → E2.5
```

## Risks and mitigations

| Risk | Mitigation |
|------|-----------|
| LangGraph JS API churn | Pin versions; isolate graph behind `AnalystService` interface; upgrade in planned windows |
| LLM planning quality on free/cheap models | Reasoning-mode uses stronger models; eval gates; deterministic fallbacks for common intents (top-N, trend) |
| Fabric API/licensing constraints block PBIX | Keep PBIP path first-class; document requirements; validate Fabric path in month 7 spike before committing 2.C |
| Query compiler edge cases (time zones, nulls, mixed types) | Golden SQL suite; DuckDB-side type normalization at ingest |
| Editor scope explosion | Ship editor in two cuts (layout+fields first, formatting later); templates reduce need for pixel control |

## Deferred

Python sandbox, forecasting/ML, reports/PPTX/XLSX, email, workflows,
multi-table auto-joins, memory, connectors, desktop.

## Progress tracker

| Epic | Status | Notes |
|------|--------|-------|
| E2.1 Studio v2 | pending | |
| E2.2 Analyst v1 (LangGraph) | pending | |
| E2.3 Power BI scale + PBIX | pending | |
| E2.4 Datahouse v2 | pending | |
| E2.5 Web experience | pending | |
| E2.6 AI platform hygiene | pending | |
| E2.7 Agents runtime + Planner/Advisor graphs + tracing | pending | |
| E2.8 Sharing & collaboration v1 | pending | |
| E2.9 Templates/samples/onboarding | pending | |
| E2.10 Performance engineering | pending | |
| E2.11 Document understanding pipeline | pending | |
| E2.12 User-directed workbench, both outputs | pending | |

## Handoff to Phase 3

Phase 3 assumes: `DashboardSpec v1`, the Analyst graph with a tool registry
ready for `python_exec`/`forecast`/`ml_*`/`report_draft`, transform DSL,
Artifacts, and a Desktop-validated PBIP path. A preloaded PBIX remains
conditional on a demonstrated supported method.
