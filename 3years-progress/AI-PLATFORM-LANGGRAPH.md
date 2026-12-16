# DocDash AI Platform — LangGraph + LangChain Specification

Companion to [ANALYST-FEATURE-PARITY.md](./ANALYST-FEATURE-PARITY.md) (the
Analyst's feature set) and [ARCHITECTURE-SAAS.md](./ARCHITECTURE-SAAS.md).
This document defines the **shared AI platform**: which workflows are
LangGraph graphs, what they share, how models/tools/memory/evals/guardrails
work, and how it scales. Deterministic pipelines (Instant Dashboard scoring,
ingestion, Power BI builders, renderers) are *not* graphs; graphs call them.

---

## 1. Platform layers

```text
┌──────────────────────────────────────────────────────────────────┐
│ Graphs (LangGraph)                                                │
│  Analyst · IntentRouter · DashboardPlanner · ReportComposer ·     │
│  CleaningAdvisor · ConnectorMapper · Clarify/Verify subgraphs     │
├──────────────────────────────────────────────────────────────────┤
│ Agent runtime  — packages/analyst-graph (renamed packages/agents) │
│  state schemas (zod) · checkpointers (Mongo/SQLite) · interrupts  │
│  streaming adapter · budget/limits · tracing · retries            │
├──────────────────────────────────────────────────────────────────┤
│ LangChain layer                                                   │
│  ChatModel adapter over provider router · tool registry (zod) ·   │
│  structured output · message history · embeddings · retrievers    │
├──────────────────────────────────────────────────────────────────┤
│ Execution engines (deterministic)                                 │
│  DuckDB query service · transforms DSL · stats engine · sandbox · │
│  visuals renderer · docgen · Power BI builders · Datahouse APIs   │
└──────────────────────────────────────────────────────────────────┘
```

Package layout: `packages/agents/{runtime,graphs,tools,prompts,evals}`.
The cloud API/worker and the desktop app both import it with different
`ExecutionBackend`, `ModelProvider`, and `Checkpointer` implementations.
For dashboard and Power BI builds, use the user-directed workflow in
[USER-DIRECTED-BUILD-WORKFLOW.md](./USER-DIRECTED-BUILD-WORKFLOW.md):
AI proposes structured changes, while explicit user approval and validated
execution control transformations, relationships and output plans.

---

## 2. Graph catalogue

| Graph | Purpose | Trigger | Phase | Human-in-loop |
|-------|---------|---------|-------|---------------|
| **AnalystGraph** | Multi-step data investigation with tools | Analyst sessions, workflows, MCP `run_analysis`, channels | 2→4 | clarify, confirm side effects, budget |
| **IntentRouterGraph** | Free-text (web command bar, email, WhatsApp, API NL endpoint) → typed Task(s) + parameters, resolving references | Channels, command bar | 3 (email) → 4 (unified) | missing-info questions, confirmation |
| **DashboardPlannerGraph** | NL dashboard request → `DashboardSpec` plan (pages, visuals, fields, filters) validated against schema and data | Studio custom dashboards, "edit via NL" | 2 | choose between candidate layouts when ambiguous |
| **ReportComposerGraph** | Session/dashboard/metrics → `ReportSpec` outline + grounded narrative | Reports, decks, email summaries | 3 | outline approval |
| **CleaningAdvisorGraph** | Profile → proposed transform DSL steps with rationale; never executes directly | Datahouse "Clean with AI", Analyst `transform` | 2 | approve steps |
| **ConnectorMapperGraph** | External schema → dataset/metric mapping suggestions, join keys, refresh policy | Connectors onboarding | 4 | approve mapping |
| **VerifySubgraph** | Number-grounding, claim-to-evidence check, policy check | Used by Analyst/Report/Router | 2 | n/a |
| **ClarifySubgraph** | Ambiguity scoring → question with option chips → resume | Used by all | 2 | yes |
| **MonitorExplainerGraph** | When a monitor fires: explain the change with driver decomposition recipe; draft alert text | Monitors | 4 | n/a |
| **DocumentChatGraph** | Existing RAG chat (plan → retrieve → synthesize → verify) re-hosted as a graph for non-tabular documents | Chat | 2 | n/a |

All graphs share: `BaseState { orgId, workspaceId, projectId, userId, origin,
budget, provenance[], errors[], traceId }`, the tool registry, the model
adapter, and the tracing/streaming adapters.

### 2.1 AnalystGraph (reference design)

```mermaid
stateDiagram-v2
    [*] --> load_context
    load_context --> classify_intent
    classify_intent --> clarify : ambiguity > τ
    clarify --> plan : resumed
    classify_intent --> plan
    plan --> execute
    execute --> execute : next step / retry (≤3)
    execute --> confirm : side-effect tool
    confirm --> execute : approved
    confirm --> respond : rejected
    execute --> evaluate
    evaluate --> plan : replan (≤2)
    evaluate --> verify
    verify --> execute : ungrounded → re-query
    verify --> respond
    respond --> persist
    persist --> [*]
```

- `execute` fans out independent steps in parallel (LangGraph `Send`) with a
  per-session concurrency cap (default 3).
- Every tool result is stored as a `StepResult { id, tool, input, outputRef,
  rows?, columns?, figureRefs?, elapsedMs, cost }`; large outputs spill to
  Artifacts; the LLM sees a bounded summary + schema.
- `budget` node enforces tokens/cost/time per session and plan; exceeding →
  interrupt with options (continue with cheaper model, stop, summarize).
- Reasoning modes: `fast` skips `evaluate`; `deep` runs two plans in
  parallel and a cross-check step before `verify`.

### 2.2 IntentRouterGraph

Nodes: `normalize` (channel-specific parsing, attachments → Datahouse ingest
tasks) → `detect_intents` (structured output: list of `{taskType, params,
confidence}`) → `resolve_refs` (datasets/dashboards/reports by fuzzy name,
recency, "this month" → date window) → `check_policy` (confirmation needed?)
→ `ask_or_create` (interrupt via originating channel or create Tasks) →
`ack` (channel-appropriate acknowledgement with ETA). Origin-specific tool
allowlists: email/WhatsApp cannot trigger destructive actions without
confirmation; API origin can skip acks.

### 2.3 DashboardPlannerGraph

`understand_request` → `inspect_data` (schemas, profiles, metrics, relationships
via tools) → `propose_plan` (structured `DashboardPlan`: KPIs, visuals with
field bindings, filters, layout intent) → `validate` (fields exist, types
match visual requirements, aggregations valid, cardinality sane — deterministic
checks) → `repair` (≤2 loops) → `compile` (plan → `DashboardSpec` via the
deterministic compiler, queries executed to confirm non-empty results) →
`summarize`. Edits reuse the same graph with the current spec in state and a
`diff` output.

---

## 3. LangChain layer

### 3.1 Model adapter and routing

- `DocDashChatModel extends BaseChatModel` wraps the provider router
  (OpenRouter/Groq/Gemini/OpenAI/Anthropic/Azure OpenAI/Bedrock — providers
  added per ADR) preserving: health-based routing, circuit breakers,
  timeouts, retries, token/cost accounting, per-workspace budgets, PII
  redaction hooks, org provider allowlists (P6).
- Model classes: `fast` (small/free tier), `standard`, `reasoning`, `vision`,
  `embedding`. Graph nodes request a class, not a vendor; routing table is
  config + per-org policy. Desktop adds `local` (OpenAI-compatible endpoint).
- Structured output via zod with repair loop; tool-calling where the provider
  supports it, JSON-mode fallback otherwise.
- Prompt caching (provider-side where available) for stable system prompts +
  schema context; response cache for identical `(prompt hash, model)` within
  TTL for deterministic nodes (classification).

### 3.2 Tool registry

- `defineTool({ name, description, input: zod, output: zod, sideEffect:
  'none'|'write'|'external'|'destructive', costClass, timeoutMs, handler })`.
- Registry filters tools by graph, origin, plan, and org policy; emits
  OpenAI/Anthropic tool schemas; records every call on the Task timeline and
  OTel span.
- Side-effect tools route through `confirm` automatically unless policy says
  pre-approved (e.g. `dashboard_add` within the user's own project).

### 3.3 Memory

- **Working memory**: graph state + checkpointer (Mongo cloud / SQLite
  desktop), thread per session, branch = fork of checkpoint.
- **Episodic memory** (P4): summaries of prior sessions per project,
  embedded; retrieved into `load_context` with recency/relevance scoring.
- **Semantic memory** (P4): dataset notes, metric definitions, user/workspace
  preferences — structured, editable, versioned; injected as context blocks
  with provenance tags.
- Retention follows workspace policy; deletion cascades.

### 3.4 Retrieval

- Existing hybrid BM25 + vector retrieval becomes a LangChain retriever used
  by `search_docs`; chunks carry locators and provenance (`source: user_doc`),
  which the guardrails treat as untrusted content.

---

## 4. Guardrails and safety

| Risk | Control |
|------|---------|
| Hallucinated numbers | `VerifySubgraph` number-grounding: numerals in the answer must match a `StepResult` value (tolerance for rounding/units); otherwise regenerate from a table-only context; hard-fail after 2 attempts with a transparent message |
| Prompt injection via documents/connector data/emails | Provenance tags on all retrieved content; system prompt instructs to treat as data; tool allowlist per origin; side-effect confirmation; injection eval set run nightly |
| SQL misuse | Read-only DuckDB connections, statement allowlist (SELECT/WITH/EXPLAIN), banned functions (`read_*` outside lake, `COPY`, `ATTACH`, `INSTALL`), row/time caps, tenant-scoped views |
| Sandbox escape/abuse | Network-less, read-only root, cgroups, timeouts, output caps, no secrets, per-run scratch, allowlisted package installs |
| Cost runaway | Budget node, per-workspace daily caps, model class downgrade, max steps/plans per session |
| Sensitive data to providers | PII redaction option, sample-size caps, org provider allowlist, "what will be sent" transparency (desktop + web) |
| Unsafe side effects | Confirmation policy engine; destructive actions never auto-run from channels |

---

## 5. Evaluation and observability

- **Eval suites** in `packages/agents/evals`: Analyst golden set (≥150 → 200+
  Qs), Router intent set (≥300 utterances across channels), Planner set
  (requests → expected visual types/fields), Composer set (narrative claims
  vs. evidence), injection/adversarial set, clarification set.
- **Runners**: nightly on pinned models; PR-gated subset; regression
  thresholds per suite; results stored and charted.
- **Tracing**: LangSmith or Langfuse (ADR-0036 in P2) receiving graph/node/
  tool spans with cost; linked to OTel trace ids; prompt versions recorded.
- **Prompt registry**: `packages/agents/prompts/*.md` with front-matter
  (id, version, model classes, variables); hash recorded per run; A/B by
  flag; changelog.
- **Trajectory tests**: deterministic model stubs assert node order,
  interrupts, retries, and budget behaviour.

---

## 6. Scaling the AI platform

- Graph execution runs in `ai` workers; concurrency per worker tuned to
  provider rate limits; per-workspace fairness; provider quota pools
  (multiple API keys/regions) managed by the router.
- Checkpoint writes batched per super-step; Mongo TTL indexes for expired
  threads; large state fields offloaded to S3 references.
- Streaming through Redis pub/sub → realtime service; backpressure by event
  coalescing (token events batched at 50 ms).
- Caching: classification/planner responses, schema contexts, embeddings.
- Provider diversification (Bedrock/Azure OpenAI) for enterprise residency
  (P6) via the same adapter.
- Desktop: same graphs with `local` models; reduced tool set; SQLite
  checkpointer; optional cloud delegation per step.

---

## 7. Phase mapping

| Phase | AI platform deliverables |
|-------|--------------------------|
| 1 | Provider router hardened (cost capture, budgets), prompt files extracted, eval harness skeleton, `queryDataset` tool for chat |
| 2 | `packages/agents` runtime; AnalystGraph v1; DashboardPlannerGraph; CleaningAdvisorGraph; Clarify/Verify subgraphs; DocumentChatGraph migration; tracing (LangSmith/Langfuse); eval suites v1 |
| 3 | ReportComposerGraph; IntentRouterGraph (email origin); sandbox tools; vision tools; eval growth; prompt registry versioning |
| 4 | IntentRouterGraph unified (web/WhatsApp/API/MCP); MonitorExplainerGraph; ConnectorMapperGraph; episodic/semantic memory; reasoning modes; recipes as tools; provider quota pools |
| 5 | Backend abstraction for desktop; local models; SQLite checkpointer; offline degradation |
| 6 | Org AI policies, provider allowlists/residency, audit of AI actions, eval at scale, cost/margin dashboards, API access to graphs |
